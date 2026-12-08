-- 0053 · Multas y siniestros por vehículo, entrega/recepción del vehículo con fotos, aviso al responsable
--        de sus documentos por vencer y reporte mensual automático para Dirección.

-- ═════════════ A. Multas, infracciones y siniestros ═════════════
create sequence if not exists public.multas_seq;
create table if not exists public.multas_siniestros (
  id uuid primary key default gen_random_uuid(),
  folio text not null unique default ('MS-' || lpad(nextval('public.multas_seq')::text, 5, '0')),
  empresa_id uuid not null references public.empresas(id) on delete restrict,
  activo_id uuid not null references public.activos(id) on delete cascade,
  tipo text not null check (tipo in ('multa', 'infraccion', 'siniestro', 'robo', 'otro')),
  fecha timestamptz not null default now(),
  lugar text,
  descripcion text not null,
  folio_externo text,                    -- boleta, número de siniestro, denuncia
  autoridad text,                        -- tránsito, aseguradora, ministerio público
  monto numeric(12,2) check (monto is null or monto >= 0),        -- multa o costo de reparación
  deducible numeric(12,2) check (deducible is null or deducible >= 0),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_tramite', 'pagada', 'cerrada')),
  responsable_id uuid references public.empleados(id) on delete set null,   -- quién traía el vehículo
  cobrar_responsable boolean not null default false,
  fotos jsonb not null default '[]'::jsonb,
  archivo_path text, archivo_nombre text,
  notas text,
  creado_por uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists multas_activo_idx on public.multas_siniestros (activo_id, fecha desc);
alter table public.multas_siniestros enable row level security;
drop policy if exists multas_select on public.multas_siniestros;
create policy multas_select on public.multas_siniestros for select to authenticated using (privado.tiene_empresa(empresa_id));
drop policy if exists multas_write on public.multas_siniestros;
create policy multas_write on public.multas_siniestros for all to authenticated
  using (privado.puede_resguardar() and privado.tiene_empresa(empresa_id)) with check (privado.puede_resguardar() and privado.tiene_empresa(empresa_id));

-- Quién traía el vehículo en esa fecha, según los resguardos (si no hay, el responsable actual).
create or replace function privado.responsable_en(p_activo uuid, p_fecha timestamptz) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when m.tipo = 'devolucion' then null else m.a_empleado_id end
       from public.movimiento_activos ma join public.movimientos m on m.id = ma.movimiento_id
      where ma.activo_id = p_activo and not m.cancelado and m.fecha <= p_fecha
      order by m.fecha desc limit 1),
    case when not exists (select 1 from public.movimiento_activos ma join public.movimientos m on m.id = ma.movimiento_id
                           where ma.activo_id = p_activo and not m.cancelado and m.fecha <= p_fecha)
         then (select responsable_id from public.activos where id = p_activo) end)
$$;
create or replace function public.responsable_en(p_activo uuid, p_fecha timestamptz) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.activos a where a.id = p_activo and privado.tiene_empresa(a.empresa_id)) then privado.responsable_en(p_activo, p_fecha) end
$$;
revoke execute on function public.responsable_en(uuid, timestamptz) from public, anon;
grant execute on function public.responsable_en(uuid, timestamptz) to authenticated;

create or replace function privado.tg_multa() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.responsable_id is null then new.responsable_id := privado.responsable_en(new.activo_id, new.fecha); end if;
  new.empresa_id := (select empresa_id from public.activos where id = new.activo_id);
  if length(new.fotos::text) > 6000000 then raise exception 'Fotos muy pesadas'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists multas_trg on public.multas_siniestros;
create trigger multas_trg before insert or update on public.multas_siniestros for each row execute function privado.tg_multa();

