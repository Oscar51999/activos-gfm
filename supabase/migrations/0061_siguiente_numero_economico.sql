-- ───────────── 0061 · Siguiente número económico por prefijo (V-076, EC-014…) ─────────────
set lock_timeout = '8s';
-- Busca el mayor número que ya usa ese prefijo en TODO el grupo (sin importar la empresa) y regresa el siguiente,
-- con el mismo ancho (mínimo 3 dígitos). Acepta "V-075", "V075" o "v-75".
create or replace function public.siguiente_economico(p_prefijo text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare pre text := upper(regexp_replace(coalesce(p_prefijo, ''), '[^A-Za-z]', '', 'g')); n int; w int;
begin
  if not privado.usuario_activo() then raise exception 'Sin permiso'; end if;
  if pre = '' then return null; end if;
  select max((regexp_match(upper(numero_economico), '^' || pre || '-?0*(\d+)$'))[1]::int),
         max(length((regexp_match(upper(numero_economico), '^' || pre || '-?(\d+)$'))[1]))
    into n, w
    from public.activos where upper(numero_economico) ~ ('^' || pre || '-?\d+$');
  return pre || '-' || lpad((coalesce(n, 0) + 1)::text, greatest(coalesce(w, 3), 3), '0');
end $$;
revoke execute on function public.siguiente_economico(text) from public, anon;
grant execute on function public.siguiente_economico(text) to authenticated;
select 'CHK|ok · funcion ' || (to_regprocedure('public.siguiente_economico(text)') is not null) as resultado;
