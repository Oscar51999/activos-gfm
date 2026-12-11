-- ───────────── 0063 · Fallas en inmuebles: se LEEN los reportes del formulario inmuebles.gfmexico.mx (solo lectura) ─────────────
-- Mismo esquema que la Mesa de ayuda (0032): cada 15 min se pide ?action=list al Apps Script "Backend Fallas Inmuebles GFM"
-- y se guarda aquí. Los reportes se atienden en su panel (inmuebles.gfmexico.mx/panel.html); el ERP solo los muestra
-- ligados a su inmueble.
set lock_timeout = '8s';

create table if not exists public.fallas_inmuebles (
  id text primary key,                          -- INM-00001
  creado timestamptz, nombre text, area text, empresa_txt text, inmueble_txt text, zona text, categoria text, urgencia text,
  contacto text, descripcion text, estado text, notas text, causa text, responsable text, compromiso date, costo numeric(14,2),
  solucion text, fecha_atendido timestamptz, fecha_resuelto timestamptz, fecha_cierre timestamptz, imagenes int not null default 0,
  inmueble_id uuid references public.inmuebles(id) on delete set null,
  empresa_id uuid references public.empresas(id) on delete set null,
  sincronizado_at timestamptz not null default now()
);
create index if not exists fallas_inmuebles_inmueble on public.fallas_inmuebles (inmueble_id);
create index if not exists fallas_inmuebles_creado on public.fallas_inmuebles (creado desc);
alter table public.fallas_inmuebles enable row level security;
drop policy if exists fallas_inm_select on public.fallas_inmuebles;
-- Administradores y supervisores ven todas; el resto, las de sus empresas
create policy fallas_inm_select on public.fallas_inmuebles for select to authenticated
  using (privado.puede_editar() or empresa_id is null or privado.tiene_empresa(empresa_id));
revoke insert, update, delete on public.fallas_inmuebles from authenticated, anon;

insert into privado.ajustes (clave, valor) values
  ('fallas_inm_url', 'https://script.google.com/macros/s/AKfycbzGlpUGhZrzwEbqxPWKii1I5pEhRqXnAVq2zkYTXZFVjpVFHNdbTcQcPMHPvXiNxki4UA/exec')
on conflict (clave) do update set valor = excluded.valor;

create or replace function privado.a_numero(t text) returns numeric language plpgsql immutable as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  return replace(replace(btrim(t), '$', ''), ',', '')::numeric;
exception when others then return null;
end $$;

-- Procesa la última respuesta del formulario y pide la siguiente (corre cada 15 min)
create or replace function privado.fallas_inm_sync() returns integer language plpgsql security definer set search_path = '' as $$
declare req bigint := nullif(privado.ajuste('fallas_inm_req'), '')::bigint; resp record; j jsonb; t jsonb; n int := 0;
        inm record; emp uuid; url text := privado.ajuste('fallas_inm_url');
begin
  if req is not null then
    select status_code, content into resp from net._http_response where id = req;
    if resp.status_code = 200 then
      begin j := resp.content::jsonb; exception when others then j := null; end;
      if j is not null and (j->>'ok')::boolean then
        for t in select * from jsonb_array_elements(coalesce(j->'tickets', '[]'::jsonb)) loop
          continue when coalesce(t->>'id', '') = '';
          select i.id, i.empresa_id into inm from public.inmuebles i where upper(btrim(i.nombre)) = upper(btrim(t->>'inmueble')) order by i.activo desc limit 1;
          select e.id into emp from public.empresas e where upper(e.nombre) = upper(btrim(t->>'empresa')) or upper(coalesce(e.nombre_corto, '')) = upper(btrim(t->>'empresa')) limit 1;
          insert into public.fallas_inmuebles as x (id, creado, nombre, area, empresa_txt, inmueble_txt, zona, categoria, urgencia, contacto, descripcion, estado, notas,
                 causa, responsable, compromiso, costo, solucion, fecha_atendido, fecha_resuelto, fecha_cierre, imagenes, inmueble_id, empresa_id, sincronizado_at)
          values (t->>'id', case when t->>'creado' ~ '^\d{12,}$' then to_timestamp((t->>'creado')::bigint / 1000.0) else privado.a_fecha(t->>'creado') end,
                  t->>'nombre', t->>'area', t->>'empresa', t->>'inmueble', t->>'zona', t->>'categoria', t->>'urgencia', t->>'contacto', t->>'descripcion', t->>'estado', t->>'notas',
                  nullif(t->>'causa', ''), nullif(t->>'responsable', ''), privado.a_fecha(t->>'compromiso')::date, privado.a_numero(t->>'costo'), nullif(t->>'solucion', ''),
                  privado.a_fecha(t->>'fecha_atendido'), privado.a_fecha(t->>'fecha_resuelto'), privado.a_fecha(t->>'fecha_cierre'),
                  coalesce(jsonb_array_length(case when jsonb_typeof(t->'imagenes') = 'array' then t->'imagenes' else '[]'::jsonb end), 0),
                  inm.id, coalesce(inm.empresa_id, emp), now())
          on conflict (id) do update set creado = coalesce(excluded.creado, x.creado), nombre = excluded.nombre, area = excluded.area, empresa_txt = excluded.empresa_txt,
            inmueble_txt = excluded.inmueble_txt, zona = excluded.zona, categoria = excluded.categoria, urgencia = excluded.urgencia, contacto = excluded.contacto,
            descripcion = excluded.descripcion, estado = excluded.estado, notas = excluded.notas, causa = excluded.causa, responsable = excluded.responsable,
            compromiso = excluded.compromiso, costo = excluded.costo, solucion = excluded.solucion, fecha_atendido = excluded.fecha_atendido,
            fecha_resuelto = excluded.fecha_resuelto, fecha_cierre = excluded.fecha_cierre, imagenes = excluded.imagenes,
            inmueble_id = excluded.inmueble_id, empresa_id = excluded.empresa_id, sincronizado_at = now();
          n := n + 1;
        end loop;
        delete from public.fallas_inmuebles where id not in (select x->>'id' from jsonb_array_elements(coalesce(j->'tickets', '[]'::jsonb)) x where x->>'id' is not null);
        perform privado.poner_ajuste('fallas_inm_ultimo', now()::text || ' · ' || n || ' reporte(s)');
      end if;
    end if;
  end if;
  if url is not null then
    perform privado.poner_ajuste('fallas_inm_req', net.http_get(url := url || '?action=list', timeout_milliseconds := 30000)::text);
  end if;
  return n;
exception when others then
  perform privado.poner_ajuste('fallas_inm_ultimo', now()::text || ' · error: ' || left(sqlerrm, 120));
  return -1;
end $$;

create or replace function public.fallas_inm_sincronizar() returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  n := privado.fallas_inm_sync();
  return jsonb_build_object('procesados', n, 'ultimo', privado.ajuste('fallas_inm_ultimo'));
end $$;
revoke execute on function public.fallas_inm_sincronizar() from public, anon;
grant execute on function public.fallas_inm_sincronizar() to authenticated;

do $$ begin
  begin perform cron.unschedule('fallas-inmuebles-sync'); exception when others then null; end;
  perform cron.schedule('fallas-inmuebles-sync', '*/15 * * * *', 'select privado.fallas_inm_sync()');
exception when others then raise notice 'cron: %', sqlerrm;
end $$;
select privado.fallas_inm_sync();

select 'CHK|ok · fallas_inm_url ' || (privado.ajuste('fallas_inm_url') is not null) as resultado;
