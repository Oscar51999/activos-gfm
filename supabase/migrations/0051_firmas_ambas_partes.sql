-- 0051 · Resguardos: saber si están firmados por AMBAS partes (quien entrega y quien recibe).
-- La carta escaneada firmada en papel y los resguardos del ERP anterior cuentan como firmados por los dos.
create or replace view public.v_movimientos with (security_invoker = true) as
select m.id, m.folio, m.tipo, m.fecha, m.empresa_id, e.nombre as empresa, m.cancelado,
       m.a_empleado_id, trim(coalesce(emp.nombres,'') || ' ' || coalesce(emp.apellidos,'')) as a_empleado,
       m.a_ubicacion_id, u.nombre as a_ubicacion, m.recibe_nombre, m.entrega_nombre,
       (m.firma_recibe is not null or m.documento is not null) as firmado,
       (select count(*) from public.movimiento_activos ma where ma.movimiento_id = m.id) as num_activos,
       p.nombre as capturo,
       (m.firma_recibe is not null or m.documento is not null) as firma_recibe_ok,
       (m.firma_entrega is not null or m.documento is not null or m.firma_recibe = 'erp-anterior') as firma_entrega_ok,
       ((m.firma_recibe is not null and (m.firma_entrega is not null or m.firma_recibe = 'erp-anterior')) or m.documento is not null) as firmado_ambas
from public.movimientos m
join public.empresas e on e.id = m.empresa_id
left join public.empleados emp on emp.id = m.a_empleado_id
left join public.ubicaciones u on u.id = m.a_ubicacion_id
left join public.perfiles p on p.id = m.created_by;

select 'CHK|51|' || count(*) filter (where firmado_ambas) || ' ambas, ' || count(*) filter (where not firmado_ambas and not cancelado) || ' pendientes'
  from public.v_movimientos;

-- Último resguardo de cada activo con su estado de firmas (columna "Firmas" en la lista de activos).
create or replace view public.v_activo_resguardo with (security_invoker = true) as
select distinct on (ma.activo_id) ma.activo_id, v.id as movimiento_id, v.folio, v.tipo, v.fecha,
       v.firma_entrega_ok, v.firma_recibe_ok, v.firmado_ambas
  from public.movimiento_activos ma
  join public.v_movimientos v on v.id = ma.movimiento_id
 where not v.cancelado
 order by ma.activo_id, v.fecha desc;
grant select on public.v_activo_resguardo to authenticated;

select 'CHK|51b|' || count(*) || ' activos con resguardo' from public.v_activo_resguardo;
