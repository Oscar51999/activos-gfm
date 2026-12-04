-- ───────────── 0046 · Resguardos del ERP anterior firmados, km con foto, avisos al celular, bajas con equipo y costo por vehículo ─────────────
set lock_timeout = '8s';

-- A. Los resguardos de la carga inicial ya estaban firmados en el ERP anterior
update public.movimientos set firma_recibe = 'erp-anterior', firma_entrega = coalesce(firma_entrega, 'erp-anterior')
 where notas like 'Carga inicial%' and firma_recibe is null and not cancelado;

-- B. Kilometraje del vehículo que tengo a mi cargo (lo puede capturar el responsable aunque sea "solo consulta")
create or replace function public.mis_vehiculos_km() returns table (activo_id uuid, codigo text, descripcion text, marca text, modelo text, placa text, km_actual numeric, km_fecha timestamptz, dias_sin_km int)
language sql stable security definer set search_path = '' as $$
  select a.id, a.codigo, a.descripcion, ma.nombre, mo.nombre, av.placa, l.valor, l.fecha,
         case when l.fecha is null then null else (current_date - l.fecha::date) end
    from public.activos a
    join public.categorias c on c.id = a.categoria_id
    left join public.categorias cp on cp.id = c.padre_id
    left join public.marcas ma on ma.id = a.marca_id
    left join public.modelos mo on mo.id = a.modelo_id
    left join public.activo_vehiculo av on av.activo_id = a.id
    left join lateral (select x.valor, x.fecha from public.lecturas x where x.activo_id = a.id and x.tipo = 'km' order by x.fecha desc limit 1) l on true
   where a.responsable_id = (select p.empleado_id from public.perfiles p where p.id = auth.uid() and p.activo)
     and a.estatus not in ('baja', 'siniestrado') and 'Vehículos' in (c.nombre, cp.nombre)
   order by a.codigo
$$;
revoke execute on function public.mis_vehiculos_km() from public, anon;
grant execute on function public.mis_vehiculos_km() to authenticated;

