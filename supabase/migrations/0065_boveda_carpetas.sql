-- ───────────── 0065 · Carpetas con contraseña dentro de la Bóveda ─────────────
-- Quien tiene acceso a la bóveda crea carpetas con su propia contraseña. Los documentos de una carpeta
-- (y sus archivos) solo se ven después de escribir la contraseña de esa carpeta; queda abierta 15 minutos.
-- La contraseña se guarda cifrada (bcrypt) y nunca sale de la base. 5 intentos fallidos en 15 min la bloquean.
set lock_timeout = '8s';

create table if not exists public.boveda_carpetas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) > 0),
  descripcion text,
  clave_hash text not null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists boveda_carpetas_created_by on public.boveda_carpetas (created_by);
drop trigger if exists boveda_carpetas_updated on public.boveda_carpetas;
create trigger boveda_carpetas_updated before update on public.boveda_carpetas for each row execute function privado.tg_set_updated_at();
alter table public.boveda_carpetas enable row level security;
drop policy if exists boveda_carpetas_sel on public.boveda_carpetas;
create policy boveda_carpetas_sel on public.boveda_carpetas for select to authenticated using (privado.boveda_abierta());
-- se crean, cambian y borran solo con las funciones de abajo; la contraseña cifrada no se puede leer
revoke all on public.boveda_carpetas from anon, authenticated;
grant select (id, nombre, descripcion, created_by, created_at, updated_at) on public.boveda_carpetas to authenticated;

-- Quién tiene abierta qué carpeta y hasta cuándo
create table if not exists public.boveda_carpeta_aperturas (
  perfil_id uuid not null references public.perfiles(id) on delete cascade,
  carpeta_id uuid not null references public.boveda_carpetas(id) on delete cascade,
  hasta timestamptz not null,
  primary key (perfil_id, carpeta_id)
);
create index if not exists boveda_carpeta_aperturas_carpeta on public.boveda_carpeta_aperturas (carpeta_id);
alter table public.boveda_carpeta_aperturas enable row level security;
revoke all on public.boveda_carpeta_aperturas from anon, authenticated;

alter table public.boveda_documentos add column if not exists carpeta_id uuid references public.boveda_carpetas(id) on delete restrict;
create index if not exists boveda_documentos_carpeta on public.boveda_documentos (carpeta_id);

alter table public.boveda_accesos add column if not exists carpeta_id uuid references public.boveda_carpetas(id) on delete set null;
create index if not exists boveda_accesos_carpeta on public.boveda_accesos (carpeta_id);
alter table public.boveda_accesos drop constraint if exists boveda_accesos_accion_check;
alter table public.boveda_accesos add constraint boveda_accesos_accion_check check (accion in (
  'abrir_boveda', 'ver', 'descargar', 'subir', 'editar', 'borrar',
  'crear_carpeta', 'abrir_carpeta', 'clave_incorrecta', 'cambiar_clave', 'editar_carpeta', 'borrar_carpeta'));

create or replace function privado.carpeta_abierta(p_carpeta uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_carpeta is null or exists (select 1 from public.boveda_carpeta_aperturas a
    where a.perfil_id = auth.uid() and a.carpeta_id = p_carpeta and a.hasta > now())
$$;
-- ¿Este archivo es de una carpeta que la persona no ha abierto? (sin RLS, para no confundir "oculto" con "no existe")
create or replace function privado.boveda_archivo_bloqueado(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.boveda_documentos d where d.archivo_path = p_path and not privado.carpeta_abierta(d.carpeta_id))
$$;
grant execute on function privado.carpeta_abierta(uuid), privado.boveda_archivo_bloqueado(text) to authenticated;

-- Documentos: además de la bóveda abierta, su carpeta debe estar abierta
drop policy if exists boveda_sel on public.boveda_documentos;
drop policy if exists boveda_ins on public.boveda_documentos;
drop policy if exists boveda_upd on public.boveda_documentos;
drop policy if exists boveda_del on public.boveda_documentos;
create policy boveda_sel on public.boveda_documentos for select to authenticated
  using (privado.boveda_abierta() and privado.tiene_empresa(empresa_id) and privado.carpeta_abierta(carpeta_id));
create policy boveda_ins on public.boveda_documentos for insert to authenticated
  with check (privado.boveda_abierta() and privado.tiene_empresa(empresa_id) and privado.carpeta_abierta(carpeta_id));
create policy boveda_upd on public.boveda_documentos for update to authenticated
  using (privado.boveda_abierta() and privado.tiene_empresa(empresa_id) and privado.carpeta_abierta(carpeta_id))
  with check (privado.boveda_abierta() and privado.tiene_empresa(empresa_id) and privado.carpeta_abierta(carpeta_id));
create policy boveda_del on public.boveda_documentos for delete to authenticated
  using (privado.boveda_abierta() and privado.es_super() and privado.carpeta_abierta(carpeta_id));

drop policy if exists boveda_storage_select on storage.objects;
create policy boveda_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'boveda' and privado.boveda_abierta() and privado.tiene_empresa(((storage.foldername(name))[1])::uuid)
         and not privado.boveda_archivo_bloqueado(name));

