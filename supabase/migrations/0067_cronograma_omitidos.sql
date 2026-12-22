-- ───────────── 0067 · Cronograma de pagos: pagos quitados del calendario ─────────────
-- Cuando un pago calculado por la periodicidad no aplica (se quitó o se movió de mes), se guarda aquí para no volver a mostrarlo.
set lock_timeout = '8s';
create table if not exists public.inmueble_pago_omitidos (
  id uuid primary key default gen_random_uuid(),
  inmueble_id uuid not null references public.inmuebles(id) on delete cascade,
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  concepto text not null,
  fecha date not null,
  motivo text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (inmueble_id, concepto, fecha)
);
alter table public.inmueble_pago_omitidos enable row level security;
drop policy if exists omitidos_select on public.inmueble_pago_omitidos;
drop policy if exists omitidos_write on public.inmueble_pago_omitidos;
drop policy if exists area_candado on public.inmueble_pago_omitidos;
create policy omitidos_select on public.inmueble_pago_omitidos for select to authenticated using (privado.tiene_empresa(empresa_id));
create policy omitidos_write on public.inmueble_pago_omitidos for all to authenticated
  using (privado.puede_editar() and privado.tiene_empresa(empresa_id)) with check (privado.puede_editar() and privado.tiene_empresa(empresa_id));
create policy area_candado on public.inmueble_pago_omitidos as restrictive for select to authenticated using (privado.tiene_modulo(array['inmuebles']::text[]));
grant select, insert, update, delete on public.inmueble_pago_omitidos to authenticated;
revoke all on public.inmueble_pago_omitidos from anon;
select 'CHK|ok · ' || (select count(*) from pg_policies where tablename = 'inmueble_pago_omitidos') || ' políticas' as resultado;
