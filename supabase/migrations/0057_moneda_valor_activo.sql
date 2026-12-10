-- ───────────── 0057 · Moneda del valor de referencia del activo: pesos (MXN) o dólar americano (USD) ─────────────
set lock_timeout = '8s';
alter table public.activos add column if not exists moneda text not null default 'MXN';
alter table public.activos drop constraint if exists activos_moneda_check;
alter table public.activos add constraint activos_moneda_check check (moneda in ('MXN', 'USD'));
select 'CHK|ok · activos: ' || (select count(*) from public.activos) || ' · en USD: ' || (select count(*) from public.activos where moneda = 'USD') as resultado;
