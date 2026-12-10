-- ───────────── 0055 · Oficinas generales como ubicación y kit de resguardo por empleado ─────────────
set lock_timeout = '8s';

-- A. Oficinas generales: edificios del grupo (Oficina Durango, Oficina Félix…) que sirven de ubicación
--    para activos de CUALQUIER empresa. Se marcan en Inmuebles y se crea/actualiza su ubicación.
alter table public.ubicaciones add column if not exists general boolean not null default false;
alter table public.inmuebles add column if not exists oficina_general boolean not null default false;
create index if not exists ubicaciones_general_idx on public.ubicaciones (general) where general;

-- Todos los usuarios activos ven las oficinas generales, sin importar su empresa
drop policy if exists ubicaciones_general_select on public.ubicaciones;
create policy ubicaciones_general_select on public.ubicaciones for select to authenticated
  using (general and privado.usuario_activo());

create or replace function privado.tg_inmueble_oficina_general()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ubi uuid;
begin
  if new.oficina_general and new.activo then
    v_ubi := coalesce(new.ubicacion_id, (select id from public.ubicaciones where legacy_id = 'inm:' || new.id));
    if v_ubi is null then
      insert into public.ubicaciones (empresa_id, tipo, codigo, nombre, latitud, longitud, legacy_id, general)
      values (new.empresa_id, 'oficina', new.codigo, new.nombre, new.latitud, new.longitud, 'inm:' || new.id, true)
      returning id into v_ubi;
    else
      update public.ubicaciones set general = true, activo = true, nombre = new.nombre,
             latitud = coalesce(new.latitud, latitud), longitud = coalesce(new.longitud, longitud)
       where id = v_ubi;
    end if;
    new.ubicacion_id := v_ubi;
  elsif tg_op = 'UPDATE' and old.oficina_general and old.ubicacion_id is not null then
    update public.ubicaciones set general = false where id = old.ubicacion_id;
  end if;
  return new;
end $$;
drop trigger if exists inmueble_oficina_general on public.inmuebles;
create trigger inmueble_oficina_general before insert or update of oficina_general, activo, nombre, latitud, longitud on public.inmuebles
  for each row execute function privado.tg_inmueble_oficina_general();

-- Arranque: las oficinas corporativas (nombre "OFICINA …") quedan como oficinas generales
update public.inmuebles set oficina_general = true
 where activo and tipo = 'oficina' and nombre ilike 'oficina%' and coalesce(estatus_operacion, 'operando') <> 'cerrado';