create or replace function public.registrar_km_vehiculo(p_activo uuid, p_km numeric, p_nota text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_emp uuid; v_resp uuid; v_ult numeric; v_yo uuid;
begin
  select empresa_id, responsable_id into v_emp, v_resp from public.activos where id = p_activo;
  if v_emp is null then raise exception 'Vehículo no encontrado'; end if;
  select empleado_id into v_yo from public.perfiles where id = auth.uid() and activo;
  if not ((v_yo is not null and v_yo = v_resp)
          or (privado.tiene_empresa(v_emp) and exists (select 1 from public.perfiles where id = auth.uid() and activo and rol::text <> 'consulta'))) then
    raise exception 'Solo el responsable del vehículo o alguien con permiso de captura puede registrar el kilometraje';
  end if;
  if p_km is null or p_km < 0 or p_km > 3000000 then raise exception 'Kilometraje no válido'; end if;
  select valor into v_ult from public.lecturas where activo_id = p_activo and tipo = 'km' order by fecha desc limit 1;
  if v_ult is not null and p_km < v_ult then raise exception 'El kilometraje no puede ser menor que el último registrado (% km)', round(v_ult); end if;
  insert into public.lecturas (activo_id, empresa_id, tipo, valor, origen, nota) values (p_activo, v_emp, 'km', p_km, 'manual', coalesce(nullif(trim(p_nota), ''), 'Registrado por el responsable'));
  insert into public.activo_vehiculo (activo_id, kilometraje) values (p_activo, p_km)
    on conflict (activo_id) do update set kilometraje = excluded.kilometraje, updated_at = now();
end $$;
revoke execute on function public.registrar_km_vehiculo(uuid, numeric, text) from public, anon;
grant execute on function public.registrar_km_vehiculo(uuid, numeric, text) to authenticated;

-- C. Costos: importe de la carga de combustible y costo del servicio (ambos opcionales)
alter table public.cargas_combustible add column if not exists importe numeric(12,2) check (importe is null or importe >= 0);
alter table public.ordenes_trabajo add column if not exists costo numeric(12,2) check (costo is null or costo >= 0);
insert into privado.ajustes (clave, valor) values ('precio_gasolina', '24.50'), ('precio_diesel', '26.00') on conflict (clave) do nothing;

drop function if exists public.registrar_servicio_vehiculo(uuid, numeric, date, text);
create or replace function public.registrar_servicio_vehiculo(p_activo uuid, p_km numeric, p_fecha date default current_date, p_nota text default null, p_costo numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_emp uuid; v_id uuid;
begin
  if not privado.puede_editar() then raise exception 'No tienes permiso para registrar servicios'; end if;
  select empresa_id into v_emp from public.activos where id = p_activo;
  if v_emp is null or not privado.tiene_empresa(v_emp) then raise exception 'Vehículo no encontrado'; end if;
  if p_km is null or p_km < 0 then raise exception 'Escribe el kilometraje del servicio'; end if;
  insert into public.ordenes_trabajo (activo_id, empresa_id, tipo, titulo, descripcion, estatus, fecha_programada, fecha_inicio, fecha_fin, lectura, costo)
  values (p_activo, v_emp, 'preventivo', 'Servicio de mantenimiento', nullif(trim(p_nota), ''), 'terminada', p_fecha, p_fecha::timestamptz, p_fecha::timestamptz + interval '12 hours', p_km, p_costo)
  returning id into v_id;
  insert into public.lecturas (activo_id, empresa_id, tipo, valor, fecha, origen, nota)
  values (p_activo, v_emp, 'km', p_km, p_fecha::timestamptz + interval '12 hours', 'orden', 'Kilometraje del servicio');
  return v_id;
end $$;
revoke execute on function public.registrar_servicio_vehiculo(uuid, numeric, date, text, numeric) from public, anon;
grant execute on function public.registrar_servicio_vehiculo(uuid, numeric, date, text, numeric) to authenticated;

create or replace function public.precios_combustible(p_gasolina numeric default null, p_diesel numeric default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_gasolina is not null or p_diesel is not null then
    if not privado.es_admin() then raise exception 'Solo un administrador cambia los precios'; end if;
    if p_gasolina between 5 and 100 then perform privado.poner_ajuste('precio_gasolina', p_gasolina::text); end if;
    if p_diesel between 5 and 100 then perform privado.poner_ajuste('precio_diesel', p_diesel::text); end if;
  end if;
  return jsonb_build_object('gasolina', coalesce(nullif(privado.ajuste('precio_gasolina'), '')::numeric, 24.5), 'diesel', coalesce(nullif(privado.ajuste('precio_diesel'), '')::numeric, 26));
end $$;
revoke execute on function public.precios_combustible(numeric, numeric) from public, anon;
grant execute on function public.precios_combustible(numeric, numeric) to authenticated;

-- Costo por vehículo en un periodo (respeta las empresas del usuario)
create or replace function public.costo_vehiculos(p_desde date, p_hasta date) returns table (
  activo_id uuid, codigo text, descripcion text, marca text, modelo text, placa text, empresa text, responsable text,
  km_recorridos numeric, litros numeric, gasto_combustible numeric, combustible_estimado boolean, gasto_servicios numeric, servicios int,
  costo_total numeric, costo_km numeric, km_litro numeric)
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
      -- km: última lectura del periodo menos la última antes del periodo (o la primera del periodo)
      (select max(l.valor) from public.lecturas l where l.activo_id = v.id and l.tipo = 'km' and l.fecha::date between p_desde and p_hasta)
        - coalesce((select l.valor from public.lecturas l where l.activo_id = v.id and l.tipo = 'km' and l.fecha::date < p_desde order by l.fecha desc limit 1),
                   (select min(l.valor) from public.lecturas l where l.activo_id = v.id and l.tipo = 'km' and l.fecha::date between p_desde and p_hasta)) as km,
      (select sum(cc.litros) from public.cargas_combustible cc where cc.activo_id = v.id and cc.fecha::date between p_desde and p_hasta) as lts,
      (select sum(coalesce(cc.importe, cc.litros * case when coalesce(cc.combustible, v.comb_ficha) ~* 'di[eé]sel' then (select d from precio) else (select g from precio) end))
         from public.cargas_combustible cc where cc.activo_id = v.id and cc.fecha::date between p_desde and p_hasta) as gas,
      exists (select 1 from public.cargas_combustible cc where cc.activo_id = v.id and cc.fecha::date between p_desde and p_hasta and cc.importe is null) as estimado,
      (select sum(o.costo) from public.ordenes_trabajo o where o.activo_id = v.id and o.estatus = 'terminada' and coalesce(o.fecha_fin, o.created_at)::date between p_desde and p_hasta) as serv,
      (select count(*)::int from public.ordenes_trabajo o where o.activo_id = v.id and o.estatus = 'terminada' and coalesce(o.fecha_fin, o.created_at)::date between p_desde and p_hasta) as nserv
    from veh v
  )
  select x.id, x.codigo, x.descripcion, x.marca, x.modelo, x.placa, x.empresa, x.responsable,
         nullif(greatest(coalesce(x.km, 0), 0), 0), x.lts, round(x.gas, 2), x.estimado, x.serv, x.nserv,
         nullif(round(coalesce(x.gas, 0) + coalesce(x.serv, 0), 2), 0),
         case when coalesce(x.km, 0) > 0 then round((coalesce(x.gas, 0) + coalesce(x.serv, 0)) / x.km, 2) end,
         case when coalesce(x.km, 0) > 0 and coalesce(x.lts, 0) > 0 then round(x.km / x.lts, 2) end
    from x
   order by (coalesce(x.gas, 0) + coalesce(x.serv, 0)) desc, x.codigo
$$;
revoke execute on function public.costo_vehiculos(date, date) from public, anon;
grant execute on function public.costo_vehiculos(date, date) to authenticated;

-- D. Campana: km pendiente de mis vehículos y ex-empleados que se quedaron con equipo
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
                          where not e.activo and a.estatus not in ('baja') and privado.tiene_empresa(a.empresa_id)) else 0 end
  )