create or replace view public.v_multas_siniestros with (security_invoker = true) as
select m.*, a.codigo, a.descripcion as activo_descripcion, a.numero_economico, v.placa, ma.nombre as marca, mo.nombre as modelo,
       coalesce(e.nombre_corto, e.nombre) as empresa,
       nullif(trim(coalesce(em.nombres, '') || ' ' || coalesce(em.apellidos, '')), '') as responsable
  from public.multas_siniestros m
  join public.activos a on a.id = m.activo_id
  join public.empresas e on e.id = m.empresa_id
  left join public.activo_vehiculo v on v.activo_id = a.id
  left join public.marcas ma on ma.id = a.marca_id
  left join public.modelos mo on mo.id = a.modelo_id
  left join public.empleados em on em.id = m.responsable_id;
grant select on public.v_multas_siniestros to authenticated;

-- Costo por vehículo: suma multas y siniestros del periodo (monto + deducible).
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
     where 'Vehículos' in (c.nombre, cp.nombre) and a.estatus <> 'baja' and privado.tiene_empresa(a.empresa_id)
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

-- ═════════════ B. Entrega / recepción del vehículo (km, gasolina y fotos de los 4 lados) ═════════════
alter table public.movimiento_activos add column if not exists entrega jsonb;   -- {km, combustible, notas, fotos:{frente,atras,izquierdo,derecho}}

create or replace function public.entrega_vehiculo(p_mov uuid, p_datos jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare m record; k text; d jsonb; n int := 0; km numeric;
begin
  if not privado.puede_resguardar() then raise exception 'Sin permiso'; end if;
  select id, empresa_id, folio into m from public.movimientos where id = p_mov;
  if m.id is null or not privado.tiene_empresa(m.empresa_id) then raise exception 'Resguardo no encontrado'; end if;
  if jsonb_typeof(p_datos) <> 'object' or length(p_datos::text) > 8000000 then raise exception 'Datos inválidos o fotos muy pesadas'; end if;
  for k in select jsonb_object_keys(p_datos) loop
    d := p_datos -> k;
    update public.movimiento_activos set entrega = d where movimiento_id = p_mov and activo_id::text = k;
    if not found then continue; end if;
    n := n + 1;
    km := nullif(regexp_replace(coalesce(d ->> 'km', ''), '[^0-9.]', '', 'g'), '')::numeric;
    if km is not null and km > 0 then
      insert into public.lecturas (activo_id, empresa_id, tipo, valor, origen, nota)
        select a.id, a.empresa_id, 'km', km, 'manual', 'Entrega/recepción ' || m.folio from public.activos a where a.id::text = k;
      update public.activo_vehiculo set kilometraje = km, updated_at = now() where activo_id::text = k and coalesce(kilometraje, 0) < km;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.entrega_vehiculo(uuid, jsonb) from public, anon;
grant execute on function public.entrega_vehiculo(uuid, jsonb) to authenticated;

-- ═════════════ C. Aviso al responsable: documentos de su vehículo por vencer ═════════════
-- Solo en fechas clave para no saturar: 30, 15, 7, 3, 1 y 0 días antes; y ya vencido, una vez por semana (hasta 2 meses).
create or replace function privado.docs_responsable(p_emp uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by (x->>'dias')::int), '[]'::jsonb) from (
    select jsonb_build_object(
      'texto', case d.tipo when 'poliza_seguro' then 'Póliza de seguro' when 'tarjeta_circulacion' then 'Tarjeta de circulación' when 'revista_vehicular' then 'Revista vehicular'
                 when 'tenencia' then 'Tenencia / refrendo' when 'verificacion' then 'Verificación' when 'garantia' then 'Garantía' when 'calibracion' then 'Calibración'
                 when 'permiso' then 'Permiso' else 'Documento' end
               || ' · ' || a.codigo || ' ' || coalesce(nullif(trim(coalesce(ma.nombre, '') || ' ' || coalesce(mo.nombre, '')), ''), a.descripcion) || coalesce(' · ' || v.placa, ''),
      'detalle', case when d.fecha_vencimiento < current_date then 'Venció hace ' || (current_date - d.fecha_vencimiento) || ' día(s). Llévalo a renovar con TICS.'
                      when d.fecha_vencimiento = current_date then 'Vence HOY.'
                      else 'Vence en ' || (d.fecha_vencimiento - current_date) || ' día(s) (' || to_char(d.fecha_vencimiento, 'DD/MM/YYYY') || ').' end,
      'url', coalesce(privado.ajuste('app_url'), '') || '/activos/' || a.id,
      'urgente', d.fecha_vencimiento <= current_date + 3,
      'dias', d.fecha_vencimiento - current_date) x
      from public.documentos d
      join public.activos a on a.id = d.activo_id and a.responsable_id = p_emp and a.estatus not in ('baja', 'siniestrado')
      left join public.activo_vehiculo v on v.activo_id = a.id
      left join public.marcas ma on ma.id = a.marca_id
      left join public.modelos mo on mo.id = a.modelo_id
     where d.vigente and d.fecha_vencimiento is not null
       and ((d.fecha_vencimiento - current_date) in (30, 15, 7, 3, 1, 0)
            or (d.fecha_vencimiento < current_date and current_date - d.fecha_vencimiento <= 60 and (current_date - d.fecha_vencimiento) % 7 = 0))
  ) t
