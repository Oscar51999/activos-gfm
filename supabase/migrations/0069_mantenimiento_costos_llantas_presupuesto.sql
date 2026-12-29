-- ───────────── 0069 · Mantenimiento completo: costo real por orden, criticidad, llantas, ritmo de km y presupuesto ─────────────
set lock_timeout = '8s';

-- A. Costo unitario de las refacciones del almacén (catálogo y en cada salida)
alter table public.consumibles add column if not exists costo_unitario numeric(12,2) check (costo_unitario is null or costo_unitario >= 0);
alter table public.movimientos_consumible add column if not exists costo_unitario numeric(12,2) check (costo_unitario is null or costo_unitario >= 0);

-- Si la salida no trae costo, toma el del catálogo
create or replace function privado.tg_mov_costo() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.costo_unitario is null then select c.costo_unitario into new.costo_unitario from public.consumibles c where c.id = new.consumible_id; end if;
  return new;
end $$;
drop trigger if exists mov_costo on public.movimientos_consumible;
create trigger mov_costo before insert on public.movimientos_consumible for each row execute function privado.tg_mov_costo();

-- B. Orden de trabajo con costo desglosado, técnico, horas-hombre, fecha compromiso y calificación
alter table public.ordenes_trabajo add column if not exists tecnico_id uuid references public.empleados(id) on delete set null;
alter table public.ordenes_trabajo add column if not exists hh_estimadas numeric(8,2) check (hh_estimadas is null or hh_estimadas >= 0);
alter table public.ordenes_trabajo add column if not exists hh_reales numeric(8,2) check (hh_reales is null or hh_reales >= 0);
alter table public.ordenes_trabajo add column if not exists costo_mano_obra numeric(12,2) check (costo_mano_obra is null or costo_mano_obra >= 0);
alter table public.ordenes_trabajo add column if not exists costo_refacciones numeric(12,2) check (costo_refacciones is null or costo_refacciones >= 0);
alter table public.ordenes_trabajo add column if not exists costo_externo numeric(12,2) check (costo_externo is null or costo_externo >= 0);
alter table public.ordenes_trabajo add column if not exists fecha_compromiso date;
alter table public.ordenes_trabajo add column if not exists calificacion int check (calificacion is null or calificacion between 1 and 5);
alter table public.empleados add column if not exists costo_hora numeric(10,2) check (costo_hora is null or costo_hora >= 0);

-- El costo total es la suma de sus partes cuando se capturan (si no, queda el que se escribió a mano)
create or replace function privado.tg_ot_costo_total() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.costo_mano_obra is not null or new.costo_refacciones is not null or new.costo_externo is not null then
    new.costo := coalesce(new.costo_mano_obra, 0) + coalesce(new.costo_refacciones, 0) + coalesce(new.costo_externo, 0);
  end if;
  return new;
end $$;
drop trigger if exists ot_costo_total on public.ordenes_trabajo;
create trigger ot_costo_total before insert or update on public.ordenes_trabajo for each row execute function privado.tg_ot_costo_total();

-- Las refacciones que salen del almacén para la orden suman su costo solas
create or replace function privado.tg_ot_refacciones() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ot uuid := coalesce(new.ot_id, old.ot_id);
begin
  if v_ot is not null then
    update public.ordenes_trabajo o set costo_refacciones = (
      select nullif(sum(m.cantidad * coalesce(m.costo_unitario, 0)), 0) from public.movimientos_consumible m where m.ot_id = v_ot and m.tipo = 'salida')
    where o.id = v_ot;
  end if;
  return null;
end $$;
drop trigger if exists ot_refacciones on public.movimientos_consumible;
create trigger ot_refacciones after insert or update or delete on public.movimientos_consumible for each row execute function privado.tg_ot_refacciones();

-- C. Criticidad del equipo (alta / media / baja): las órdenes de equipos críticos salen primero
alter table public.activos add column if not exists criticidad text check (criticidad is null or criticidad in ('alta', 'media', 'baja'));

-- D. Ritmo de uso (km u horas por día) con las lecturas de los últimos 90 días
create or replace view public.v_ritmo_lecturas with (security_invoker = true) as
with l as (
  select activo_id, tipo, valor, fecha from public.lecturas where fecha > now() - interval '90 days'
), r as (
  select activo_id, tipo, max(valor) - min(valor) as avance, extract(epoch from max(fecha) - min(fecha)) / 86400.0 as dias, count(*) as n
  from l group by activo_id, tipo
), ult as (
  select distinct on (activo_id, tipo) activo_id, tipo, valor, fecha from public.lecturas order by activo_id, tipo, fecha desc
)
select u.activo_id, u.tipo, u.valor as ultima_lectura, u.fecha as ultima_fecha,
       case when r.n >= 2 and r.dias >= 1 and r.avance > 0 then round((r.avance / r.dias)::numeric, 2) end as ritmo_dia,
       (current_date - u.fecha::date) as dias_sin_lectura