$$;
revoke execute on function public.mis_notificaciones() from public, anon;
grant execute on function public.mis_notificaciones() to authenticated;

create or replace function public.bajas_con_equipo() returns table (empleado_id uuid, nombre text, empresa text, fecha_baja date, motivo text, activos int, detalle text)
language sql stable security definer set search_path = '' as $$
  select e.id, trim(e.nombres || ' ' || coalesce(e.apellidos, '')), coalesce(em.nombre_corto, em.nombre), e.fecha_baja, e.motivo_baja, count(a.id)::int,
         string_agg(a.codigo || ' ' || a.descripcion, ' · ' order by a.codigo)
    from public.empleados e join public.activos a on a.responsable_id = e.id and a.estatus <> 'baja'
    join public.empresas em on em.id = e.empresa_id
   where not e.activo and privado.puede_resguardar() and privado.tiene_empresa(a.empresa_id)
   group by e.id, em.nombre_corto, em.nombre
   order by e.fecha_baja desc nulls last
$$;
revoke execute on function public.bajas_con_equipo() from public, anon;
grant execute on function public.bajas_con_equipo() to authenticated;

-- E. Avisos al celular (Web Push). El celular se suscribe al entrar a la app; un proceso cada 10 min manda lo nuevo.
create table if not exists public.push_suscripciones (
  id uuid primary key default gen_random_uuid(),
  perfil_id uuid not null references public.perfiles(id) on delete cascade default auth.uid(),
  endpoint text not null unique,
  p256dh text not null, auth text not null,
  dispositivo text,
  created_at timestamptz not null default now(), ultimo_envio timestamptz
);
alter table public.push_suscripciones enable row level security;
drop policy if exists push_propias on public.push_suscripciones;
create policy push_propias on public.push_suscripciones for select to authenticated using (perfil_id = auth.uid());
drop policy if exists push_borrar_propias on public.push_suscripciones;
create policy push_borrar_propias on public.push_suscripciones for delete to authenticated using (perfil_id = auth.uid());

create table if not exists privado.push_estado (perfil_id uuid primary key, datos jsonb not null default '{}', km_aviso timestamptz, updated_at timestamptz not null default now());

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'avisos_push') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'avisos_push', 'Clave interna del proceso de avisos al celular');
  end if;
end $$;
create or replace function privado.clave_push() returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'avisos_push' limit 1
$$;

create or replace function public.push_guardar(p_endpoint text, p_p256dh text, p_auth text, p_dispositivo text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'Suscripción no válida'; end if;
  insert into public.push_suscripciones (perfil_id, endpoint, p256dh, auth, dispositivo) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_dispositivo, 200))
  on conflict (endpoint) do update set perfil_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, dispositivo = excluded.dispositivo;
end $$;
create or replace function public.push_quitar(p_endpoint text) returns void language sql security definer set search_path = '' as $$
  delete from public.push_suscripciones where endpoint = p_endpoint and perfil_id = auth.uid()
$$;
create or replace function public.push_clave_publica() returns text language sql stable security definer set search_path = '' as $$
  select privado.ajuste('vapid_publica')
$$;
revoke execute on function public.push_guardar(text, text, text, text) from public, anon;
revoke execute on function public.push_quitar(text) from public, anon;
revoke execute on function public.push_clave_publica() from public, anon;
grant execute on function public.push_guardar(text, text, text, text) to authenticated;
grant execute on function public.push_quitar(text) to authenticated;
grant execute on function public.push_clave_publica() to authenticated;

