-- ───────────── 0071 · Baterías de vehículos y maquinaria, costos detallados de llantas e IVA (subtotal · IVA · total) ─────────────
-- Los costos que se capturan son SUBTOTAL (antes de IVA). Cada registro guarda su tasa (0, 8 o 16 %) y se calculan IVA y total.
set lock_timeout = '8s';

-- Llantas: costo por llanta, costo del servicio (montaje, balanceo, alineación), modelo y garantía
alter table public.llantas_cambios add column if not exists modelo text;
alter table public.llantas_cambios add column if not exists costo_unitario numeric(12,2) check (costo_unitario is null or costo_unitario >= 0);
alter table public.llantas_cambios add column if not exists costo_servicio numeric(12,2) check (costo_servicio is null or costo_servicio >= 0);
alter table public.llantas_cambios add column if not exists garantia_hasta date;
alter table public.llantas_cambios add column if not exists iva_tasa numeric(5,2) not null default 16 check (iva_tasa in (0, 8, 16));
alter table public.llantas_cambios add column if not exists iva numeric(12,2);
alter table public.llantas_cambios add column if not exists total numeric(12,2);
alter table public.ordenes_trabajo add column if not exists iva_tasa numeric(5,2) not null default 16 check (iva_tasa in (0, 8, 16));
alter table public.ordenes_trabajo add column if not exists iva numeric(12,2);
alter table public.ordenes_trabajo add column if not exists total numeric(12,2);

create or replace function privado.tg_costo_cambio() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.costo_unitario is not null or new.costo_servicio is not null then
    new.costo := coalesce(new.cantidad, 1) * coalesce(new.costo_unitario, 0) + coalesce(new.costo_servicio, 0);
  end if;
  new.iva := case when new.costo is not null then round(new.costo * new.iva_tasa / 100, 2) end;
  new.total := case when new.costo is not null then new.costo + new.iva end;
  return new;
end $$;
drop trigger if exists llantas_costo on public.llantas_cambios;
create trigger llantas_costo before insert or update on public.llantas_cambios for each row execute function privado.tg_costo_cambio();

-- Baterías
create table if not exists public.baterias_cambios (
  id uuid primary key default gen_random_uuid(),
  activo_id uuid not null references public.activos(id) on delete cascade,
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  fecha date not null default current_date,
  lectura numeric(12,1),
  tipo_lectura text not null default 'km' check (tipo_lectura in ('km', 'horas')),
  cantidad int not null default 1 check (cantidad between 1 and 10),
  marca text,
  modelo text,
  capacidad text,
  voltaje int check (voltaje is null or voltaje in (6, 12, 24, 36, 48)),
  costo_unitario numeric(12,2) check (costo_unitario is null or costo_unitario >= 0),
  costo_servicio numeric(12,2) check (costo_servicio is null or costo_servicio >= 0),
  costo numeric(12,2) check (costo is null or costo >= 0),
  iva_tasa numeric(5,2) not null default 16 check (iva_tasa in (0, 8, 16)),
  iva numeric(12,2),
  total numeric(12,2),
  proveedor text,
  garantia_meses int check (garantia_meses is null or garantia_meses between 0 and 120),
  garantia_hasta date,
  motivo text,
  notas text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists baterias_activo_idx on public.baterias_cambios (activo_id, fecha desc);

create or replace function privado.tg_bateria() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.costo_unitario is not null or new.costo_servicio is not null then
    new.costo := coalesce(new.cantidad, 1) * coalesce(new.costo_unitario, 0) + coalesce(new.costo_servicio, 0);
  end if;
  if new.garantia_meses is not null and new.garantia_meses > 0 then
    new.garantia_hasta := (new.fecha + make_interval(months => new.garantia_meses))::date;
  end if;
  new.iva := case when new.costo is not null then round(new.costo * new.iva_tasa / 100, 2) end;
  new.total := case when new.costo is not null then new.costo + new.iva end;
  return new;
end $$;
drop trigger if exists baterias_costo on public.baterias_cambios;
create trigger baterias_costo before insert or update on public.baterias_cambios for each row execute function privado.tg_bateria();

alter table public.baterias_cambios enable row level security;
drop policy if exists baterias_select on public.baterias_cambios;
drop policy if exists baterias_insert on public.baterias_cambios;
drop policy if exists baterias_update on public.baterias_cambios;
drop policy if exists baterias_delete on public.baterias_cambios;
create policy baterias_select on public.baterias_cambios for select to authenticated using (privado.tiene_empresa(empresa_id));
create policy baterias_insert on public.baterias_cambios for insert to authenticated with check (privado.puede_resguardar() and privado.tiene_empresa(empresa_id));
create policy baterias_update on public.baterias_cambios for update to authenticated using (privado.puede_resguardar() and privado.tiene_empresa(empresa_id)) with check (privado.tiene_empresa(empresa_id));
create policy baterias_delete on public.baterias_cambios for delete to authenticated using (privado.puede_editar() and privado.tiene_empresa(empresa_id));
grant select, insert, update, delete on public.baterias_cambios to authenticated;
revoke all on public.baterias_cambios from anon;

-- Órdenes de trabajo: el costo es el subtotal; se agregan IVA y total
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
  new.iva := case when new.costo is not null then round(new.costo * new.iva_tasa / 100, 2) end;
  new.total := case when new.costo is not null then new.costo + new.iva end;
  return new;
end $$;
update public.ordenes_trabajo set iva_tasa = iva_tasa where costo is not null;
update public.llantas_cambios set iva_tasa = iva_tasa where costo is not null;

insert into privado.ajustes (clave, valor) values ('baterias_meses', '24') on conflict (clave) do nothing;
create or replace function public.baterias_regla() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('meses', coalesce(nullif(privado.ajuste('baterias_meses'), '')::int, 24))
$$;
grant execute on function public.baterias_regla() to authenticated;

select 'CHK|ok · ' || (select count(*) from pg_policies where tablename = 'baterias_cambios') || ' políticas · ' || public.baterias_regla()::text
  || ' · llantas cols ' || (select count(*) from information_schema.columns where table_name = 'llantas_cambios' and column_name in ('modelo','costo_unitario','costo_servicio','garantia_hasta','iva','total'))
  || ' · OT con total ' || (select count(*) from public.ordenes_trabajo where total is not null) || '/' || (select count(*) from public.ordenes_trabajo where costo is not null) as resultado;
