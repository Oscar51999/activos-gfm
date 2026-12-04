-- ───────────── 0044 · Cuenta regresiva de servicio para vehículos ─────────────
-- Con los km que ya se registran (checklist, cargas de combustible, viajes y captura manual) se calcula
-- cuántos km recorre cada carro al día y cuántos días le faltan para su próximo servicio.
-- Regla general: cada 10,000 km o cada 180 días (lo que llegue primero). Si el vehículo o su modelo
-- tiene un plan de mantenimiento por km o por días, se usa ese intervalo.
set lock_timeout = '8s';

insert into privado.ajustes (clave, valor) values ('servicio_km', '10000'), ('servicio_dias', '180') on conflict (clave) do nothing;

drop view if exists public.v_servicio_vehiculos;
create view public.v_servicio_vehiculos with (security_invoker = true) as
with veh as (
  select a.id as activo_id, a.codigo, a.descripcion, a.empresa_id, coalesce(e.nombre_corto, e.nombre) as empresa, a.numero_economico, a.serie,
         a.responsable_id, nullif(trim(coalesce(em.nombres, '') || ' ' || coalesce(em.apellidos, '')), '') as responsable,
         a.fecha_alta, a.modelo_id, av.placa, av.kilometraje as km_ficha, av.updated_at as km_ficha_fecha, c.nombre as categoria, ma.nombre as marca, mo.nombre as modelo, a.foto_principal, mo.foto_path as modelo_foto
    from public.activos a
    join public.categorias c on c.id = a.categoria_id
    left join public.categorias cp on cp.id = c.padre_id
    join public.empresas e on e.id = a.empresa_id
    left join public.empleados em on em.id = a.responsable_id
    left join public.activo_vehiculo av on av.activo_id = a.id
    left join public.marcas ma on ma.id = a.marca_id
    left join public.modelos mo on mo.id = a.modelo_id
   where a.estatus not in ('baja', 'siniestrado') and 'Vehículos' in (c.nombre, cp.nombre)
), calc as (
  select v.*,
         coalesce(ul.valor, v.km_ficha) as km_actual, case when ul.valor is not null then ul.fecha else v.km_ficha_fecha end as km_fecha,
         ritmo.km_dia,
         sv.fecha_fin as servicio_fecha, sv.lectura as servicio_km,
         coalesce((select min(p.intervalo) from public.planes_mantenimiento p where p.activo and p.disparo = 'km' and (p.activo_id = v.activo_id or (p.activo_id is null and p.modelo_id = v.modelo_id))),
                  nullif(privado.ajuste('servicio_km'), '')::int, 10000) as cada_km,
         coalesce((select min(p.intervalo) from public.planes_mantenimiento p where p.activo and p.disparo = 'dias' and (p.activo_id = v.activo_id or (p.activo_id is null and p.modelo_id = v.modelo_id))),
                  nullif(privado.ajuste('servicio_dias'), '')::int, 180) as cada_dias,
         (select min(x.fecha) from public.lecturas x where x.activo_id = v.activo_id and x.tipo = 'km') as primera_lectura
    from veh v
    left join lateral (select x.valor, x.fecha from public.lecturas x where x.activo_id = v.activo_id and x.tipo = 'km' order by x.fecha desc limit 1) ul on true
    left join lateral (select ot.fecha_fin, ot.lectura from public.ordenes_trabajo ot
                        where ot.activo_id = v.activo_id and ot.tipo = 'preventivo' and ot.estatus = 'terminada' order by ot.fecha_fin desc nulls last limit 1) sv on true
    -- ritmo de uso: km recorridos entre la primera y la última lectura de los últimos 120 días (o de toda la historia si no hay)
    left join lateral (
      select case when extract(epoch from (max(x.fecha) - min(x.fecha))) / 86400 >= 2 and max(x.valor) > min(x.valor)
                  then round((max(x.valor) - min(x.valor)) / (extract(epoch from (max(x.fecha) - min(x.fecha))) / 86400)::numeric, 1) end as km_dia
        from public.lecturas x
       where x.activo_id = v.activo_id and x.tipo = 'km'
         and x.fecha >= coalesce((select max(y.fecha) from public.lecturas y where y.activo_id = v.activo_id and y.tipo = 'km'), now()) - case
               when (select count(*) from public.lecturas y where y.activo_id = v.activo_id and y.tipo = 'km' and y.fecha >= now() - interval '120 days') >= 2
               then interval '120 days' else interval '100 years' end
    ) ritmo on true
), prox as (
  select c.*,
         case when c.km_actual is null then null
              when c.servicio_km is not null then c.servicio_km + c.cada_km
              else (floor(c.km_actual / c.cada_km) + 1) * c.cada_km end as proximo_km,
         (coalesce(c.servicio_fecha::date, c.primera_lectura::date, c.fecha_alta, current_date) + c.cada_dias) as proxima_fecha_tiempo
    from calc c
), fin as (
  select p.*,
         (p.proximo_km - p.km_actual) as km_restantes,
         case when p.km_dia > 0 and p.proximo_km is not null then ceil((p.proximo_km - p.km_actual) / p.km_dia)::int end as dias_por_km,
         (p.proxima_fecha_tiempo - current_date) as dias_por_tiempo
    from prox p
)
select f.*,
       case when f.dias_por_km is not null then least(f.dias_por_km, f.dias_por_tiempo) else f.dias_por_tiempo end as dias_restantes,
       case when f.dias_por_km is not null and f.dias_por_km <= f.dias_por_tiempo then 'km' else 'tiempo' end as motivo,
       current_date + (case when f.dias_por_km is not null then least(f.dias_por_km, f.dias_por_tiempo) else f.dias_por_tiempo end) as fecha_estimada,
       case when f.km_actual is null then 'sin_km'
            when f.km_restantes <= 0 or (case when f.dias_por_km is not null then least(f.dias_por_km, f.dias_por_tiempo) else f.dias_por_tiempo end) < 0 then 'vencido'
            when f.km_restantes <= 1000 or (case when f.dias_por_km is not null then least(f.dias_por_km, f.dias_por_tiempo) else f.dias_por_tiempo end) <= 15 then 'proximo'
            else 'ok' end as estado
  from fin f;
