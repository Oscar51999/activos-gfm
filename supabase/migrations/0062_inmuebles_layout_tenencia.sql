-- ───────────── 0062 · Inmuebles según el layout de campamentos y predios ─────────────
-- Tenencia (propio/rentado), arrendador, renta, vencimiento del contrato, categoría del layout, liga de Google Maps,
-- dos tipos nuevos (unidades de hospedaje y residencia ejecutiva) y si cada servicio se paga fiscal o no fiscal.
set lock_timeout = '8s';

alter table public.inmuebles drop constraint if exists inmuebles_tipo_check;
alter table public.inmuebles add constraint inmuebles_tipo_check check (tipo in (
  'terreno', 'oficina', 'bodega', 'taller', 'campamento', 'patio', 'casa_personal', 'edificacion_proceso', 'hospedaje', 'residencia'));

alter table public.inmuebles add column if not exists categoria text;            -- Oficina administrativa, Oficina operativa, Campamento…
alter table public.inmuebles add column if not exists tenencia text check (tenencia is null or tenencia in ('propio', 'rentado', 'comodato'));
alter table public.inmuebles add column if not exists arrendador text;
alter table public.inmuebles add column if not exists renta_monto numeric(14,2) check (renta_monto is null or renta_monto >= 0);
alter table public.inmuebles add column if not exists renta_dia text;            -- "01 al 05 de cada mes"
alter table public.inmuebles add column if not exists contrato_vence date;
alter table public.inmuebles add column if not exists maps_url text;

alter table public.inmueble_pagos add column if not exists fiscal boolean;        -- true fiscal · false no fiscal · null sin definir

-- La vista de servicios se vuelve a crear para que traiga la nueva columna (p.* se fija al crearla)
drop view if exists public.v_servicios_inmuebles;
create view public.v_servicios_inmuebles with (security_invoker = true) as
select p.*, i.nombre as inmueble, i.codigo as inmueble_codigo, coalesce(e.nombre_corto, e.nombre) as empresa,
       (p.fecha_limite - current_date) as dias_restantes
from public.inmueble_pagos p
join public.inmuebles i on i.id = p.inmueble_id
join public.empresas e on e.id = p.empresa_id;
grant select on public.v_servicios_inmuebles to authenticated;
revoke all on public.v_servicios_inmuebles from anon;

select 'CHK|ok · ' || (select count(*) from information_schema.columns where table_name = 'inmuebles' and column_name in ('tenencia','arrendador','renta_monto','renta_dia','contrato_vence','maps_url','categoria')) || ' columnas' as resultado;
