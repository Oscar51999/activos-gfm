-- ───────────── 0059 · Rol "Según su área" y avisos por correo de Incidencias y Compras ─────────────
set lock_timeout = '8s';

-- El usuario toma permisos y avisos de su área (RH, Finanzas…); al cambiar de área se ajustan solos.
alter table public.perfiles add column if not exists segun_area boolean not null default false;

-- Nuevos temas de avisos por correo: 'incidencias' (RH) y 'compras' (Finanzas).
-- Se envuelve la función de pendientes actual para agregarle esas secciones sin tocar las demás.
do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'privado' and p.proname = 'pendientes_base') then
    alter function privado.pendientes(uuid) rename to pendientes_base;
  end if;
end $$;

create or replace function privado.pendientes(p_perfil uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb := privado.pendientes_base(p_perfil);
  p public.perfiles; u text := coalesce(privado.ajuste('app_url'), '');
  extra jsonb := '[]'::jsonb; items jsonb;
begin
  if r is null then return null; end if;
  select * into p from public.perfiles where id = p_perfil;

  if 'incidencias' = any(p.avisos) then
    select jsonb_agg(x order by x->>'orden') into items from (
      select jsonb_build_object('texto', coalesce(i.nombre, '') || ' · ' || coalesce(nullif(i.tipo, ''), i.categoria, 'Incidencia'),
             'detalle', case i.estado when 'autorizada_jefe' then 'Autorizada por el jefe: falta registrarla en RH' else 'Esperando autorización del jefe' end
               || coalesce(' · ' || to_char(i.fecha_inicio, 'DD/MM') || coalesce(' al ' || to_char(i.fecha_fin, 'DD/MM'), ''), '') || ' · ' || i.folio,
             'url', u || '/incidencias', 'urgente', i.estado = 'autorizada_jefe' and i.fecha_inicio is not null and i.fecha_inicio <= current_date,
             'orden', (case i.estado when 'autorizada_jefe' then '0' else '1' end) || coalesce(to_char(i.fecha_inicio, 'YYYYMMDD'), '99999999')) x
        from public.rh_incidencias i
       where i.estado in ('autorizada_jefe', 'pendiente_jefe')
         and (i.empresa_id is null or i.empresa_id in (select privado.empresas_de(p.id)))
       limit 40) t;
    if items is not null then extra := extra || jsonb_build_array(jsonb_build_object('modulo', 'incidencias', 'titulo', 'Incidencias de RH por atender', 'items', items)); end if;
  end if;

  if 'compras' = any(p.avisos) then
    select jsonb_agg(x) into items from (
      select jsonb_build_object('texto', o.folio || ' · ' || coalesce(o.proveedor, 'Sin proveedor'),
             'detalle', 'Orden de compra por autorizar' || coalesce(' · $' || to_char(coalesce(o.total_mxn, o.total), 'FM999,999,990.00'), '') || coalesce(' · ' || o.solicitante, ''),
             'url', u || '/compras', 'urgente', o.fecha_alta < now() - interval '3 days') x
        from public.compras_oc o
       where o.estado = 'por_autorizar' and (o.empresa_id is null or o.empresa_id in (select privado.empresas_de(p.id)))
      union all
      select jsonb_build_object('texto', g.folio || ' · ' || coalesce(g.solicitante, ''),
             'detalle', (case g.tipo when 'solicitud' then 'Solicitud de recurso pendiente' else 'Comprobación de gastos pendiente' end)
               || coalesce(' · $' || to_char(coalesce(g.monto_solicitado, g.monto_comprobado), 'FM999,999,990.00'), ''),
             'url', u || '/compras', 'urgente', false)
        from public.compras_gastos g
       where g.estado = 'pendiente' and (g.empresa_id is null or g.empresa_id in (select privado.empresas_de(p.id)))
      limit 40) t;
    if items is not null then extra := extra || jsonb_build_array(jsonb_build_object('modulo', 'compras', 'titulo', 'Compras y gastos por autorizar', 'items', items)); end if;
  end if;

  if jsonb_array_length(extra) = 0 then return r; end if;
  r := jsonb_set(r, '{secciones}', coalesce(r->'secciones', '[]'::jsonb) || extra);
  return jsonb_set(r, '{total}', to_jsonb((select coalesce(sum(jsonb_array_length(s->'items')), 0) from jsonb_array_elements(r->'secciones') s)));
end $$;

select 'CHK|ok · prueba ' || coalesce((privado.pendientes((select id from public.perfiles where usuario ilike 'oscar cota' limit 1))->>'total'), 'null')
       || ' · incidencias abiertas ' || (select count(*) from public.rh_incidencias where estado in ('autorizada_jefe', 'pendiente_jefe'))
       || ' · OC por autorizar ' || (select count(*) from public.compras_oc where estado = 'por_autorizar') as resultado;
