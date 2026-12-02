-- ───────────── 0037 · Protección de la información ─────────────
-- Registro de cada descarga (Excel/PDF) y cierre de accesos que no usa la app.

-- A. Bitácora de descargas: quién, qué archivo y cuántos renglones
create or replace function public.registrar_exportacion(p_archivo text, p_filas int default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare v_rol text;
begin
  select rol::text into v_rol from public.perfiles where id = auth.uid() and activo;
  if v_rol is null then raise exception 'Sin sesión'; end if;
  insert into public.bitacora (tabla, registro_id, accion, despues)
  values ('exportaciones', auth.uid(), 'EXPORTACION', jsonb_build_object('archivo', left(coalesce(p_archivo, ''), 200), 'filas', greatest(coalesce(p_filas, 0), 0), 'rol', v_rol));
end $$;
revoke all on function public.registrar_exportacion(text, int) from public, anon;
grant execute on function public.registrar_exportacion(text, int) to authenticated;

-- Resumen de descargas de los últimos días (para el administrador)
create or replace view public.v_exportaciones with (security_invoker = true) as
select b.fecha, b.usuario_id, p.nombre as usuario, b.despues->>'rol' as rol, b.despues->>'archivo' as archivo, (b.despues->>'filas')::int as filas
  from public.bitacora b left join public.perfiles p on p.id = b.usuario_id
 where b.tabla = 'exportaciones';
grant select on public.v_exportaciones to authenticated;

-- B. GraphQL no lo usa la app: se cierra para que no sirva como otra puerta para leer datos
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'graphql_public') then
    execute 'revoke usage on schema graphql_public from anon, authenticated';
  end if;
exception when others then raise notice 'graphql: %', sqlerrm;
end $$;

-- C. Nada de la base queda abierto sin sesión: se quita cualquier permiso de lectura a "anon" en tablas y vistas
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and has_table_privilege('anon', c.oid, 'select')
  loop
    execute format('revoke all on public.%I from anon', r.relname);
  end loop;
end $$;

select 'ok' as resultado;