-- ═════════ Funciones ═════════
create or replace function public.boveda_crear_carpeta(p_nombre text, p_clave text, p_descripcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not privado.boveda_abierta() then raise exception 'La bóveda está cerrada. Escribe tu contraseña para entrar.'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escribe el nombre de la carpeta'; end if;
  if length(coalesce(p_clave, '')) < 4 then raise exception 'La contraseña de la carpeta debe tener al menos 4 caracteres'; end if;
  insert into public.boveda_carpetas (nombre, descripcion, clave_hash)
  values (trim(p_nombre), nullif(trim(coalesce(p_descripcion, '')), ''), extensions.crypt(p_clave, extensions.gen_salt('bf')))
  returning id into v;
  insert into public.boveda_carpeta_aperturas (perfil_id, carpeta_id, hasta) values (auth.uid(), v, now() + interval '15 minutes');
  insert into public.boveda_accesos (perfil_id, carpeta_id, titulo, accion) values (auth.uid(), v, trim(p_nombre), 'crear_carpeta');
  return v;
end $$;

create or replace function public.boveda_abrir_carpeta(p_carpeta uuid, p_clave text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare c record; fallos int; h timestamptz := now() + interval '15 minutes';
begin
  if not privado.boveda_abierta() then raise exception 'La bóveda está cerrada. Escribe tu contraseña para entrar.'; end if;
  select * into c from public.boveda_carpetas where id = p_carpeta;
  if c.id is null then raise exception 'La carpeta no existe'; end if;
  select count(*) into fallos from public.boveda_accesos
   where perfil_id = auth.uid() and carpeta_id = p_carpeta and accion = 'clave_incorrecta' and created_at > now() - interval '15 minutes';
  if fallos >= 5 then raise exception 'Demasiados intentos con contraseña incorrecta. Espera 15 minutos.'; end if;
  if c.clave_hash <> extensions.crypt(coalesce(p_clave, ''), c.clave_hash) then
    insert into public.boveda_accesos (perfil_id, carpeta_id, titulo, accion) values (auth.uid(), c.id, c.nombre, 'clave_incorrecta');
    return null;   -- null = contraseña incorrecta (el intento queda registrado)
  end if;
  insert into public.boveda_carpeta_aperturas (perfil_id, carpeta_id, hasta) values (auth.uid(), c.id, h)
  on conflict (perfil_id, carpeta_id) do update set hasta = excluded.hasta;
  insert into public.boveda_accesos (perfil_id, carpeta_id, titulo, accion) values (auth.uid(), c.id, c.nombre, 'abrir_carpeta');
  return h;
end $$;

create or replace function public.boveda_cerrar_carpetas()
returns void language sql security definer set search_path = '' as $$
  delete from public.boveda_carpeta_aperturas where perfil_id = auth.uid()
$$;

-- Cambiar nombre, descripción o contraseña: quien la creó (con la contraseña actual) o el administrador principal
create or replace function public.boveda_editar_carpeta(p_carpeta uuid, p_nombre text, p_descripcion text default null,
  p_clave_actual text default null, p_clave_nueva text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  if not privado.boveda_abierta() then raise exception 'La bóveda está cerrada. Escribe tu contraseña para entrar.'; end if;
  select * into c from public.boveda_carpetas where id = p_carpeta;
  if c.id is null then raise exception 'La carpeta no existe'; end if;
  if not (privado.es_super() or c.created_by = auth.uid()) then raise exception 'Solo quien creó la carpeta o el administrador principal pueden cambiarla'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escribe el nombre de la carpeta'; end if;
  if coalesce(p_clave_nueva, '') <> '' then
    if length(p_clave_nueva) < 4 then raise exception 'La contraseña de la carpeta debe tener al menos 4 caracteres'; end if;
    if not privado.es_super() and c.clave_hash <> extensions.crypt(coalesce(p_clave_actual, ''), c.clave_hash) then
      insert into public.boveda_accesos (perfil_id, carpeta_id, titulo, accion) values (auth.uid(), c.id, c.nombre, 'clave_incorrecta');
      raise exception 'La contraseña actual de la carpeta no es correcta';
    end if;
    update public.boveda_carpetas set clave_hash = extensions.crypt(p_clave_nueva, extensions.gen_salt('bf')) where id = c.id;
    delete from public.boveda_carpeta_aperturas where carpeta_id = c.id and perfil_id <> auth.uid();   -- los demás la vuelven a pedir
    insert into public.boveda_accesos (perfil_id, carpeta_id, titulo, accion) values (auth.uid(), c.id, c.nombre, 'cambiar_clave');
  end if;
  update public.boveda_carpetas set nombre = trim(p_nombre), descripcion = nullif(trim(coalesce(p_descripcion, '')), '') where id = c.id;
  if trim(p_nombre) <> c.nombre or coalesce(p_descripcion, '') <> coalesce(c.descripcion, '') then
    insert into public.boveda_accesos (perfil_id, carpeta_id, titulo, accion) values (auth.uid(), c.id, trim(p_nombre), 'editar_carpeta');
  end if;
end $$;

-- Borrar: solo vacía, y solo quien la creó o el administrador principal
create or replace function public.boveda_borrar_carpeta(p_carpeta uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  if not privado.boveda_abierta() then raise exception 'La bóveda está cerrada. Escribe tu contraseña para entrar.'; end if;
  select * into c from public.boveda_carpetas where id = p_carpeta;
  if c.id is null then raise exception 'La carpeta no existe'; end if;
  if not (privado.es_super() or c.created_by = auth.uid()) then raise exception 'Solo quien creó la carpeta o el administrador principal pueden borrarla'; end if;
  if exists (select 1 from public.boveda_documentos where carpeta_id = c.id) then raise exception 'La carpeta tiene documentos. Muévelos o bórralos primero.'; end if;
  insert into public.boveda_accesos (perfil_id, carpeta_id, titulo, accion) values (auth.uid(), null, c.nombre, 'borrar_carpeta');
  delete from public.boveda_carpetas where id = c.id;
end $$;

-- Registrar ver/descargar: también exige la carpeta abierta
create or replace function public.boveda_registrar(p_accion text, p_documento uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t text; c uuid;
begin
  if not privado.boveda_abierta() then raise exception 'La bóveda está cerrada. Escribe tu contraseña para entrar.'; end if;
  if p_documento is not null then
    select d.titulo, d.carpeta_id into t, c from public.boveda_documentos d
     where d.id = p_documento and privado.tiene_empresa(d.empresa_id) and privado.carpeta_abierta(d.carpeta_id);
    if t is null then raise exception 'Documento no encontrado'; end if;
  end if;
  insert into public.boveda_accesos (perfil_id, documento_id, carpeta_id, titulo, accion) values (auth.uid(), p_documento, c, t, p_accion);
end $$;

revoke execute on function public.boveda_crear_carpeta(text, text, text), public.boveda_abrir_carpeta(uuid, text), public.boveda_cerrar_carpetas(),
  public.boveda_editar_carpeta(uuid, text, text, text, text), public.boveda_borrar_carpeta(uuid), public.boveda_registrar(text, uuid) from public, anon;
grant execute on function public.boveda_crear_carpeta(text, text, text), public.boveda_abrir_carpeta(uuid, text), public.boveda_cerrar_carpetas(),
  public.boveda_editar_carpeta(uuid, text, text, text, text), public.boveda_borrar_carpeta(uuid), public.boveda_registrar(text, uuid) to authenticated;

select 'CHK|ok · carpetas ' || (select count(*) from information_schema.tables where table_name in ('boveda_carpetas','boveda_carpeta_aperturas')) as resultado;
