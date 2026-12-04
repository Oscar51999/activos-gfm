-- ───────── 0043 · La llave de enlace con las apps ya no se puede ver desde el ERP ─────────
-- Las apps ya están vinculadas (abrirVinculoErp + erp_vincular). La llave sigue en Vault y solo la usa la base de datos.
drop function if exists public.compras_llave_enlace();