grant select on public.v_servicio_vehiculos to authenticated;
revoke all on public.v_servicio_vehiculos from anon;

-- Registrar que el vehículo ya recibió su servicio (reinicia la cuenta). Queda como orden de trabajo preventiva terminada.
create or replace function public.registrar_servicio_vehiculo(p_activo uuid, p_km numeric, p_fecha date default current_date, p_nota text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_emp uuid; v_id uuid;
begin
  if not privado.puede_editar() then raise exception 'No tienes permiso para registrar servicios'; end if;
  select empresa_id into v_emp from public.activos where id = p_activo;
  if v_emp is null or not privado.tiene_empresa(v_emp) then raise exception 'Vehículo no encontrado'; end if;
  if p_km is null or p_km < 0 then raise exception 'Escribe el kilometraje del servicio'; end if;
  insert into public.ordenes_trabajo (activo_id, empresa_id, tipo, titulo, descripcion, estatus, fecha_programada, fecha_inicio, fecha_fin, lectura)
  values (p_activo, v_emp, 'preventivo', 'Servicio de mantenimiento', nullif(trim(p_nota), ''), 'terminada', p_fecha, p_fecha::timestamptz, p_fecha::timestamptz + interval '12 hours', p_km)
  returning id into v_id;
  insert into public.lecturas (activo_id, empresa_id, tipo, valor, fecha, origen, nota)
  values (p_activo, v_emp, 'km', p_km, p_fecha::timestamptz + interval '12 hours', 'orden', 'Kilometraje del servicio');
  return v_id;
end $$;
revoke execute on function public.registrar_servicio_vehiculo(uuid, numeric, date, text) from public, anon;
grant execute on function public.registrar_servicio_vehiculo(uuid, numeric, date, text) to authenticated;

-- Cambiar la regla general (solo administradores)
create or replace function public.servicio_regla(p_km int default null, p_dias int default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_km is not null or p_dias is not null then
    if not privado.es_admin() then raise exception 'Solo un administrador cambia la regla'; end if;
    if p_km is not null and p_km between 500 and 100000 then perform privado.poner_ajuste('servicio_km', p_km::text); end if;
    if p_dias is not null and p_dias between 15 and 730 then perform privado.poner_ajuste('servicio_dias', p_dias::text); end if;
  end if;
  return jsonb_build_object('km', coalesce(nullif(privado.ajuste('servicio_km'), '')::int, 10000), 'dias', coalesce(nullif(privado.ajuste('servicio_dias'), '')::int, 180));
end $$;
revoke execute on function public.servicio_regla(int, int) from public, anon;
grant execute on function public.servicio_regla(int, int) to authenticated;
