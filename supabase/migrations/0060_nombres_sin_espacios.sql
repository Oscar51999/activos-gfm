-- ───────────── 0060 · Nombres de empleados sin espacios de más (para que las búsquedas los encuentren) ─────────────
set lock_timeout = '8s';
create or replace function privado.tg_empleado_limpiar_nombre()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.nombres := regexp_replace(btrim(new.nombres), '\s+', ' ', 'g');
  new.apellidos := nullif(regexp_replace(btrim(coalesce(new.apellidos, '')), '\s+', ' ', 'g'), '');
  return new;
end $$;
drop trigger if exists empleado_limpiar_nombre on public.empleados;
create trigger empleado_limpiar_nombre before insert or update of nombres, apellidos on public.empleados
  for each row execute function privado.tg_empleado_limpiar_nombre();
update public.empleados set nombres = nombres
 where nombres <> regexp_replace(btrim(nombres), '\s+', ' ', 'g') or coalesce(apellidos, '') <> regexp_replace(btrim(coalesce(apellidos, '')), '\s+', ' ', 'g');
select 'CHK|ok · con espacios de más: ' || (select count(*) from public.empleados where nombres <> regexp_replace(btrim(nombres), '\s+', ' ', 'g')) as resultado;
