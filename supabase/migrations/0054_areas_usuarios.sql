-- 0054 · Perfiles por área: el área decide qué módulos ve el usuario (y la base pone candados en lo sensible).
-- Sin área, área 'tics' o rol admin = ve todo, como antes. Los permisos de compras/RH (perfiles.compras) siguen igual.
alter table public.perfiles add column if not exists area text check (area is null or area in ('tics', 'rh', 'finanzas', 'flotilla', 'direccion', 'obra', 'empleado'));
alter table public.perfiles add column if not exists modulos text[];   -- ajuste por persona; null = los de su área

create or replace function privado.modulos_area(p_area text) returns text[] language sql immutable set search_path = '' as $$
  select case p_area
    when 'rh' then array['empleados', 'incidencias', 'activos', 'resguardos', 'vigencias']
    when 'finanzas' then array['compras', 'empleados', 'costos', 'activos', 'inmuebles']
    when 'flotilla' then array['activos', 'resguardos', 'flotilla', 'mantenimiento', 'vigencias', 'costos']
    when 'direccion' then array['activos', 'resguardos', 'empleados', 'incidencias', 'compras', 'requisiciones', 'costos', 'flotilla', 'mantenimiento', 'vigencias', 'inventario', 'inmuebles', 'ti']
    when 'obra' then array['activos', 'resguardos', 'mantenimiento', 'flotilla']
    when 'empleado' then array[]::text[]
    else null end
$$;

-- ¿El usuario actual puede ver este módulo?
create or replace function privado.tiene_modulo(p_mods text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.rol = 'admin' or p.area is null or p.area = 'tics'
           or coalesce(nullif(p.modulos, '{}'), privado.modulos_area(p.area)) && p_mods
      from public.perfiles p where p.id = auth.uid()), auth.uid() is null)
$$;
grant execute on function privado.tiene_modulo(text[]) to authenticated;

-- Solo el administrador cambia el área y los módulos de alguien.
create or replace function privado.tg_proteger_perfil()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not privado.es_admin() then
    if new.rol is distinct from old.rol or new.activo is distinct from old.activo
       or new.todas_empresas is distinct from old.todas_empresas or new.empleado_id is distinct from old.empleado_id
       or new.avisos is distinct from old.avisos or new.avisos_correo is distinct from old.avisos_correo
       or new.compras is distinct from old.compras or new.area is distinct from old.area or new.modulos is distinct from old.modulos then
      raise exception 'Solo un administrador puede cambiar rol, área, acceso, empleado, avisos o permisos';
    end if;
  end if;
  return new;
end $$;

-- ═════════════ Candados en la base (políticas RESTRICTIVAS: se suman a las que ya había) ═════════════
do $$
declare t record;
begin
  for t in select * from (values
      ('multas_siniestros', array['costos', 'flotilla']),
      ('licencias_software', array['vigencias', 'ti']),
      ('contratos', array['vigencias', 'costos', 'compras']),
      ('inmueble_pagos', array['inmuebles']),
      ('tickets_ayuda', array['ti']),
      ('viajes', array['flotilla', 'costos'])) v(tabla, mods)
  loop
    if to_regclass('public.' || t.tabla) is not null then
      execute format('drop policy if exists area_candado on public.%I', t.tabla);
      execute format('create policy area_candado on public.%I as restrictive for select to authenticated using (privado.tiene_modulo(%L::text[]))', t.tabla, t.mods);
    end if;
  end loop;
end $$;

-- Documentos de empleados (licencias, certificaciones…): solo quien ve empleados, el propio empleado o quien da resguardos.
drop policy if exists area_candado_docs on public.documentos;
create policy area_candado_docs on public.documentos as restrictive for select to authenticated
  using (empleado_id is null or empleado_id = privado.mi_empleado() or privado.tiene_modulo(array['empleados', 'resguardos']));

-- Funciones con costos: solo quien ve costos o flotilla.
create or replace function privado.ver_costos() returns boolean language sql stable security definer set search_path = '' as $$
  select privado.tiene_modulo(array['costos', 'flotilla'])
$$;

-- Costo por vehículo y reporte mensual: solo áreas con costos o flotilla.
drop function if exists public.costo_vehiculos(date, date);
create function public.costo_vehiculos(p_desde date, p_hasta date) returns table (
  activo_id uuid, codigo text, descripcion text, marca text, modelo text, placa text, empresa text, responsable text,
  km_recorridos numeric, litros numeric, gasto_combustible numeric, combustible_estimado boolean, gasto_servicios numeric, servicios int,
  costo_total numeric, costo_km numeric, km_litro numeric, gasto_multas numeric, multas int)
