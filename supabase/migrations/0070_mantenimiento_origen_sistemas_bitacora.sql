-- ───────────── 0070 · Mantenimiento: origen, qué se atiende, revisiones, piezas compradas y bitácora ─────────────
-- Preventivo (origen: calendario, kilometraje, horómetro, garantía de fábrica)
-- Correctivo (origen: avería, cambio de partes, garantía de fábrica)
-- "Qué se atiende" (varios): aceite y filtros, llantas, suspensión, frenos…
-- Revisiones pedidas durante el servicio con su resultado y la posible fecha del siguiente mantenimiento o rotación.
-- Piezas compradas fuera del almacén (descripción, cantidad, costo) que suman al costo de la orden.
-- Bitácora: fecha en que se hizo el trabajo (fecha_realizado) contra cuándo se registró (cerrado_at) y quién lo registró.
set lock_timeout = '8s';

alter table public.ordenes_trabajo add column if not exists origen text;
alter table public.ordenes_trabajo drop constraint if exists ordenes_trabajo_origen_check;
alter table public.ordenes_trabajo add constraint ordenes_trabajo_origen_check check (origen is null or origen in ('calendario', 'kilometraje', 'horometro', 'garantia', 'averia', 'cambio_partes'));
alter table public.ordenes_trabajo add column if not exists sistemas text[] not null default '{}';
alter table public.ordenes_trabajo add column if not exists revisiones jsonb not null default '[]'::jsonb;   -- [{"sistema":"Frenos","resultado":"bien|atencion|cambiar","nota":"","proxima_fecha":"2027-03-01","proxima_km":55000}]
alter table public.ordenes_trabajo add column if not exists piezas jsonb not null default '[]'::jsonb;       -- [{"descripcion":"Balatas","cantidad":4,"costo_unitario":350,"proveedor":"…"}]
alter table public.ordenes_trabajo add column if not exists costo_piezas numeric(12,2) check (costo_piezas is null or costo_piezas >= 0);
alter table public.ordenes_trabajo add column if not exists fecha_realizado date;
alter table public.ordenes_trabajo add column if not exists cerrado_at timestamptz;
alter table public.ordenes_trabajo add column if not exists cerrado_por uuid references auth.users(id) on delete set null;
alter table public.ordenes_trabajo drop constraint if exists ordenes_trabajo_jsonb_check;
alter table public.ordenes_trabajo add constraint ordenes_trabajo_jsonb_check check (jsonb_typeof(revisiones) = 'array' and jsonb_typeof(piezas) = 'array' and jsonb_array_length(piezas) <= 80 and jsonb_array_length(revisiones) <= 30);

-- Costo total = mano de obra + refacciones del almacén + piezas compradas + servicio externo
create or replace function privado.tg_ot_costo_total() returns trigger language plpgsql set search_path = '' as $$
begin
  if jsonb_array_length(coalesce(new.piezas, '[]'::jsonb)) > 0 then
    select nullif(round(sum(coalesce((x->>'cantidad')::numeric, 1) * coalesce((x->>'costo_unitario')::numeric, 0)), 2), 0) into new.costo_piezas
    from jsonb_array_elements(new.piezas) x;
  else
    new.costo_piezas := null;
  end if;
  if new.costo_mano_obra is not null or new.costo_refacciones is not null or new.costo_externo is not null or new.costo_piezas is not null then
    new.costo := coalesce(new.costo_mano_obra, 0) + coalesce(new.costo_refacciones, 0) + coalesce(new.costo_piezas, 0) + coalesce(new.costo_externo, 0);
  end if;
  return new;
end $$;

-- Bitácora: al terminar se guarda cuándo y quién lo registró; si no dicen cuándo se hizo, se toma el día del registro
create or replace function privado.tg_ot_bitacora() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.estatus = 'terminada' and (tg_op = 'INSERT' or old.estatus is distinct from 'terminada') then
    new.cerrado_at := coalesce(new.cerrado_at, now());
    new.cerrado_por := coalesce(new.cerrado_por, auth.uid());
    new.fecha_realizado := coalesce(new.fecha_realizado, (coalesce(new.fecha_fin, now()) at time zone 'America/Mazatlan')::date);
  end if;
  if new.fecha_realizado is not null and new.fecha_realizado > (now() at time zone 'America/Mazatlan')::date + 1 then
    raise exception 'La fecha en que se realizó no puede ser futura';
  end if;
  return new;
end $$;
drop trigger if exists ot_bitacora on public.ordenes_trabajo;
create trigger ot_bitacora before insert or update on public.ordenes_trabajo for each row execute function privado.tg_ot_bitacora();

