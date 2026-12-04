-- ───────────── 0045 · Marcas y modelos siempre en MAYÚSCULAS ─────────────
-- 1) Junta las marcas/modelos repetidos que solo cambiaban en mayúsculas o espacios ("Dell" y "DELL"),
--    moviendo todo lo que apuntaba al repetido hacia el que se queda.
-- 2) Pasa todos los nombres a MAYÚSCULAS.
-- 3) De aquí en adelante, cualquier alta o cambio se guarda en MAYÚSCULAS automáticamente.
set lock_timeout = '8s';

create or replace function privado.tg_nombre_mayusculas() returns trigger language plpgsql set search_path = '' as $$
begin
  new.nombre := upper(regexp_replace(btrim(new.nombre), '\s+', ' ', 'g'));
  return new;
end $$;

do $$
declare r record; n_ma int; n_mo int;
begin
  -- quién se queda: el más usado y, si empatan, el más antiguo
  create temp table map_marca on commit drop as
  with k as (
    select m.id, upper(regexp_replace(btrim(m.nombre), '\s+', ' ', 'g')) as clave,
           (select count(*) from public.activos a where a.marca_id = m.id) + (select count(*) from public.modelos o where o.marca_id = m.id) as usos, m.created_at
      from public.marcas m)
  select id as viejo, first_value(id) over (partition by clave order by usos desc, created_at, id) as queda from k;

  create temp table map_modelo on commit drop as
  with k as (
    select o.id, mm.queda as marca, upper(regexp_replace(btrim(o.nombre), '\s+', ' ', 'g')) as clave,
           (select count(*) from public.activos a where a.modelo_id = o.id) as usos, o.created_at
      from public.modelos o join map_marca mm on mm.viejo = o.marca_id)
  select id as viejo, first_value(id) over (partition by marca, clave order by usos desc, created_at, id) as queda from k;

  -- modelos repetidos: todo lo que apuntaba a ellos pasa al que se queda
  for r in select tc.table_name t, kcu.column_name c
             from information_schema.table_constraints tc
             join information_schema.key_column_usage kcu using (constraint_name, table_schema)
             join information_schema.constraint_column_usage ccu using (constraint_name, table_schema)
            where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public' and ccu.table_name = 'modelos' and ccu.column_name = 'id' loop
    execute format('update public.%I x set %I = m.queda from map_modelo m where x.%I = m.viejo and m.viejo <> m.queda', r.t, r.c, r.c);
  end loop;
  delete from public.modelos o using map_modelo m where o.id = m.viejo and m.viejo <> m.queda;
  get diagnostics n_mo = row_count;
  update public.modelos o set marca_id = m.queda from map_marca m where o.marca_id = m.viejo and m.viejo <> m.queda;

  -- marcas repetidas
  for r in select tc.table_name t, kcu.column_name c
             from information_schema.table_constraints tc
             join information_schema.key_column_usage kcu using (constraint_name, table_schema)
             join information_schema.constraint_column_usage ccu using (constraint_name, table_schema)
            where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public' and ccu.table_name = 'marcas' and ccu.column_name = 'id' and tc.table_name <> 'modelos' loop
    execute format('update public.%I x set %I = m.queda from map_marca m where x.%I = m.viejo and m.viejo <> m.queda', r.t, r.c, r.c);
  end loop;
  delete from public.marcas b using map_marca m where b.id = m.viejo and m.viejo <> m.queda;
  get diagnostics n_ma = row_count;

  update public.marcas set nombre = upper(regexp_replace(btrim(nombre), '\s+', ' ', 'g')) where nombre is distinct from upper(regexp_replace(btrim(nombre), '\s+', ' ', 'g'));
  update public.modelos set nombre = upper(regexp_replace(btrim(nombre), '\s+', ' ', 'g')) where nombre is distinct from upper(regexp_replace(btrim(nombre), '\s+', ' ', 'g'));
  raise notice 'Marcas repetidas unidas: %, modelos repetidos unidos: %', n_ma, n_mo;
end $$;

drop trigger if exists marcas_mayusculas on public.marcas;
create trigger marcas_mayusculas before insert or update of nombre on public.marcas for each row execute function privado.tg_nombre_mayusculas();
drop trigger if exists modelos_mayusculas on public.modelos;
create trigger modelos_mayusculas before insert or update of nombre on public.modelos for each row execute function privado.tg_nombre_mayusculas();

-- ───────────── Documentos de vehículos: revista vehicular, tenencia / refrendo y alta de placas ─────────────
alter table public.documentos drop constraint if exists documentos_tipo_check;
alter table public.documentos add constraint documentos_tipo_check check (tipo in (
  'factura', 'poliza_seguro', 'tarjeta_circulacion', 'verificacion', 'garantia', 'arrendamiento', 'pedimento', 'calibracion', 'permiso',
  'licencia_manejo', 'certificacion', 'otro',
  'escritura', 'registro_publico', 'catastro', 'predial', 'constancias', 'avisos_ayuntamiento', 'avaluo', 'contrato_compraventa', 'hipoteca',
  'opinion_valor', 'licencia_funcionamiento', 'uso_suelo', 'pc_dictamen', 'pc_primeros_auxilios', 'medio_ambiente', 'fumigacion', 'residuos',
  'pipc', 'plano', 'licencia_construccion', 'terminacion_obra', 'seguro_danos',
  'revista_vehicular', 'tenencia', 'alta_placas'));
