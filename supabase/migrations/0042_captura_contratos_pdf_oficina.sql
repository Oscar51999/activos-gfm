-- ───────────── 0042 · Rol "Captura", PDF de contratos, oficina del empleado y empresa duplicada ─────────────

-- A. Rol "captura": como "solo consulta", pero puede registrar km/horas, combustible, checklist, viajes y fallas
alter type public.rol_usuario add value if not exists 'captura';

-- km u horas de cualquier equipo de sus empresas (los vehículos ya los podía cualquiera)
drop policy if exists lecturas_insert_captura on public.lecturas;
create policy lecturas_insert_captura on public.lecturas for insert to authenticated
  with check (privado.tiene_empresa(empresa_id)
    and coalesce((select p.rol::text = 'captura' from public.perfiles p where p.id = auth.uid() and p.activo), false));

-- B. Contrato en PDF (se guarda en el almacenamiento de activos: <empresa>/contratos/<contrato>/archivo.pdf)
alter table public.contratos add column if not exists documento text;
drop view if exists public.v_contratos;
create view public.v_contratos with (security_invoker = true) as
select c.*, e.nombre as empresa, coalesce(p.nombre, c.proveedor_txt) as proveedor,
       (c.vencimiento - current_date) as dias_restantes,
       case when c.vencimiento is null then 'sin_fecha' when c.vencimiento < current_date then 'vencido'
            when c.vencimiento <= current_date + c.avisar_dias then 'por_vencer' else 'vigente' end as estado,
       (select count(*) from public.contrato_activos ca where ca.contrato_id = c.id) as equipos
  from public.contratos c
  join public.empresas e on e.id = c.empresa_id
  left join public.proveedores p on p.id = c.proveedor_id;
grant select on public.v_contratos to authenticated;
revoke all on public.v_contratos from anon;

-- C. Oficina donde trabaja el empleado
alter table public.empleados add column if not exists oficina text;

-- D. Empresas: comparar sin acentos ("INGENIERIA" = "Ingeniería") y quitar la empresa duplicada de CISA
create or replace function privado.empresa_de_texto(p text) returns uuid language sql stable security definer set search_path = '' as $$
  with t as (select upper(translate(btrim(coalesce(p, '')), 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU')) as v)
  select e.id from public.empresas e, t
   where t.v <> '' and (upper(translate(e.nombre, 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU')) = t.v
      or upper(translate(coalesce(e.nombre_corto, ''), 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU')) = t.v
      or t.v like '%' || upper(translate(coalesce(nullif(e.nombre_corto, ''), e.nombre), 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU')) || '%')
   order by (upper(translate(e.nombre, 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU')) = t.v) desc, e.nombre_corto is not null desc, length(e.nombre) desc
   limit 1
$$;

do $$
declare dup uuid := '9bd3d5a4-226e-4530-9f85-090ced14982e'; buena uuid := '050f8c6b-2195-4c2d-b799-2398fb2e4268';
begin
  if exists (select 1 from public.empresas where id = dup) and exists (select 1 from public.empresas where id = buena) then
    update public.compras_oc set empresa_id = buena where empresa_id = dup;
    update public.compras_gastos set empresa_id = buena where empresa_id = dup;
    update public.compras_requisiciones set empresa_id = buena where empresa_id = dup;
    update public.rh_incidencias set empresa_id = buena where empresa_id = dup;
    begin
      delete from public.empresas where id = dup;
    exception when foreign_key_violation then
      update public.empresas set activo = false where id = dup;
    end;
  end if;
end $$;