-- Llaves VAPID: las genera la función de avisos la primera vez; la privada queda en Vault (nadie la ve).
create or replace function public.push_vapid(p_clave text, p_publica text default null, p_privada text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_clave is null or p_clave <> privado.clave_push() then raise exception 'No autorizado'; end if;
  if privado.ajuste('vapid_publica') is null and p_publica is not null and p_privada is not null then
    perform privado.poner_ajuste('vapid_publica', p_publica);
    perform vault.create_secret(p_privada, 'vapid_privada', 'Llave privada de avisos al celular');
  end if;
  return jsonb_build_object('publica', privado.ajuste('vapid_publica'),
    'privada', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_privada' limit 1));
end $$;

-- Lo que hay que avisar: solo lo NUEVO desde el último aviso (y el km una vez por semana)
create or replace function public.push_pendientes(p_clave text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n jsonb; prev jsonb; partes text[]; url text; out jsonb := '[]'; k text; nuevo int; viejo int; km_av timestamptz;
  etiquetas jsonb := '{"req_pendientes":["requisición(es) pendiente(s)","/requisiciones"],"oc_por_autorizar":["orden(es) de compra por autorizar","/compras?v=oc"],
    "comp_por_revisar":["comprobación(es) por revisar","/compras?v=comp"],"sol_pendientes":["solicitud(es) de recurso pendiente(s)","/compras?v=sol"],
    "propuestas":["compra(s) con equipo para dar de alta","/compras?v=alta"],"rh_por_registrar":["incidencia(s) de RH por registrar","/incidencias"],
    "bajas_con_equipo":["ex-empleado(s) con equipo por recibir","/bajas-con-equipo"]}';
begin
  if p_clave is null or p_clave <> privado.clave_push() then raise exception 'No autorizado'; end if;
  for r in select distinct s.perfil_id from public.push_suscripciones s join public.perfiles p on p.id = s.perfil_id and p.activo loop
    perform set_config('request.jwt.claim.sub', r.perfil_id::text, true);
    n := public.mis_notificaciones();
    select datos, km_aviso into prev, km_av from privado.push_estado where perfil_id = r.perfil_id;
    prev := coalesce(prev, '{}'); partes := '{}'; url := null;
    for k in select jsonb_object_keys(etiquetas) loop
      nuevo := coalesce((n ->> k)::int, 0); viejo := coalesce((prev ->> k)::int, 0);
      if nuevo > viejo then
        partes := partes || (nuevo::text || ' ' || (etiquetas -> k ->> 0));
        url := coalesce(url, etiquetas -> k ->> 1);
      end if;
    end loop;
    if coalesce((n ->> 'km_pendiente')::int, 0) > 0 and (km_av is null or km_av < now() - interval '7 days') then
      partes := partes || 'Toma la foto del tablero de tu vehículo para registrar el kilometraje';
      url := coalesce(url, '/mis-equipos?km=1'); km_av := now();
    end if;
    insert into privado.push_estado (perfil_id, datos, km_aviso, updated_at) values (r.perfil_id, n, km_av, now())
      on conflict (perfil_id) do update set datos = excluded.datos, km_aviso = excluded.km_aviso, updated_at = now();
    if cardinality(partes) > 0 then
      select out || coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
               'titulo', 'Control de Activos · Grupo Firme', 'cuerpo', array_to_string(partes, ' · '), 'url', 'https://activos.gfmexico.mx/#' || url)), '[]')
        into out from public.push_suscripciones s where s.perfil_id = r.perfil_id;
      update public.push_suscripciones set ultimo_envio = now() where perfil_id = r.perfil_id;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  return out;
end $$;
create or replace function public.push_quitar_endpoint(p_clave text, p_endpoint text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_clave is null or p_clave <> privado.clave_push() then raise exception 'No autorizado'; end if;
  delete from public.push_suscripciones where endpoint = p_endpoint;
end $$;
revoke execute on function public.push_vapid(text, text, text) from public, anon, authenticated;
revoke execute on function public.push_pendientes(text) from public, anon, authenticated;
revoke execute on function public.push_quitar_endpoint(text, text) from public, anon, authenticated;
grant execute on function public.push_vapid(text, text, text) to service_role;
grant execute on function public.push_pendientes(text) to service_role;
grant execute on function public.push_quitar_endpoint(text, text) to service_role;

-- Cada 10 minutos se llama a la función que manda los avisos (la clave sale de Vault, no se escribe en ningún lado)
do $$ begin
  perform cron.unschedule('avisos-push');
exception when others then null;
end $$;
select cron.schedule('avisos-push', '*/10 * * * *', $c$
  select net.http_post(url := 'https://vbdpackixppvnujcwrog.supabase.co/functions/v1/avisos-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-clave', privado.clave_push()), body := '{}'::jsonb, timeout_milliseconds := 30000)
$c$);