language sql stable security definer set search_path = '' as $$
  with precio as (select coalesce(nullif(privado.ajuste('precio_gasolina'), '')::numeric, 24.5) g, coalesce(nullif(privado.ajuste('precio_diesel'), '')::numeric, 26) d),
  veh as (
    select a.id, a.codigo, a.descripcion, ma.nombre marca, mo.nombre modelo, av.placa, coalesce(e.nombre_corto, e.nombre) empresa,
           nullif(trim(coalesce(em.nombres, '') || ' ' || coalesce(em.apellidos, '')), '') responsable, coalesce(av.combustible, '') comb_ficha
      from public.activos a
      join public.categorias c on c.id = a.categoria_id left join public.categorias cp on cp.id = c.padre_id
      join public.empresas e on e.id = a.empresa_id
      left join public.empleados em on em.id = a.responsable_id
      left join public.marcas ma on ma.id = a.marca_id left join public.modelos mo on mo.id = a.modelo_id
      left join public.activo_vehiculo av on av.activo_id = a.id
     where 'Vehículos' in (c.nombre, cp.nombre) and a.estatus <> 'baja' and privado.tiene_empresa(a.empresa_id) and privado.ver_costos()
  ), x as (
    select v.*,
      (select max(l.valor) from public.lecturas l where l.activo_id = v.id and l.tipo = 'km' and l.fecha::date between p_desde and p_hasta)
        - coalesce((select l.valor from public.lecturas l where l.activo_id = v.id and l.tipo = 'km' and l.fecha::date < p_desde order by l.fecha desc limit 1),
                   (select min(l.valor) from public.lecturas l where l.activo_id = v.id and l.tipo = 'km' and l.fecha::date between p_desde and p_hasta)) as km,
      (select sum(cc.litros) from public.cargas_combustible cc where cc.activo_id = v.id and cc.fecha::date between p_desde and p_hasta) as lts,
      (select sum(coalesce(cc.importe, cc.litros * case when coalesce(cc.combustible, v.comb_ficha) ~* 'di[eé]sel' then (select d from precio) else (select g from precio) end))
         from public.cargas_combustible cc where cc.activo_id = v.id and cc.fecha::date between p_desde and p_hasta) as gas,
      exists (select 1 from public.cargas_combustible cc where cc.activo_id = v.id and cc.fecha::date between p_desde and p_hasta and cc.importe is null) as estimado,
      (select sum(o.costo) from public.ordenes_trabajo o where o.activo_id = v.id and o.estatus = 'terminada' and coalesce(o.fecha_fin, o.created_at)::date between p_desde and p_hasta) as serv,
      (select count(*)::int from public.ordenes_trabajo o where o.activo_id = v.id and o.estatus = 'terminada' and coalesce(o.fecha_fin, o.created_at)::date between p_desde and p_hasta) as nserv,
      (select sum(coalesce(ms.monto, 0) + coalesce(ms.deducible, 0)) from public.multas_siniestros ms where ms.activo_id = v.id and ms.fecha::date between p_desde and p_hasta) as mult,
      (select count(*)::int from public.multas_siniestros ms where ms.activo_id = v.id and ms.fecha::date between p_desde and p_hasta) as nmult
    from veh v
  )
  select x.id, x.codigo, x.descripcion, x.marca, x.modelo, x.placa, x.empresa, x.responsable,
         nullif(greatest(coalesce(x.km, 0), 0), 0), x.lts, round(x.gas, 2), x.estimado, x.serv, x.nserv,
         nullif(round(coalesce(x.gas, 0) + coalesce(x.serv, 0) + coalesce(x.mult, 0), 2), 0),
         case when coalesce(x.km, 0) > 0 then round((coalesce(x.gas, 0) + coalesce(x.serv, 0) + coalesce(x.mult, 0)) / x.km, 2) end,
         case when coalesce(x.km, 0) > 0 and coalesce(x.lts, 0) > 0 then round(x.km / x.lts, 2) end,
         x.mult, x.nmult
    from x
   order by (coalesce(x.gas, 0) + coalesce(x.serv, 0) + coalesce(x.mult, 0)) desc, x.codigo
$$;
revoke execute on function public.costo_vehiculos(date, date) from public, anon;
grant execute on function public.costo_vehiculos(date, date) to authenticated;

