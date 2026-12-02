-- ───────────── 0039 · Catálogo de puestos (a qué se dedica cada persona) ─────────────
-- Lista única para todo el grupo. Los empleados y usuarios siguen guardando su puesto como texto;
-- el catálogo sirve para elegirlo de una lista y escribirlo siempre igual.
create table if not exists public.puestos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (btrim(nombre) <> ''),
  area text,                 -- Administración, Obra, Topografía, TI…
  funciones text,            -- a qué se dedica
  activo boolean not null default true,
  legacy_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists puestos_nombre_unico on public.puestos (upper(btrim(nombre)));

alter table public.puestos enable row level security;
drop policy if exists puestos_select on public.puestos;
create policy puestos_select on public.puestos for select to authenticated using (privado.usuario_activo());
drop policy if exists puestos_write on public.puestos;
create policy puestos_write on public.puestos for all to authenticated using (privado.puede_editar()) with check (privado.puede_editar());
revoke all on public.puestos from anon;
grant select, insert, update, delete on public.puestos to authenticated;

-- Cuántas personas tienen cada puesto (empleados y usuarios), para ver qué se usa
create or replace view public.v_puestos with (security_invoker = true) as
select p.*,
  (select count(*) from public.empleados e where e.activo and upper(btrim(e.puesto)) = upper(btrim(p.nombre)))::int as empleados,
  (select count(*) from public.perfiles f where f.activo and upper(btrim(f.puesto)) = upper(btrim(p.nombre)))::int as usuarios
from public.puestos p;
revoke all on public.v_puestos from anon;
grant select on public.v_puestos to authenticated;