from ult u left join r on r.activo_id = u.activo_id and r.tipo = u.tipo;
grant select on public.v_ritmo_lecturas to authenticated;
revoke all on public.v_ritmo_lecturas from anon;

-- E. Llantas: cada cambio con su fecha, km, posición, marca, medida y costo
create table if not exists public.llantas_cambios (
  id uuid primary key default gen_random_uuid(),
  activo_id uuid not null references public.activos(id) on delete cascade,
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  fecha date not null default current_date,
  km numeric(12,1),
  posicion text,                 -- Delanteras, Traseras, Las 4, Refacción, Del. izq.…
  cantidad int not null default 1 check (cantidad between 1 and 30),
  marca text,
  medida text,                   -- 265/70 R17
  costo numeric(12,2) check (costo is null or costo >= 0),
  proveedor text,
  motivo text,                   -- Desgaste, Ponchadura, Rotación…
  notas text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists llantas_activo_idx on public.llantas_cambios (activo_id, fecha desc);
alter table public.llantas_cambios enable row level security;
drop policy if exists llantas_select on public.llantas_cambios;
drop policy if exists llantas_insert on public.llantas_cambios;
drop policy if exists llantas_update on public.llantas_cambios;
drop policy if exists llantas_delete on public.llantas_cambios;
create policy llantas_select on public.llantas_cambios for select to authenticated using (privado.tiene_empresa(empresa_id));
create policy llantas_insert on public.llantas_cambios for insert to authenticated with check (privado.puede_resguardar() and privado.tiene_empresa(empresa_id));
create policy llantas_update on public.llantas_cambios for update to authenticated using (privado.puede_resguardar() and privado.tiene_empresa(empresa_id)) with check (privado.tiene_empresa(empresa_id));
create policy llantas_delete on public.llantas_cambios for delete to authenticated using (privado.puede_editar() and privado.tiene_empresa(empresa_id));
grant select, insert, update, delete on public.llantas_cambios to authenticated;
revoke all on public.llantas_cambios from anon;
insert into privado.ajustes (clave, valor) values ('llantas_dias', '180'), ('llantas_km', '40000') on conflict (clave) do nothing;
create or replace function public.llantas_regla() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('dias', coalesce(nullif(privado.ajuste('llantas_dias'), '')::int, 180), 'km', coalesce(nullif(privado.ajuste('llantas_km'), '')::int, 40000))
$$;
grant execute on function public.llantas_regla() to authenticated;

-- F. Presupuesto de mantenimiento por empresa, año y mes
create table if not exists public.presupuesto_mantenimiento (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  anio int not null check (anio between 2000 and 2100),
  mes int not null check (mes between 1 and 12),
  monto numeric(14,2) not null default 0 check (monto >= 0),
  updated_at timestamptz not null default now(),
  primary key (empresa_id, anio, mes)
);
alter table public.presupuesto_mantenimiento enable row level security;
drop policy if exists presup_mant_select on public.presupuesto_mantenimiento;
drop policy if exists presup_mant_write on public.presupuesto_mantenimiento;
create policy presup_mant_select on public.presupuesto_mantenimiento for select to authenticated using (privado.tiene_empresa(empresa_id));
create policy presup_mant_write on public.presupuesto_mantenimiento for all to authenticated using (privado.puede_editar() and privado.tiene_empresa(empresa_id)) with check (privado.puede_editar() and privado.tiene_empresa(empresa_id));
grant select, insert, update, delete on public.presupuesto_mantenimiento to authenticated;
revoke all on public.presupuesto_mantenimiento from anon;

select 'CHK|ok · ' || (select count(*) from information_schema.columns where table_name = 'ordenes_trabajo' and column_name in ('tecnico_id','hh_estimadas','hh_reales','costo_mano_obra','costo_refacciones','costo_externo','fecha_compromiso','calificacion'))
  || ' cols OT · ritmo ' || (select count(*) from public.v_ritmo_lecturas where ritmo_dia is not null) || ' · llantas ' || (select count(*) from pg_policies where tablename = 'llantas_cambios') as resultado;

-- Órdenes viejas: el costo que ya tenían se conserva como 'externo / otros'
update public.ordenes_trabajo set costo_externo = costo where costo is not null and costo_mano_obra is null and costo_refacciones is null and costo_externo is null;
