-- ───────────── 0068 · Último uso de cada activo, tenencia opcional y costo de los documentos ─────────────
set lock_timeout = '8s';

-- A. Último uso: la fecha más reciente en que el activo se movió (asignación, traspaso, devolución), se escaneó,
--    se le registró kilometraje o se le cargó combustible. Va en su propia tabla para no tocar el registro del activo.
create table if not exists public.activo_uso (
  activo_id uuid primary key references public.activos(id) on delete cascade,
  ultimo_uso timestamptz not null
);
create index if not exists activo_uso_fecha_idx on public.activo_uso (ultimo_uso);
alter table public.activo_uso enable row level security;
drop policy if exists activo_uso_select on public.activo_uso;
create policy activo_uso_select on public.activo_uso for select to authenticated
  using (exists (select 1 from public.activos a where a.id = activo_uso.activo_id));
grant select on public.activo_uso to authenticated;
revoke all on public.activo_uso from anon;

create or replace function privado.tg_marcar_uso() returns trigger language plpgsql security definer set search_path = '' as $$
declare f timestamptz; j jsonb := to_jsonb(new);
begin
  if tg_table_name = 'movimiento_activos' then
    select m.fecha into f from public.movimientos m where m.id = new.movimiento_id;
  else
    f := coalesce((j ->> 'fecha')::timestamptz, (j ->> 'created_at')::timestamptz);
  end if;
  f := least(coalesce(f, now()), now() + interval '1 day');
  insert into public.activo_uso (activo_id, ultimo_uso) values ((j ->> 'activo_id')::uuid, f)
  on conflict (activo_id) do update set ultimo_uso = greatest(public.activo_uso.ultimo_uso, excluded.ultimo_uso);
  return new;
exception when others then return new; -- nunca frena el registro original
end $$;

do $$
declare t text;
begin
  foreach t in array array['movimiento_activos', 'escaneos', 'lecturas', 'cargas_combustible'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists marcar_uso on public.%I', t);
      execute format('create trigger marcar_uso after insert on public.%I for each row when (new.activo_id is not null) execute function privado.tg_marcar_uso()', t);
    end if;
  end loop;
end $$;

-- Lo que ya había
insert into public.activo_uso (activo_id, ultimo_uso)
select activo_id, max(f) from (
  select ma.activo_id, m.fecha as f from public.movimiento_activos ma join public.movimientos m on m.id = ma.movimiento_id
  union all select e.activo_id, e.created_at from public.escaneos e
  union all select l.activo_id, l.fecha from public.lecturas l where l.activo_id is not null
  union all select c.activo_id, c.fecha from public.cargas_combustible c where c.activo_id is not null
) x where activo_id is not null and exists (select 1 from public.activos a where a.id = x.activo_id)
group by activo_id
on conflict (activo_id) do update set ultimo_uso = greatest(public.activo_uso.ultimo_uso, excluded.ultimo_uso);

-- v_activos con el último uso al final (las demás columnas quedan igual)
create or replace view public.v_activos with (security_invoker = true) as
 SELECT a.id, a.codigo, a.qr, a.descripcion, a.serie, a.numero_economico, a.estatus, a.valor_referencia, a.fecha_alta, a.foto_principal, a.updated_at,
    a.empresa_id, e.nombre AS empresa, a.categoria_id, c.nombre AS categoria, c.es_vehiculo, a.marca_id, m.nombre AS marca, a.modelo_id, mo.nombre AS modelo,
    a.ubicacion_id, u.nombre AS ubicacion, u.tipo AS ubicacion_tipo, a.responsable_id,
    TRIM(BOTH FROM (COALESCE(emp.nombres, ''::text) || ' '::text) || COALESCE(emp.apellidos, ''::text)) AS responsable,
    v.placa, mo.foto_path AS modelo_foto, emp.puesto AS responsable_puesto,
    a.rfid_epc, a.posicion_id, p.codigo AS posicion, c.clase_abc, a.montado_en, a.garantia_hasta, a.garantia_proveedor, a.reservable, a.nfc_uid,
    uu.ultimo_uso
   FROM activos a
     JOIN empresas e ON e.id = a.empresa_id
     JOIN categorias c ON c.id = a.categoria_id
     LEFT JOIN marcas m ON m.id = a.marca_id
     LEFT JOIN modelos mo ON mo.id = a.modelo_id
     LEFT JOIN ubicaciones u ON u.id = a.ubicacion_id
     LEFT JOIN empleados emp ON emp.id = a.responsable_id
     LEFT JOIN activo_vehiculo v ON v.activo_id = a.id
     LEFT JOIN posiciones p ON p.id = a.posicion_id
     LEFT JOIN activo_uso uu ON uu.activo_id = a.id;

-- B. La tenencia deja de ser obligatoria en el expediente de los vehículos (se puede seguir registrando)
insert into privado.ajustes (clave, valor) values ('docs_vehiculo', 'factura,poliza_seguro,tarjeta_circulacion,revista_vehicular')
on conflict (clave) do update set valor = excluded.valor, updated_at = now();

-- C. Costo de cada documento (póliza, revista, placas, tenencia, verificación…) para reportes de gasto
alter table public.documentos add column if not exists costo numeric(14,2) check (costo is null or costo >= 0);

select 'CHK|ok · ' || (select count(*) from public.activo_uso) || ' activos con uso · docs ' || privado.ajuste('docs_vehiculo')
  || ' · costo ' || (select count(*) from information_schema.columns where table_name = 'documentos' and column_name = 'costo') as resultado;