$$;

-- Lo mismo para la campana y el celular: mis documentos por vencer (15 días) o vencidos.
create or replace function public.mis_documentos_por_vencer() returns table (documento_id uuid, activo_id uuid, codigo text, tipo text, fecha_vencimiento date, dias int)
language sql stable security definer set search_path = '' as $$
  select d.id, a.id, a.codigo, d.tipo, d.fecha_vencimiento, (d.fecha_vencimiento - current_date)::int
    from public.documentos d join public.activos a on a.id = d.activo_id
   where d.vigente and d.fecha_vencimiento is not null and d.fecha_vencimiento <= current_date + 15
     and a.responsable_id = privado.mi_empleado() and a.estatus not in ('baja', 'siniestrado')
   order by d.fecha_vencimiento
$$;
revoke execute on function public.mis_documentos_por_vencer() from public, anon;
grant execute on function public.mis_documentos_por_vencer() to authenticated;

-- ═════════════ D. Reporte mensual para Dirección ═════════════
create or replace function public.reporte_mensual(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if auth.uid() is null then return null; end if;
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

-- Correo del reporte (el día 1, del mes anterior) a los administradores, más los correos en ajustes 'reporte_mensual_correos'.
create or replace function privado.enviar_reporte_mensual(p_forzar boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare url text := privado.ajuste('avisos_url'); sec text := privado.ajuste('avisos_secreto');
  desde date := (date_trunc('month', (now() at time zone 'America/Mazatlan')) - interval '1 month')::date;
  hasta date := (date_trunc('month', (now() at time zone 'America/Mazatlan')) - interval '1 day')::date;
  clave text := to_char(desde, 'YYYY-MM'); r record; j jsonb; txt text; n int := 0; v jsonb; extra text[]; primero uuid;
  mes text := (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from desde)::int] || ' ' || extract(year from desde);
  money text := 'FM999,999,990';
begin
  if url is null or sec is null then return 0; end if;
  if not p_forzar and (extract(day from now() at time zone 'America/Mazatlan') <> 1 or privado.ajuste('reporte_mensual_ultimo') = clave) then return 0; end if;
  extra := string_to_array(replace(coalesce(privado.ajuste('reporte_mensual_correos'), ''), ' ', ''), ',');
  for r in select p.id, coalesce(nullif(trim(p.avisos_correo), ''), p.email) para, p.nombre from public.perfiles p
            where p.activo and p.rol = 'admin' and coalesce(nullif(trim(p.avisos_correo), ''), p.email) is not null loop
    primero := coalesce(primero, r.id);
    perform set_config('request.jwt.claim.sub', r.id::text, true);
    j := public.reporte_mensual(desde, hasta);
    v := j -> 'vehiculos';
    txt := 'Reporte de ' || mes || E'\n\n'
      || 'ACTIVOS: ' || (select coalesce(sum((e->>'total')::int), 0) from jsonb_array_elements(j->'empresas') e) || ' en total · '
      || (select coalesce(sum((e->>'asignados')::int), 0) from jsonb_array_elements(j->'empresas') e) || ' asignados · '
      || (select coalesce(sum((e->>'disponibles')::int), 0) from jsonb_array_elements(j->'empresas') e) || ' en almacén · '
      || (j->>'altas') || ' altas y ' || (j->>'bajas') || ' bajas en el mes.' || E'\n'
      || (select string_agg('  - ' || (e->>'empresa') || ': ' || (e->>'total') || ' activos', E'\n') from jsonb_array_elements(j->'empresas') e) || E'\n\n'
      || 'VEHÍCULOS (' || (v->>'total') || '): costo del mes $' || to_char((v->>'costo')::numeric, money) || ' (combustible $' || to_char((v->>'combustible')::numeric, money)
      || ', servicios $' || to_char((v->>'servicios')::numeric, money) || ', multas/siniestros $' || to_char((v->>'multas')::numeric, money) || ') · '
      || to_char((v->>'km')::numeric, 'FM999,999,990') || ' km recorridos.' || E'\n'
      || 'Servicio vencido: ' || (v->>'servicio_vencido') || ' · próximo: ' || (v->>'servicio_proximo') || ' · sin documentos completos: ' || (v->>'sin_documentos') || E'\n'
      || coalesce((select E'Más caros del mes:\n' || string_agg('  - ' || (t->>'codigo') || ' ' || (t->>'vehiculo') || ': $' || to_char((t->>'costo')::numeric, money), E'\n')
                     from jsonb_array_elements(v->'top') t), '') || E'\n\n'
      || 'DOCUMENTOS: ' || (j->'documentos'->>'vencidos') || ' vencidos · ' || (j->'documentos'->>'por_vencer') || ' vencen en 30 días.' || E'\n'
      || 'RESGUARDOS: ' || (j->'resguardos'->>'asignaciones') || ' entregas, ' || (j->'resguardos'->>'devoluciones') || ' devoluciones, '
      || (j->'resguardos'->>'traspasos') || ' traspasos · ' || (j->'resguardos'->>'sin_firma') || ' con firmas pendientes.' || E'\n'
      || 'MULTAS Y SINIESTROS: ' || (j->'multas'->>'n') || ' en el mes ($' || to_char((j->'multas'->>'monto')::numeric, money) || ') · ' || (j->'multas'->>'pendientes') || ' sin cerrar.' || E'\n'
      || 'REPORTES DE FALLA ABIERTOS: ' || (j->>'reportes_abiertos') || E'\n\nEl reporte completo, para imprimir o guardar en PDF, está en el ERP.';
    perform net.http_post(url := url, body := jsonb_build_object('secreto', sec, 'tipo', 'inmediato', 'app_url', privado.ajuste('app_url'),
        'asunto', 'Reporte mensual de activos · ' || mes, 'texto', txt,
        'url', coalesce(privado.ajuste('app_url'), '') || '/reporte-mensual?mes=' || clave,
        'destinatarios', jsonb_build_array(jsonb_build_object('para', r.para, 'nombre', r.nombre))
          || case when r.id = primero then coalesce((select jsonb_agg(jsonb_build_object('para', x, 'nombre', x)) from unnest(extra) x where x like '%@%'), '[]'::jsonb) else '[]'::jsonb end),
      headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 30000);
    n := n + 1;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  perform privado.poner_ajuste('reporte_mensual_ultimo', clave);
  return n;
exception when others then
  perform set_config('request.jwt.claim.sub', '', true);
  raise warning 'reporte mensual: %', sqlerrm;
  return 0;
end $$;

-- Botón "Enviar por correo ahora" (solo administrador).
create or replace function public.enviar_reporte_mensual_ahora() returns int
language plpgsql security definer set search_path = '' as $$
declare yo uuid := auth.uid(); n int;
begin
  if not coalesce((select rol = 'admin' from public.perfiles where id = yo and activo), false) then raise exception 'Solo un administrador'; end if;
  n := privado.enviar_reporte_mensual(true);
  perform set_config('request.jwt.claim.sub', yo::text, true);
  return n;
end $$;
revoke execute on function public.enviar_reporte_mensual_ahora() from public, anon;
grant execute on function public.enviar_reporte_mensual_ahora() to authenticated;

-- ═════════════ E. El correo diario ahora incluye los documentos del vehículo de cada responsable ═════════════
-- Usuarios ligados a un empleado: se agrega la sección "Documentos de tu vehículo".
-- Empleados SIN usuario pero con correo: reciben solo ese aviso (en fechas clave).
create or replace function privado.enviar_resumen(p_solo uuid default null, p_aunque_vacio boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare url text := privado.ajuste('avisos_url'); sec text := privado.ajuste('avisos_secreto'); lista jsonb := '[]'::jsonb; r record; j jsonb; docs jsonb;
begin
  if url is null or sec is null then
    perform privado.poner_ajuste('avisos_ultimo', now()::text || ' · falta conectar el Apps Script');
    return 0;
  end if;
  for r in select id, empleado_id from public.perfiles
            where activo and avisos_activos and coalesce(nullif(trim(avisos_correo), ''), email) is not null
              and (p_solo is not null and id = p_solo or p_solo is null and (cardinality(avisos) > 0 or empleado_id is not null)) loop
    j := privado.pendientes(r.id);
    if r.empleado_id is not null then
      docs := privado.docs_responsable(r.empleado_id);
      if jsonb_array_length(docs) > 0 then
        j := jsonb_set(j, '{secciones}', jsonb_build_array(jsonb_build_object('modulo', 'personal', 'titulo', 'Documentos de tu vehículo', 'items', docs)) || coalesce(j->'secciones', '[]'::jsonb));
        j := jsonb_set(j, '{total}', to_jsonb(coalesce((j->>'total')::int, 0) + jsonb_array_length(docs)));
      end if;
    end if;
    if (j->>'total')::int > 0 or p_aunque_vacio then lista := lista || jsonb_build_array(j); end if;
  end loop;
  if p_solo is null then
    for r in select e.id, trim(e.email) email, trim(coalesce(e.nombres, '') || ' ' || coalesce(e.apellidos, '')) nombre
               from public.empleados e
              where e.activo and e.email like '%@%'
                and not exists (select 1 from public.perfiles p where p.empleado_id = e.id and p.activo and p.avisos_activos)
                and exists (select 1 from public.activos a where a.responsable_id = e.id and a.estatus <> 'baja') loop
      docs := privado.docs_responsable(r.id);
      if jsonb_array_length(docs) > 0 then
        lista := lista || jsonb_build_array(jsonb_build_object('para', r.email, 'nombre', r.nombre, 'total', jsonb_array_length(docs),
                   'secciones', jsonb_build_array(jsonb_build_object('modulo', 'personal', 'titulo', 'Documentos del vehículo a tu cargo', 'items', docs))));
      end if;
    end loop;
  end if;
  if jsonb_array_length(lista) > 0 then
    perform net.http_post(url := url, body := jsonb_build_object('secreto', sec, 'tipo', 'resumen', 'app_url', privado.ajuste('app_url'), 'destinatarios', lista),
                          headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 60000);
  end if;
  perform privado.poner_ajuste('avisos_ultimo', now()::text || ' · ' || jsonb_array_length(lista) || ' correo(s)');
  if p_solo is null then perform privado.enviar_reporte_mensual(false); end if;
  return jsonb_array_length(lista);
end $$;

-- ═════════════ F. Campana: mis documentos por vencer ═════════════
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
    'docs_vehiculos', case when privado.puede_editar() then (select count(*) from public.vehiculos_documentos_faltantes() f where cardinality(f.faltan) > 0) else 0 end,
    'mis_docs', (select count(*) from public.mis_documentos_por_vencer()),
    'multas_pendientes', case when privado.puede_resguardar() then (select count(*) from public.multas_siniestros m where m.estado = 'pendiente' and privado.tiene_empresa(m.empresa_id)) else 0 end
  )
$$;
revoke execute on function public.mis_notificaciones() from public, anon;
grant execute on function public.mis_notificaciones() to authenticated;

-- ═════════════ G. Celular: además de solicitudes, aviso cuando un documento de TU vehículo entra a 15 días de vencer ═════════════
create or replace function public.push_pendientes(p_clave text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare solo_docs boolean; r record; n jsonb; prev jsonb; partes text[]; url text; out jsonb := '[]'; k text; nuevo int; viejo int; km_av timestamptz;
  etiquetas jsonb := '{"req_pendientes":["requisición(es) pendiente(s)","/requisiciones"],"oc_por_autorizar":["orden(es) de compra por autorizar","/compras?v=oc"],
    "comp_por_revisar":["comprobación(es) por revisar","/compras?v=comp"],"sol_pendientes":["solicitud(es) de recurso pendiente(s)","/compras?v=sol"],
    "rh_por_registrar":["incidencia(s) de RH por registrar","/incidencias"],"mis_docs":["documento(s) de tu vehículo por vencer","/mis-equipos"]}';
begin
  if p_clave is null or p_clave <> privado.clave_push() then raise exception 'No autorizado'; end if;
  -- de 9 de la noche a 7 de la mañana no se molesta; lo que llegue se avisa a las 7
  if extract(hour from now() at time zone 'America/Mazatlan') >= 21 or extract(hour from now() at time zone 'America/Mazatlan') < 7 then return out; end if;
  for r in select distinct s.perfil_id from public.push_suscripciones s join public.perfiles p on p.id = s.perfil_id and p.activo loop
    perform set_config('request.jwt.claim.sub', r.perfil_id::text, true);
    n := public.mis_notificaciones();
    select datos, km_aviso into prev, km_av from privado.push_estado where perfil_id = r.perfil_id;
    prev := coalesce(prev, '{}'); partes := '{}'; url := null; solo_docs := true;
    for k in select jsonb_object_keys(etiquetas) loop
      nuevo := coalesce((n ->> k)::int, 0); viejo := coalesce((prev ->> k)::int, 0);
      if nuevo > viejo then
        partes := partes || (nuevo::text || ' ' || (etiquetas -> k ->> 0));
        if k <> 'mis_docs' then solo_docs := false; end if;
        url := coalesce(url, etiquetas -> k ->> 1);
      end if;
    end loop;
    insert into privado.push_estado (perfil_id, datos, km_aviso, updated_at) values (r.perfil_id, n, km_av, now())
      on conflict (perfil_id) do update set datos = excluded.datos, km_aviso = excluded.km_aviso, updated_at = now();
    if cardinality(partes) > 0 then
      select out || coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
               'titulo', case when solo_docs then 'Tu vehículo · Grupo Firme' else 'Nueva solicitud · Grupo Firme' end,
               'cuerpo', case when solo_docs then 'Tienes ' else 'Te llegó: ' end || array_to_string(partes, ' · '), 'url', 'https://activos.gfmexico.mx/#' || url)), '[]')
        into out from public.push_suscripciones s where s.perfil_id = r.perfil_id;
      update public.push_suscripciones set ultimo_envio = now() where perfil_id = r.perfil_id;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  return out;
end $$;

select 'CHK|53|' || (select count(*) from pg_proc where proname in ('entrega_vehiculo', 'reporte_mensual', 'enviar_reporte_mensual', 'docs_responsable', 'responsable_en', 'mis_documentos_por_vencer'))
  || ' fn, tabla ' || (select count(*) from information_schema.tables where table_name = 'multas_siniestros');