create or replace function public.reporte_mensual(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if auth.uid() is null then return null; end if;
  if not privado.tiene_modulo(array['costos']) then raise exception 'Tu área no tiene acceso al reporte mensual'; end if;
  with act as (select a.* from public.activos a where privado.tiene_empresa(a.empresa_id)),
  veh as (select * from public.costo_vehiculos(p_desde, p_hasta)),
  movs as (select * from public.v_movimientos m where privado.tiene_empresa(m.empresa_id) and not m.cancelado)
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta, 'generado', now(),
    'empresas', (select coalesce(jsonb_agg(jsonb_build_object('empresa', coalesce(e.nombre_corto, e.nombre), 'total', t.total, 'asignados', t.asig, 'disponibles', t.disp,
                    'mantenimiento', t.mant, 'valor', t.valor) order by t.total desc), '[]')
                  from (select empresa_id, count(*) total, count(*) filter (where estatus = 'asignado') asig, count(*) filter (where estatus = 'disponible') disp,
                               count(*) filter (where estatus = 'mantenimiento') mant, sum(valor_referencia) valor
                          from act where estatus <> 'baja' group by empresa_id) t join public.empresas e on e.id = t.empresa_id),
    'altas', (select count(*) from act where fecha_alta between p_desde and p_hasta),
    'altas_lista', (select coalesce(jsonb_agg(jsonb_build_object('codigo', codigo, 'descripcion', descripcion) order by codigo), '[]')
                     from (select codigo, descripcion from act where fecha_alta between p_desde and p_hasta order by codigo limit 25) z),
    'bajas', (select count(*) from public.bajas_activos b where b.estatus = 'autorizada' and b.autorizado_at::date between p_desde and p_hasta and privado.tiene_empresa(b.empresa_id)),
    'bajas_lista', (select coalesce(jsonb_agg(jsonb_build_object('codigo', a.codigo, 'descripcion', a.descripcion, 'motivo', b.motivo)), '[]')
                     from public.bajas_activos b join public.activos a on a.id = b.activo_id
                    where b.estatus = 'autorizada' and b.autorizado_at::date between p_desde and p_hasta and privado.tiene_empresa(b.empresa_id)),
    'resguardos', jsonb_build_object(
        'asignaciones', (select count(*) from movs where tipo = 'asignacion' and fecha::date between p_desde and p_hasta),
        'devoluciones', (select count(*) from movs where tipo = 'devolucion' and fecha::date between p_desde and p_hasta),
        'traspasos', (select count(*) from movs where tipo = 'traspaso' and fecha::date between p_desde and p_hasta),
        'sin_firma', (select count(*) from movs where not firmado_ambas)),
    'vehiculos', jsonb_build_object(
        'total', (select count(*) from veh),
        'costo', (select coalesce(sum(costo_total), 0) from veh),
        'combustible', (select coalesce(sum(gasto_combustible), 0) from veh),
        'servicios', (select coalesce(sum(gasto_servicios), 0) from veh),
        'multas', (select coalesce(sum(gasto_multas), 0) from veh),
        'km', (select coalesce(sum(km_recorridos), 0) from veh),
        'litros', (select coalesce(sum(litros), 0) from veh),
        'top', (select coalesce(jsonb_agg(jsonb_build_object('codigo', codigo, 'vehiculo', coalesce(nullif(trim(coalesce(marca, '') || ' ' || coalesce(modelo, '')), ''), descripcion),
                   'placa', placa, 'costo', costo_total, 'costo_km', costo_km)), '[]') from (select * from veh where costo_total is not null order by costo_total desc limit 5) z),
        'servicio_vencido', (select count(*) from public.v_servicio_vehiculos s where s.estado = 'vencido' and privado.tiene_empresa(s.empresa_id)),
        'servicio_proximo', (select count(*) from public.v_servicio_vehiculos s where s.estado = 'proximo' and privado.tiene_empresa(s.empresa_id)),
        'sin_documentos', (select count(*) from public.vehiculos_documentos_faltantes() f where cardinality(f.faltan) > 0)),
    'documentos', jsonb_build_object(
        'vencidos', (select count(*) from public.documentos d where d.vigente and d.fecha_vencimiento < current_date and privado.tiene_empresa(d.empresa_id)),
        'por_vencer', (select count(*) from public.documentos d where d.vigente and d.fecha_vencimiento between current_date and current_date + 30 and privado.tiene_empresa(d.empresa_id))),
    'multas', jsonb_build_object(
        'n', (select count(*) from public.multas_siniestros m where m.fecha::date between p_desde and p_hasta and privado.tiene_empresa(m.empresa_id)),
        'monto', (select coalesce(sum(coalesce(monto, 0) + coalesce(deducible, 0)), 0) from public.multas_siniestros m where m.fecha::date between p_desde and p_hasta and privado.tiene_empresa(m.empresa_id)),
        'pendientes', (select count(*) from public.multas_siniestros m where m.estado in ('pendiente', 'en_tramite') and privado.tiene_empresa(m.empresa_id))),
    'reportes_abiertos', (select count(*) from public.reportes rp where rp.estatus in ('abierto', 'en_proceso') and privado.tiene_empresa(rp.empresa_id))
  ) into r;
  return r;
end $$;
revoke execute on function public.reporte_mensual(date, date) from public, anon;
grant execute on function public.reporte_mensual(date, date) to authenticated;

select 'CHK|54|' || (select count(*) from pg_policies where policyname like 'area_candado%') || ' candados';