-- Resguardos y traspasos aceptan una oficina general aunque sea de otra empresa
create or replace function public.registrar_movimiento(
  p_tipo public.tipo_movimiento,
  p_empresa uuid,
  p_activos uuid[],
  p_a_empleado uuid default null,
  p_a_ubicacion uuid default null,
  p_entrega_nombre text default null,
  p_recibe_nombre text default null,
  p_notas text default null,
  p_estados jsonb default '{}'::jsonb   -- { "<activo_id>": "estado físico" }
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_a record;
  v_n int;
begin
  if not privado.puede_resguardar() then raise exception 'No tienes permiso para registrar resguardos'; end if;
  if not privado.tiene_empresa(p_empresa) then raise exception 'No tienes acceso a esa empresa'; end if;
  if p_activos is null or cardinality(p_activos) = 0 then raise exception 'Selecciona al menos un activo'; end if;

  -- El equipo puede quedar a cargo de un empleado de otra empresa del grupo (a la que el usuario tenga acceso)
  if p_a_empleado is not null and not exists (select 1 from public.empleados where id = p_a_empleado and activo and privado.tiene_empresa(empresa_id)) then
    raise exception 'Empleado no encontrado o dado de baja';
  end if;
  -- Ubicación de la misma empresa, o una oficina general (sirve para activos de cualquier empresa)
  if p_a_ubicacion is not null and not exists (select 1 from public.ubicaciones where id = p_a_ubicacion and (empresa_id = p_empresa or general) and activo) then
    raise exception 'La ubicación no pertenece a la empresa';
  end if;

  if p_tipo = 'asignacion' and p_a_empleado is null then raise exception 'La asignación necesita a quién se entrega'; end if;
  if p_tipo = 'devolucion' and p_a_ubicacion is null then raise exception 'La devolución necesita a dónde regresa el activo'; end if;
  if p_tipo = 'traspaso' and p_a_empleado is null and p_a_ubicacion is null then raise exception 'El traspaso necesita un nuevo responsable o una nueva ubicación'; end if;

  select count(*) into v_n from public.activos where id = any(p_activos) and empresa_id = p_empresa;
  if v_n <> cardinality(p_activos) then raise exception 'Todos los activos deben ser de la misma empresa'; end if;

  for v_a in select id, codigo, estatus from public.activos where id = any(p_activos) for update loop
    if p_tipo = 'asignacion' and v_a.estatus <> 'disponible' then
      raise exception '% no está disponible (estatus: %)', v_a.codigo, v_a.estatus;
    elsif p_tipo = 'devolucion' and v_a.estatus <> 'asignado' then
      raise exception '% no está asignado', v_a.codigo;
    elsif p_tipo = 'traspaso' and v_a.estatus in ('baja','siniestrado') then
      raise exception '% está en %', v_a.codigo, v_a.estatus;
    end if;
  end loop;

  insert into public.movimientos (tipo, empresa_id, a_empleado_id, a_ubicacion_id, entrega_nombre, recibe_nombre, notas)
  values (p_tipo, p_empresa, p_a_empleado, p_a_ubicacion, nullif(trim(p_entrega_nombre),''), nullif(trim(p_recibe_nombre),''), nullif(trim(p_notas),''))
  returning id into v_id;

  insert into public.movimiento_activos (movimiento_id, activo_id, responsable_anterior_id, ubicacion_anterior_id, estatus_anterior, estado_fisico)
  select v_id, a.id, a.responsable_id, a.ubicacion_id, a.estatus, nullif(trim(p_estados ->> a.id::text), '')
  from public.activos a where a.id = any(p_activos);

  update public.activos a set
    responsable_id = case
      when p_tipo = 'asignacion' then p_a_empleado
      when p_tipo = 'devolucion' then null
      else coalesce(p_a_empleado, a.responsable_id) end,
    ubicacion_id = coalesce(p_a_ubicacion, a.ubicacion_id),
    estatus = case
      when p_tipo = 'asignacion' then 'asignado'::public.estatus_activo
      when p_tipo = 'devolucion' then 'disponible'::public.estatus_activo
      when p_a_empleado is not null and a.estatus = 'disponible' then 'asignado'::public.estatus_activo
      else a.estatus end
  where a.id = any(p_activos);

  return v_id;
end $$;

-- B. Resguardo general: un solo documento con TODOS los activos que hoy tiene un empleado, firmado por ambas partes
create sequence if not exists public.kit_resguardo_seq;
create table if not exists public.resguardos_generales (
  id uuid primary key default gen_random_uuid(),
  folio text not null unique default ('RG-' || lpad(nextval('public.kit_resguardo_seq')::text, 5, '0')),
  empresa_id uuid not null references public.empresas(id) on delete restrict,   -- empresa del empleado
  empleado_id uuid not null references public.empleados(id) on delete restrict,
  activos jsonb not null default '[]'::jsonb,       -- foto de la lista al momento de firmar
  firma_recibe text,
  firma_entrega text,
  entrega_nombre text,
  documento text,                                   -- carta firmada en papel (escaneada)
  notas text,
  created_by uuid default auth.uid() references public.perfiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists resguardos_generales_empleado_idx on public.resguardos_generales (empleado_id, created_at desc);
alter table public.resguardos_generales enable row level security;
grant select, insert, update on public.resguardos_generales to authenticated;
grant usage on sequence public.kit_resguardo_seq to authenticated;

drop policy if exists kits_select on public.resguardos_generales;
create policy kits_select on public.resguardos_generales for select to authenticated using (privado.tiene_empresa(empresa_id));
drop policy if exists kits_insert on public.resguardos_generales;
create policy kits_insert on public.resguardos_generales for insert to authenticated
  with check (privado.puede_resguardar() and privado.tiene_empresa(empresa_id));
drop policy if exists kits_update on public.resguardos_generales;
create policy kits_update on public.resguardos_generales for update to authenticated
  using (privado.puede_resguardar() and privado.tiene_empresa(empresa_id))
  with check (privado.puede_resguardar() and privado.tiene_empresa(empresa_id));
drop policy if exists kits_delete on public.resguardos_generales;
create policy kits_delete on public.resguardos_generales for delete to authenticated using (privado.es_admin());

select 'CHK|ok · oficinas generales: ' || (select count(*) from public.ubicaciones where general)
       || ' · ' || coalesce((select string_agg(nombre, ', ' order by nombre) from public.ubicaciones where general), '-') as resultado;
