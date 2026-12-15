-- ───────────── 0064 · Bóveda de documentos confidenciales (escrituras, poderes, actas…) ─────────────
-- Solo entra quien tiene permiso de bóveda (o el administrador principal) y además confirmó su contraseña
-- en los últimos 15 minutos: la base lo revisa en el token (amr = password), no solo la pantalla.
-- Cada vez que alguien abre, descarga, sube o borra un documento queda en la bitácora de la bóveda.
set lock_timeout = '8s';

alter table public.perfiles add column if not exists boveda boolean not null default false;

-- Solo el administrador principal da o quita el acceso a la bóveda
create or replace function privado.tg_proteger_boveda()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.boveda is distinct from old.boveda and not privado.es_super() then
    raise exception 'Solo el administrador principal puede dar acceso a la bóveda';
  end if;
  return new;
end $$;
drop trigger if exists perfiles_proteger_boveda on public.perfiles;
create trigger perfiles_proteger_boveda before update of boveda on public.perfiles
  for each row execute function privado.tg_proteger_boveda();

create or replace function privado.puede_boveda() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select activo and (es_super or boveda) from public.perfiles where id = auth.uid()), false)
$$;

-- ¿Escribió su contraseña hace menos de 15 minutos? (método "password" en el token de la sesión)
create or replace function privado.boveda_abierta() returns boolean
language sql stable security definer set search_path = '' as $$
  select privado.puede_boveda() and exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
     where a ->> 'method' = 'password' and (a ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - 900)
$$;
grant execute on function privado.puede_boveda(), privado.boveda_abierta() to authenticated;

create table if not exists public.boveda_documentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete restrict,
  tipo text not null default 'otro' check (tipo in ('escritura', 'poder', 'acta_constitutiva', 'asamblea', 'contrato', 'titulo_propiedad',
    'identificacion', 'fiscal', 'permiso', 'seguro', 'otro')),
  titulo text not null,
  numero text,                 -- no. de escritura, instrumento o póliza
  otorgado_por text,           -- notario, dependencia o quien firma
  otorgado_a text,             -- apoderado, beneficiario…
  fecha_documento date,
  vence date,
  inmueble_id uuid references public.inmuebles(id) on delete set null,
  notas text,
  archivo_path text not null,
  archivo_nombre text,
  archivo_tamano int,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists boveda_documentos_empresa on public.boveda_documentos (empresa_id, tipo);
create index if not exists boveda_documentos_inmueble on public.boveda_documentos (inmueble_id);
create index if not exists boveda_documentos_created_by on public.boveda_documentos (created_by);
drop trigger if exists boveda_documentos_updated on public.boveda_documentos;
create trigger boveda_documentos_updated before update on public.boveda_documentos for each row execute function privado.tg_set_updated_at();
alter table public.boveda_documentos enable row level security;
drop policy if exists boveda_sel on public.boveda_documentos;
drop policy if exists boveda_ins on public.boveda_documentos;
drop policy if exists boveda_upd on public.boveda_documentos;
drop policy if exists boveda_del on public.boveda_documentos;
create policy boveda_sel on public.boveda_documentos for select to authenticated using (privado.boveda_abierta() and privado.tiene_empresa(empresa_id));
create policy boveda_ins on public.boveda_documentos for insert to authenticated with check (privado.boveda_abierta() and privado.tiene_empresa(empresa_id));
create policy boveda_upd on public.boveda_documentos for update to authenticated
  using (privado.boveda_abierta() and privado.tiene_empresa(empresa_id)) with check (privado.boveda_abierta() and privado.tiene_empresa(empresa_id));
create policy boveda_del on public.boveda_documentos for delete to authenticated using (privado.boveda_abierta() and privado.es_super());
revoke all on public.boveda_documentos from anon;

-- Bitácora de la bóveda: solo la ve el administrador principal; se escribe con boveda_registrar()
create table if not exists public.boveda_accesos (
  id bigint generated always as identity primary key,
  perfil_id uuid references public.perfiles(id) on delete set null,
  documento_id uuid references public.boveda_documentos(id) on delete set null,
  titulo text,
  accion text not null check (accion in ('abrir_boveda', 'ver', 'descargar', 'subir', 'editar', 'borrar')),
  created_at timestamptz not null default now()
);
create index if not exists boveda_accesos_fecha on public.boveda_accesos (created_at desc);
create index if not exists boveda_accesos_perfil on public.boveda_accesos (perfil_id);
create index if not exists boveda_accesos_doc on public.boveda_accesos (documento_id);
alter table public.boveda_accesos enable row level security;
drop policy if exists boveda_accesos_sel on public.boveda_accesos;
create policy boveda_accesos_sel on public.boveda_accesos for select to authenticated using (privado.es_super() and privado.boveda_abierta());
revoke all on public.boveda_accesos from anon;

create or replace function public.boveda_registrar(p_accion text, p_documento uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not privado.boveda_abierta() then raise exception 'La bóveda está cerrada. Escribe tu contraseña para entrar.'; end if;
  if p_documento is not null then
    select d.titulo into t from public.boveda_documentos d where d.id = p_documento and privado.tiene_empresa(d.empresa_id);
    if t is null then raise exception 'Documento no encontrado'; end if;
  end if;
  insert into public.boveda_accesos (perfil_id, documento_id, titulo, accion) values (auth.uid(), p_documento, t, p_accion);
end $$;
revoke execute on function public.boveda_registrar(text, uuid) from public, anon;
grant execute on function public.boveda_registrar(text, uuid) to authenticated;

-- Al borrar un documento queda registrado quién y cuál
create or replace function privado.tg_boveda_borrado()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.boveda_accesos (perfil_id, documento_id, titulo, accion) values (auth.uid(), null, old.titulo, 'borrar');
  return old;
end $$;
drop trigger if exists boveda_documentos_borrado on public.boveda_documentos;
create trigger boveda_documentos_borrado after delete on public.boveda_documentos for each row execute function privado.tg_boveda_borrado();

-- Archivos: bucket privado aparte. Ruta <empresa_id>/<uuid>-<archivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('boveda', 'boveda', false, 26214400, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists boveda_storage_select on storage.objects;
drop policy if exists boveda_storage_insert on storage.objects;
drop policy if exists boveda_storage_delete on storage.objects;
create policy boveda_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'boveda' and privado.boveda_abierta() and privado.tiene_empresa(((storage.foldername(name))[1])::uuid));
create policy boveda_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'boveda' and privado.boveda_abierta() and privado.tiene_empresa(((storage.foldername(name))[1])::uuid));
create policy boveda_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'boveda' and privado.boveda_abierta() and privado.es_super());

select 'CHK|ok · bóveda ' || (select count(*) from storage.buckets where id = 'boveda') || ' · super ' || (select count(*) from public.perfiles where es_super) as resultado;
