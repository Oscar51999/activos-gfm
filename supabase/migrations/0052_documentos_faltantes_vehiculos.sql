-- 0052 · Recordatorio de documentos faltantes en vehículos (factura, póliza, tarjeta de circulación, revista, tenencia).
-- La lista se puede cambiar en privado.ajustes ('docs_vehiculo', separados por coma).
insert into privado.ajustes (clave, valor) values ('docs_vehiculo', 'factura,poliza_seguro,tarjeta_circulacion,revista_vehicular,tenencia')
  on conflict (clave) do nothing;

create or replace function privado.docs_vehiculo() returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce((select string_to_array(replace(valor, ' ', ''), ',') from privado.ajustes where clave = 'docs_vehiculo'),
                  array['factura', 'poliza_seguro', 'tarjeta_circulacion', 'revista_vehicular', 'tenencia'])
$$;

-- Vehículos (categoría Vehículos o sus subcategorías) y qué documentos vigentes les faltan.
-- Un documento vencido cuenta como faltante.
create or replace function public.vehiculos_documentos_faltantes()
returns table (activo_id uuid, codigo text, numero_economico text, descripcion text, placa text, empresa text, responsable text, faltan text[], vencidos text[])
language sql stable security definer set search_path = '' as $$
  with req as (select unnest(privado.docs_vehiculo()) as tipo),
  veh as (
    select a.id, a.codigo, a.numero_economico, a.descripcion, v.placa, coalesce(em.nombre_corto, em.nombre) as empresa,
           nullif(trim(coalesce(e.nombres, '') || ' ' || coalesce(e.apellidos, '')), '') as responsable
      from public.activos a
      join public.categorias c on c.id = a.categoria_id
      left join public.categorias cp on cp.id = c.padre_id
      join public.empresas em on em.id = a.empresa_id
      left join public.activo_vehiculo v on v.activo_id = a.id
      left join public.empleados e on e.id = a.responsable_id
     where 'Vehículos' in (c.nombre, cp.nombre) and a.estatus not in ('baja', 'siniestrado') and privado.tiene_empresa(a.empresa_id)
  )
  select veh.id, veh.codigo, veh.numero_economico, veh.descripcion, veh.placa, veh.empresa, veh.responsable,
         array(select r.tipo from req r where not exists (select 1 from public.documentos d where d.activo_id = veh.id and d.tipo = r.tipo and d.vigente
                 and (d.fecha_vencimiento is null or d.fecha_vencimiento >= current_date))),
         array(select r.tipo from req r where exists (select 1 from public.documentos d where d.activo_id = veh.id and d.tipo = r.tipo and d.vigente
                 and d.fecha_vencimiento < current_date))
    from veh
   order by veh.codigo
$$;
revoke execute on function public.vehiculos_documentos_faltantes() from public, anon;
grant execute on function public.vehiculos_documentos_faltantes() to authenticated;

-- Campana: cuántos vehículos tienen documentos pendientes (solo para quien edita activos).
create or replace function public.mis_notificaciones() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'oc_por_autorizar', case when privado.compras_puede('oc_autorizar') then (select count(*) from public.compras_oc o where o.estado = 'por_autorizar' and (o.empresa_id is null or privado.tiene_empresa(o.empresa_id) or privado.es_admin())) else 0 end,
    'comp_por_revisar', case when privado.compras_puede('comp_autorizar') then (select count(*) from public.compras_gastos g where g.tipo = 'comprobacion' and g.estado in ('recibida', 'revision') and (g.empresa_id is null or privado.tiene_empresa(g.empresa_id) or privado.es_admin())) else 0 end,
    'sol_pendientes', case when privado.compras_puede('comp_autorizar') then (select count(*) from public.compras_gastos g where g.tipo = 'solicitud' and g.estado = 'pendiente' and (g.empresa_id is null or privado.tiene_empresa(g.empresa_id) or privado.es_admin())) else 0 end,
    'propuestas', case when privado.puede_editar() then (select count(*) from public.propuestas_alta p where p.estado = 'pendiente' and (p.empresa_id is null or privado.tiene_empresa(p.empresa_id))) else 0 end,
    'rh_por_registrar', case when privado.compras_puede('rh_registrar') then (select count(*) from public.rh_incidencias i where i.estado = 'autorizada_jefe' and (i.empresa_id is null or privado.tiene_empresa(i.empresa_id) or privado.es_admin())) else 0 end,
    'req_pendientes', case when privado.compras_puede('req_ver') or privado.compras_puede('req_autorizar') then (select count(*) from public.compras_requisiciones q where q.estado = 'pendiente' and (q.empresa_id is null or privado.tiene_empresa(q.empresa_id) or privado.es_admin())) else 0 end,
    'decisiones_error', (select count(*) from public.compras_decisiones d where d.usuario = auth.uid() and d.estado = 'error' and d.resuelto_at > now() - interval '2 days'),
    'km_pendiente', (select count(*) from public.mis_vehiculos_km() v where v.km_fecha is null or v.km_fecha < now() - interval '7 days'),
    'bajas_con_equipo', case when privado.puede_resguardar() then (select count(distinct e.id) from public.empleados e join public.activos a on a.responsable_id = e.id
                          where not e.activo and a.estatus not in ('baja') and privado.tiene_empresa(a.empresa_id)) else 0 end,
    'docs_vehiculos', case when privado.puede_editar() then (select count(*) from public.vehiculos_documentos_faltantes() f where cardinality(f.faltan) > 0) else 0 end
  )
$$;
revoke execute on function public.mis_notificaciones() from public, anon;
grant execute on function public.mis_notificaciones() to authenticated;

select 'CHK|52|' || count(*) || ' vehículos, ' || count(*) filter (where cardinality(faltan) > 0) || ' con faltantes'
  from public.vehiculos_documentos_faltantes();