-- Datos que ya existían
update public.ordenes_trabajo o set origen = case p.disparo when 'dias' then 'calendario' when 'km' then 'kilometraje' else 'horometro' end
from public.planes_mantenimiento p where o.plan_id = p.id and o.origen is null;
update public.ordenes_trabajo set origen = 'averia' where origen is null and tipo = 'correctivo' and reporte_id is not null;
update public.ordenes_trabajo set cerrado_at = fecha_fin, fecha_realizado = (fecha_fin at time zone 'America/Mazatlan')::date
where estatus = 'terminada' and cerrado_at is null and fecha_fin is not null;

-- El siguiente preventivo se calcula desde el día en que se hizo el servicio (no desde el día en que se capturó)
create or replace view public.v_mantenimiento with (security_invoker = true) as
select p.id as plan_id, p.nombre as plan, p.disparo, p.intervalo, p.avisar_antes, p.tareas,
       a.id as activo_id, a.codigo, a.descripcion, a.empresa_id, coalesce(e.nombre_corto, e.nombre) as empresa, a.estatus,
       ma.nombre as marca, mo.nombre as modelo, mo.foto_path as modelo_foto, a.foto_principal, c.nombre as categoria, a.numero_economico,
       u.fecha_ultimo, u.lectura_ultimo, l.valor as lectura_actual, l.fecha as lectura_fecha,
       case when p.disparo = 'dias' then (coalesce(u.fecha_ultimo::date, a.fecha_alta) + p.intervalo) end as proxima_fecha,
       case when p.disparo <> 'dias' then coalesce(u.lectura_ultimo, 0) + p.intervalo end as proxima_lectura,
       case when p.disparo = 'dias' then (coalesce(u.fecha_ultimo::date, a.fecha_alta) + p.intervalo) - current_date
            else (coalesce(u.lectura_ultimo, 0) + p.intervalo) - coalesce(l.valor, 0) end as restante,
       case when (case when p.disparo = 'dias' then (coalesce(u.fecha_ultimo::date, a.fecha_alta) + p.intervalo) - current_date
                       else (coalesce(u.lectura_ultimo, 0) + p.intervalo) - coalesce(l.valor, 0) end) < 0 then 'vencido'
            when (case when p.disparo = 'dias' then (coalesce(u.fecha_ultimo::date, a.fecha_alta) + p.intervalo) - current_date
                       else (coalesce(u.lectura_ultimo, 0) + p.intervalo) - coalesce(l.valor, 0) end) <= p.avisar_antes then 'proximo'
            else 'ok' end as estado,
       o.id as ot_abierta, o.folio as ot_folio
from public.planes_mantenimiento p
join public.activos a on (a.id = p.activo_id or (p.activo_id is null and a.modelo_id = p.modelo_id)) and a.estatus <> 'baja'
join public.empresas e on e.id = a.empresa_id
join public.categorias c on c.id = a.categoria_id
left join public.marcas ma on ma.id = a.marca_id
left join public.modelos mo on mo.id = a.modelo_id
left join lateral (select coalesce(ot.fecha_realizado::timestamptz, ot.fecha_fin) as fecha_ultimo, ot.lectura as lectura_ultimo from public.ordenes_trabajo ot
                   where ot.activo_id = a.id and ot.plan_id = p.id and ot.estatus = 'terminada' order by coalesce(ot.fecha_realizado::timestamptz, ot.fecha_fin) desc nulls last limit 1) u on true
left join lateral (select x.valor, x.fecha from public.lecturas x
                   where x.activo_id = a.id and x.tipo = (case when p.disparo = 'horas' then 'horas' else 'km' end) order by x.fecha desc limit 1) l on true
left join lateral (select ot.id, ot.folio from public.ordenes_trabajo ot
                   where ot.activo_id = a.id and ot.plan_id = p.id and ot.estatus in ('abierta', 'en_proceso', 'espera_refaccion') limit 1) o on true
where p.activo;
grant select on public.v_mantenimiento to authenticated;
revoke all on public.v_mantenimiento from anon;

select 'CHK|ok · ' || (select count(*) from information_schema.columns where table_name = 'ordenes_trabajo' and column_name in ('origen','sistemas','revisiones','piezas','costo_piezas','fecha_realizado','cerrado_at','cerrado_por'))
  || ' cols · con origen ' || (select count(*) from public.ordenes_trabajo where origen is not null) || ' · bitácora ' || (select count(*) from public.ordenes_trabajo where cerrado_at is not null)
  || ' · prog ' || (select count(*) from public.v_mantenimiento) as resultado;
