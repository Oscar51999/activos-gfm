-- ───────────── 0038 · Órdenes de compra y comprobaciones dentro del ERP + propuestas de alta ─────────────
-- Las apps de Órdenes de Compra y de Comprobaciones siguen funcionando igual (formularios, paneles, ligas y correos).
-- El ERP solo las LEE cada 10 minutos y, a quien tenga permiso, le deja autorizar o rechazar; la decisión se manda
-- a la app de origen, que la guarda y avisa como siempre. Nunca se copian CLABE, cuentas, tarjetas ni correos.
-- Cuando una orden con equipo se recibe, el ERP PROPONE darlo de alta; nada se crea sin que alguien lo revise y apruebe.

-- ═════════════ A. Permisos por persona ═════════════
-- oc_ver, oc_autorizar, comp_ver, comp_autorizar (el administrador tiene todo)
alter table public.perfiles add column if not exists compras text[] not null default '{}';

create or replace function privado.tg_proteger_perfil()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not privado.es_admin() then
    if new.rol is distinct from old.rol or new.activo is distinct from old.activo
       or new.todas_empresas is distinct from old.todas_empresas or new.empleado_id is distinct from old.empleado_id
       or new.avisos is distinct from old.avisos or new.avisos_correo is distinct from old.avisos_correo
       or new.compras is distinct from old.compras then
      raise exception 'Solo un administrador puede cambiar rol, acceso, empleado, avisos o permisos de compras';
    end if;
  end if;
  return new;
end $$;

create or replace function privado.compras_puede(p text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select activo and (rol = 'admin' or p = any (compras)) from public.perfiles where id = auth.uid()), false)
$$;
revoke all on function privado.compras_puede(text) from public, anon;
grant execute on function privado.compras_puede(text) to authenticated;

-- Llave compartida con las dos apps (se guarda cifrada en Vault; solo el administrador principal la puede ver para pegarla en las apps)
do $$
declare k text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  begin
    if not exists (select 1 from vault.secrets where name = 'enlace_apps_compras') then
      perform vault.create_secret(k, 'enlace_apps_compras', 'Llave del ERP para leer y autorizar en Órdenes de Compra y Comprobaciones');
    end if;
  exception when others then
    insert into privado.secretos (clave, valor) values ('enlace_apps_compras', k) on conflict (clave) do nothing;
  end;
end $$;

create or replace function privado.llave_compras() returns text language plpgsql stable security definer set search_path = '' as $$
declare k text;
begin
  begin select decrypted_secret into k from vault.decrypted_secrets where name = 'enlace_apps_compras' limit 1;
  exception when others then k := null; end;
  if k is null then select valor into k from privado.secretos where clave = 'enlace_apps_compras'; end if;
  return k;
end $$;
revoke all on function privado.llave_compras() from public, anon, authenticated;

insert into privado.ajustes (clave, valor) values
  ('oc_url', 'https://script.google.com/macros/s/AKfycbwZBvtbE9fwV-K5e-_vNSZETv1OfOUlzj5irMwm0mjRgyW-XOZLv3ia27uew-uCptkOVA/exec'),
  ('comp_url', 'https://script.google.com/macros/s/AKfycbxExFJ6u-Hiwju3MHSQTFSa8byRRdY3WudzzJ2gsDdbs3q0iQ8xb92-R-WIueEf6s0dZQ/exec')
on conflict (clave) do update set valor = excluded.valor;

-- ═════════════ B. Datos que se leen de las apps ═════════════
create table if not exists public.compras_oc (
  folio text primary key,
  estado text not null,
  fecha date, fecha_alta timestamptz, actualizado timestamptz,
  empresa_txt text, empresa_id uuid references public.empresas(id) on delete set null,
  cc text, frente text, estimacion text, tipo_oc text, req_folio text,
  solicitante text, autoriza text, proveedor text, servicio text,
  emite_factura text, forma_pago text, metodo_pago text, dias_credito text, fecha_pago_estimada text,
  moneda text, tipo_cambio numeric,
  importe numeric(16,2), subtotal numeric(16,2), iva numeric(16,2), ret_isr numeric(16,2), ret_iva numeric(16,2), total numeric(16,2), total_mxn numeric(16,2),
  observaciones text, comentario_admin text, factura_ref text, fecha_pago text, pdf_url text,
  autorizado_por text, fecha_autorizacion text, comentario_autorizacion text,
  items jsonb not null default '[]', historial jsonb not null default '[]',
  sincronizado_at timestamptz not null default now()
);
create index if not exists compras_oc_estado on public.compras_oc (estado);
create index if not exists compras_oc_empresa on public.compras_oc (empresa_id);
create index if not exists compras_oc_fecha on public.compras_oc (fecha_alta desc);

-- Comprobaciones de gastos y solicitudes de recurso (tipo = 'comprobacion' | 'solicitud')
create table if not exists public.compras_gastos (
  folio text primary key,
  tipo text not null check (tipo in ('comprobacion', 'solicitud')),
  estado text not null,
  fecha_registro timestamptz, fecha_actualizacion timestamptz, fecha_solicitud date,
  empresa_txt text, empresa_id uuid references public.empresas(id) on delete set null,
  solicitante text, autoriza text, centro_costos text, semana text, tipo_comprobacion text, metodo_pago text,
  monto_solicitado numeric(16,2), monto_comprobado numeric(16,2), diferencia numeric(16,2), num_comprobantes int,
  observaciones text, motivo text, comentarios_admin text, folio_relacionado text, actualizado_por text, pdf_url text,
  partidas jsonb not null default '[]',
  sincronizado_at timestamptz not null default now()
);
create index if not exists compras_gastos_estado on public.compras_gastos (tipo, estado);
create index if not exists compras_gastos_empresa on public.compras_gastos (empresa_id);

alter table public.compras_oc enable row level security;
alter table public.compras_gastos enable row level security;
drop policy if exists compras_oc_select on public.compras_oc;
create policy compras_oc_select on public.compras_oc for select to authenticated
  using ((privado.compras_puede('oc_ver') or privado.compras_puede('oc_autorizar')) and (empresa_id is null or privado.tiene_empresa(empresa_id)));
drop policy if exists compras_gastos_select on public.compras_gastos;
create policy compras_gastos_select on public.compras_gastos for select to authenticated
  using ((privado.compras_puede('comp_ver') or privado.compras_puede('comp_autorizar')) and (empresa_id is null or privado.tiene_empresa(empresa_id)));
revoke insert, update, delete on public.compras_oc, public.compras_gastos from authenticated, anon;
revoke select on public.compras_oc, public.compras_gastos from anon;
grant select on public.compras_oc, public.compras_gastos to authenticated;

-- Decisiones tomadas desde el ERP, en camino a la app de origen
create table if not exists public.compras_decisiones (
  id uuid primary key default gen_random_uuid(),
  sistema text not null check (sistema in ('oc', 'comprobacion', 'solicitud')),
  folio text not null,
  decision text not null,
  comentario text,
  usuario uuid references auth.users(id) on delete set null default auth.uid(),
  nombre text,
  req bigint,
  estado text not null default 'enviando' check (estado in ('enviando', 'hecho', 'error')),
  respuesta text,
  created_at timestamptz not null default now(),
  resuelto_at timestamptz
);
create index if not exists compras_decisiones_folio on public.compras_decisiones (sistema, folio, created_at desc);
create index if not exists compras_decisiones_usuario on public.compras_decisiones (usuario);
alter table public.compras_decisiones enable row level security;
drop policy if exists compras_decisiones_select on public.compras_decisiones;
create policy compras_decisiones_select on public.compras_decisiones for select to authenticated
  using (privado.compras_puede(case when sistema = 'oc' then 'oc_ver' else 'comp_ver' end)
      or privado.compras_puede(case when sistema = 'oc' then 'oc_autorizar' else 'comp_autorizar' end));
revoke insert, update, delete on public.compras_decisiones from authenticated, anon;
grant select on public.compras_decisiones to authenticated;

-- ═════════════ C. Propuestas de alta (de la compra al activo) ═════════════
create table if not exists public.propuestas_alta (
  id uuid primary key default gen_random_uuid(),
  oc_folio text not null references public.compras_oc(folio) on delete cascade,
  linea int not null,
  descripcion text not null,
  cantidad int not null default 1 check (cantidad between 1 and 200),
  unidad text,
  tipo text not null,                       -- computo, vehiculo, maquinaria, herramienta, mobiliario, topografia
  empresa_id uuid references public.empresas(id) on delete set null,
  categoria_id uuid references public.categorias(id) on delete set null,
  proveedor text, factura text, cc text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'descartada')),
  activos uuid[] not null default '{}',
  decidido_por uuid references auth.users(id) on delete set null,
  decidido_at timestamptz,
  motivo text,
  created_at timestamptz not null default now(),
  unique (oc_folio, linea)
);
create index if not exists propuestas_alta_estado on public.propuestas_alta (estado);
create index if not exists propuestas_alta_empresa on public.propuestas_alta (empresa_id);
create index if not exists propuestas_alta_categoria on public.propuestas_alta (categoria_id);
create index if not exists propuestas_alta_decidido on public.propuestas_alta (decidido_por);
alter table public.propuestas_alta enable row level security;
drop policy if exists propuestas_select on public.propuestas_alta;
create policy propuestas_select on public.propuestas_alta for select to authenticated
  using (privado.puede_editar() and (empresa_id is null or privado.tiene_empresa(empresa_id)));
revoke insert, update, delete on public.propuestas_alta from authenticated, anon;
grant select on public.propuestas_alta to authenticated;

-- ¿Qué tipo de equipo es esta partida? (null = no es equipo: material, servicio, renta, consumible…)
create or replace function privado.tipo_equipo(p text) returns text language plpgsql immutable set search_path = '' as $$
declare t text := lower(coalesce(p, ''));
begin
  t := translate(t, 'áéíóúü', 'aeiouu');
  if t ~ '(renta|arrendamiento|servicio|mantenimiento|reparacion|instalacion|flete|mano de obra|refaccion|consumible|toner|cartucho|papel|licencia|suscripcion|poliza|garantia extendida|combustible|diesel|gasolina)' then return null; end if;
  if t ~ '(laptop|computadora|notebook|\mpc\M|desktop|monitor|pantalla|impresora|multifuncional|plotter|escaner|tablet|ipad|celular|smartphone|telefono|servidor|\mnas\M|switch|router|access point|firewall|\mups\M|no ?break|proyector|camara|dvr|nvr|disco duro externo|lector rfid|checador)' then return 'computo'; end if;
  if t ~ '(estacion total|teodolito|\mgps\M|\mgnss\M|nivel automatico|nivel optico|nivel laser|\mdron|prisma|colectora)' then return 'topografia'; end if;
  if t ~ '(camioneta|pick ?up|automovil|\mauto\M|vehiculo|camion|tractocamion|motocicleta|\mmoto\M|remolque|plataforma|pipa|volteo|redilas)' then return 'vehiculo'; end if;
  if t ~ '(retroexcavadora|excavadora|minicargador|cargador frontal|motoconformadora|compactador|rodillo|vibrocompactador|bulldozer|tractor|grua|montacargas|generador|planta de luz|planta electrica|compresor|revolvedora|bomba|soldadora|torre de iluminacion|bailarina|apisonador|cortadora de concreto|allanadora)' then return 'maquinaria'; end if;
  if t ~ '(taladro|rotomartillo|esmeril|pulidora|sierra|caladora|atornillador|demoledor|martillo|llave de impacto|pistola de calor|hidrolavadora|andamio|escalera|herramienta|multimetro|detector)' then return 'herramienta'; end if;
  if t ~ '(escritorio|silla|archivero|librero|anaquel|locker|mesa|sillon|sofa|mueble|gabinete|refrigerador|frigobar|microondas|aire acondicionado|minisplit|cafetera|pizarron)' then return 'mobiliario'; end if;
  return null;
end $$;

-- Categoría del catálogo que más se parece al tipo (la puede cambiar quien aprueba)
create or replace function privado.categoria_para(p_tipo text, p_desc text) returns uuid language sql stable security definer set search_path = '' as $$
  select c.id from public.categorias c
   where c.activo and (
     (p_tipo = 'vehiculo' and c.es_vehiculo)
     or lower(translate(c.nombre, 'ÁÉÍÓÚáéíóú', 'AEIOUaeiou')) ~ case p_tipo
          when 'computo' then '(comput|laptop|equipo de computo|electronic|tecnolog|telefon|impresora)'
          when 'topografia' then '(topograf)'
          when 'maquinaria' then '(maquinaria|equipo pesado|generador|planta)'
          when 'herramienta' then '(herramienta)'
          when 'mobiliario' then '(mobiliario|mueble|oficina)'
          else '^$' end)
   order by (lower(c.nombre) like '%' || split_part(lower(coalesce(p_desc, '')), ' ', 1) || '%') desc, c.padre_id is null desc, c.nombre
   limit 1
$$;

create or replace function privado.empresa_de_texto(p text) returns uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.empresas e
   where coalesce(btrim(p), '') <> '' and (upper(e.nombre) = upper(btrim(p)) or upper(coalesce(e.nombre_corto, '')) = upper(btrim(p))
      or upper(btrim(p)) like '%' || upper(coalesce(nullif(e.nombre_corto, ''), e.nombre)) || '%')
   order by (upper(e.nombre) = upper(btrim(p))) desc, length(e.nombre) desc limit 1
$$;

-- Al recibirse una orden, por cada partida que sea equipo se deja una propuesta (una sola vez por partida)
create or replace function privado.proponer_altas(p_folio text) returns int language plpgsql security definer set search_path = '' as $$
declare o public.compras_oc; it jsonb; i int := 0; n int := 0; tp text; cant numeric;
begin
  select * into o from public.compras_oc where folio = p_folio;
  if o.folio is null or o.estado not in ('recibida', 'facturada', 'pagada') then return 0; end if;
  for it in select * from jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]'::jsonb end) loop
    i := i + 1;
    tp := privado.tipo_equipo(it->>'descripcion');
    continue when tp is null;
    cant := coalesce(nullif(regexp_replace(coalesce(it->>'cantidad', ''), '[^0-9.]', '', 'g'), '')::numeric, 1);
    continue when cant < 1 or cant > 200 or cant <> trunc(cant);   -- metros, litros o fracciones: no es equipo contable
    insert into public.propuestas_alta (oc_folio, linea, descripcion, cantidad, unidad, tipo, empresa_id, categoria_id, proveedor, factura, cc)
    values (o.folio, i, left(btrim(it->>'descripcion'), 300), cant::int, it->>'unidad', tp, o.empresa_id, privado.categoria_para(tp, it->>'descripcion'),
            o.proveedor, nullif(o.factura_ref, ''), o.cc)
    on conflict (oc_folio, linea) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ═════════════ D. Sincronización (cada 10 min y con el botón "Actualizar") ═════════════
create or replace function privado.num(t text) returns numeric language plpgsql immutable as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  return regexp_replace(t, '[^0-9.\-]', '', 'g')::numeric;
exception when others then return null;
end $$;

create or replace function privado.compras_procesar_oc(j jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare t jsonb; n int := 0;
begin
  for t in select * from jsonb_array_elements(coalesce(j->'items', '[]'::jsonb)) loop
    continue when coalesce(t->>'folio', '') = '';
    insert into public.compras_oc as x (folio, estado, fecha, fecha_alta, actualizado, empresa_txt, empresa_id, cc, frente, estimacion, tipo_oc, req_folio,
      solicitante, autoriza, proveedor, servicio, emite_factura, forma_pago, metodo_pago, dias_credito, fecha_pago_estimada, moneda, tipo_cambio,
      importe, subtotal, iva, ret_isr, ret_iva, total, total_mxn, observaciones, comentario_admin, factura_ref, fecha_pago, pdf_url,
      autorizado_por, fecha_autorizacion, comentario_autorizacion, items, historial, sincronizado_at)
    values (t->>'folio', coalesce(nullif(t->>'estado', ''), 'por_autorizar'), privado.a_fecha(t->>'fecha')::date, privado.a_fecha(t->>'fechaAlta'), privado.a_fecha(t->>'updatedAt'),
      t->>'empresa', privado.empresa_de_texto(t->>'empresa'), t->>'cc', t->>'frente', t->>'estimacion', t->>'tipoOC', t->>'reqFolio',
      t->>'solicitante', t->>'autoriza', t->>'provNombre', t->>'servicio', t->>'emiteFactura', t->>'formaPago', t->>'metodoPago', t->>'diasCredito', t->>'fechaPagoEstimada',
      t->>'moneda', privado.num(t->>'tipoCambio'), privado.num(t->>'importe'), privado.num(t->>'subtotal'), privado.num(t->>'iva'), privado.num(t->>'retIsr'), privado.num(t->>'retIva'),
      privado.num(t->>'total'), privado.num(t->>'totalMXN'), t->>'observaciones', t->>'comentarioAdmin', t->>'facturaRef', t->>'fechaPago', nullif(t->>'pdfUrl', ''),
      t->>'autorizadoPor', t->>'fechaAutorizacion', t->>'comentarioAutorizacion',
      case when jsonb_typeof(t->'items') = 'array' then t->'items' else '[]'::jsonb end,
      case when jsonb_typeof(t->'historial') = 'array' then t->'historial' else '[]'::jsonb end, now())
    on conflict (folio) do update set estado = excluded.estado, fecha = excluded.fecha, fecha_alta = excluded.fecha_alta, actualizado = excluded.actualizado,
      empresa_txt = excluded.empresa_txt, empresa_id = excluded.empresa_id, cc = excluded.cc, frente = excluded.frente, estimacion = excluded.estimacion, tipo_oc = excluded.tipo_oc,
      req_folio = excluded.req_folio, solicitante = excluded.solicitante, autoriza = excluded.autoriza, proveedor = excluded.proveedor, servicio = excluded.servicio,
      emite_factura = excluded.emite_factura, forma_pago = excluded.forma_pago, metodo_pago = excluded.metodo_pago, dias_credito = excluded.dias_credito,
      fecha_pago_estimada = excluded.fecha_pago_estimada, moneda = excluded.moneda, tipo_cambio = excluded.tipo_cambio, importe = excluded.importe, subtotal = excluded.subtotal,
      iva = excluded.iva, ret_isr = excluded.ret_isr, ret_iva = excluded.ret_iva, total = excluded.total, total_mxn = excluded.total_mxn, observaciones = excluded.observaciones,
      comentario_admin = excluded.comentario_admin, factura_ref = excluded.factura_ref, fecha_pago = excluded.fecha_pago, pdf_url = excluded.pdf_url,
      autorizado_por = excluded.autorizado_por, fecha_autorizacion = excluded.fecha_autorizacion, comentario_autorizacion = excluded.comentario_autorizacion,
      items = excluded.items, historial = excluded.historial, sincronizado_at = now();
    if t->>'estado' in ('recibida', 'facturada', 'pagada') then perform privado.proponer_altas(t->>'folio'); end if;
    n := n + 1;
  end loop;
  -- órdenes borradas de la hoja: se quitan aquí (si tienen propuestas aprobadas se conservan)
  delete from public.compras_oc c where c.folio not in (select x->>'folio' from jsonb_array_elements(coalesce(j->'items', '[]'::jsonb)) x where x->>'folio' is not null)
    and not exists (select 1 from public.propuestas_alta p where p.oc_folio = c.folio and p.estado = 'aprobada');
  return n;
end $$;

create or replace function privado.compras_procesar_gastos(j jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare t jsonb; n int := 0; tp text; lista jsonb;
begin
  for tp, lista in select 'comprobacion', coalesce(j->'items', '[]'::jsonb) union all select 'solicitud', coalesce(j->'solicitudes', '[]'::jsonb) loop
    for t in select * from jsonb_array_elements(lista) loop
      continue when coalesce(t->>'folio', '') = '';
      insert into public.compras_gastos as x (folio, tipo, estado, fecha_registro, fecha_actualizacion, fecha_solicitud, empresa_txt, empresa_id, solicitante, autoriza,
        centro_costos, semana, tipo_comprobacion, metodo_pago, monto_solicitado, monto_comprobado, diferencia, num_comprobantes, observaciones, motivo, comentarios_admin,
        folio_relacionado, actualizado_por, pdf_url, partidas, sincronizado_at)
      values (t->>'folio', tp, coalesce(nullif(t->>'estado', ''), case tp when 'solicitud' then 'pendiente' else 'recibida' end),
        privado.a_fecha(t->>'fechaRegistro'), privado.a_fecha(t->>'fechaActualizacion'), privado.a_fecha(t->>'fechaSolicitud')::date,
        t->>'empresa', privado.empresa_de_texto(t->>'empresa'), t->>'solicitante', t->>'autoriza', t->>'centroCostos', t->>'semana', t->>'tipoComprobacion', t->>'metodoPago',
        privado.num(t->>'montoSolicitado'), privado.num(t->>'montoComprobado'), privado.num(t->>'diferencia'), privado.num(t->>'numComprobantes')::int,
        t->>'observaciones', t->>'motivo', t->>'comentariosAdmin', coalesce(nullif(t->>'folioSolicitud', ''), t->>'folioComprobacion'), t->>'actualizadoPor', nullif(t->>'pdfUrl', ''),
        case when jsonb_typeof(t->'items') = 'array' then t->'items' else '[]'::jsonb end, now())
      on conflict (folio) do update set tipo = excluded.tipo, estado = excluded.estado, fecha_registro = excluded.fecha_registro, fecha_actualizacion = excluded.fecha_actualizacion,
        fecha_solicitud = excluded.fecha_solicitud, empresa_txt = excluded.empresa_txt, empresa_id = excluded.empresa_id, solicitante = excluded.solicitante, autoriza = excluded.autoriza,
        centro_costos = excluded.centro_costos, semana = excluded.semana, tipo_comprobacion = excluded.tipo_comprobacion, metodo_pago = excluded.metodo_pago,
        monto_solicitado = excluded.monto_solicitado, monto_comprobado = excluded.monto_comprobado, diferencia = excluded.diferencia, num_comprobantes = excluded.num_comprobantes,
        observaciones = excluded.observaciones, motivo = excluded.motivo, comentarios_admin = excluded.comentarios_admin, folio_relacionado = excluded.folio_relacionado,
        actualizado_por = excluded.actualizado_por, pdf_url = excluded.pdf_url, partidas = excluded.partidas, sincronizado_at = now();
      n := n + 1;
    end loop;
  end loop;
  delete from public.compras_gastos g where g.folio not in (
    select x->>'folio' from jsonb_array_elements(coalesce(j->'items', '[]'::jsonb) || coalesce(j->'solicitudes', '[]'::jsonb)) x where x->>'folio' is not null);
  return n;
end $$;

-- Lee las respuestas que ya llegaron y pide las siguientes
create or replace function privado.compras_sync() returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text := privado.llave_compras(); resp record; j jsonb; d record; r jsonb := '{}'::jsonb; v_req bigint; sis text; u text;
begin
  -- 1) decisiones enviadas: ¿qué contestó la app?
  for d in select * from public.compras_decisiones where estado = 'enviando' and req is not null loop
    select status_code, content, error_msg into resp from net._http_response where id = d.req;
    if resp is null then
      if d.created_at < now() - interval '10 minutes' then update public.compras_decisiones set estado = 'error', respuesta = 'Sin respuesta de la app', resuelto_at = now() where id = d.id; end if;
      continue;
    end if;
    begin j := resp.content::jsonb; exception when others then j := null; end;
    if resp.status_code = 200 and j is not null and (j->>'ok')::boolean then
      update public.compras_decisiones set estado = 'hecho', respuesta = coalesce(j->>'estado', 'ok'), resuelto_at = now() where id = d.id;
      -- se refleja ya en el ERP (la siguiente lectura lo confirma)
      if d.sistema = 'oc' then
        update public.compras_oc set estado = coalesce(j->>'estado', case d.decision when 'autorizar' then 'autorizada' else 'rechazada' end),
          autorizado_por = d.nombre, comentario_autorizacion = d.comentario where folio = d.folio;
      else
        update public.compras_gastos set estado = d.decision, comentarios_admin = coalesce(d.comentario, comentarios_admin), actualizado_por = 'ERP · ' || coalesce(d.nombre, '')
         where folio = d.folio and tipo = d.sistema;
      end if;
    else
      update public.compras_decisiones set estado = 'error', resuelto_at = now(),
        respuesta = left(coalesce(j->>'error', j->>'message', resp.error_msg, 'HTTP ' || resp.status_code), 200) where id = d.id;
    end if;
  end loop;

  -- 2) listas que se pidieron la vez anterior
  foreach sis in array array['oc', 'comp'] loop
    v_req := nullif(privado.ajuste(sis || '_req'), '')::bigint;
    if v_req is not null then
      select status_code, content into resp from net._http_response where id = v_req;
      if resp.status_code = 200 then
        begin j := resp.content::jsonb; exception when others then j := null; end;
        if j is not null and (j->>'ok')::boolean then
          perform privado.poner_ajuste(sis || '_ultimo', now()::text || ' · ' ||
            case sis when 'oc' then privado.compras_procesar_oc(j) else privado.compras_procesar_gastos(j) end || ' registro(s)');
        elsif j is not null then
          perform privado.poner_ajuste(sis || '_ultimo', now()::text || ' · la app respondió: ' || left(coalesce(j->>'error', '?'), 80));
        end if;
      end if;
    end if;
    u := privado.ajuste(sis || '_url');
    if k is not null and u like 'https://script.google.com/%' then
      perform privado.poner_ajuste(sis || '_req', net.http_post(url := u, body := jsonb_build_object('accion', 'erp_list', 'token', k), timeout_milliseconds := 60000)::text);
    end if;
    r := r || jsonb_build_object(sis, privado.ajuste(sis || '_ultimo'));
  end loop;
  return r;
exception when others then
  perform privado.poner_ajuste('oc_ultimo', now()::text || ' · error: ' || left(sqlerrm, 120));
  return jsonb_build_object('error', sqlerrm);
end $$;
revoke all on function privado.compras_sync() from public, anon, authenticated;

create or replace function public.compras_sincronizar() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not (privado.compras_puede('oc_ver') or privado.compras_puede('oc_autorizar') or privado.compras_puede('comp_ver') or privado.compras_puede('comp_autorizar') or privado.puede_editar()) then
    raise exception 'Sin permiso';
  end if;
  return privado.compras_sync();
end $$;
revoke execute on function public.compras_sincronizar() from public, anon;
grant execute on function public.compras_sincronizar() to authenticated;

-- ═════════════ E. Autorizar o rechazar desde el ERP ═════════════
create or replace function public.compras_decidir(p_sistema text, p_folio text, p_decision text, p_comentario text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare k text := privado.llave_compras(); u text; est text; nom text; body jsonb; v_id uuid; com text := nullif(btrim(coalesce(p_comentario, '')), '');
begin
  if p_sistema = 'oc' then
    if not privado.compras_puede('oc_autorizar') then raise exception 'No tienes permiso para autorizar órdenes de compra'; end if;
    if p_decision not in ('autorizar', 'rechazar') then raise exception 'Decisión inválida'; end if;
    select estado into est from public.compras_oc where folio = p_folio;
    if est is null then raise exception 'No existe la orden %', p_folio; end if;
    if est <> 'por_autorizar' then raise exception 'La orden % ya no está por autorizar', p_folio; end if;
    u := privado.ajuste('oc_url');
  elsif p_sistema in ('comprobacion', 'solicitud') then
    if not privado.compras_puede('comp_autorizar') then raise exception 'No tienes permiso para autorizar comprobaciones'; end if;
    select estado into est from public.compras_gastos where folio = p_folio and tipo = p_sistema;
    if est is null then raise exception 'No existe el folio %', p_folio; end if;
    if p_sistema = 'comprobacion' and (p_decision not in ('revision', 'aprobada', 'rechazada') or est not in ('recibida', 'revision')) then raise exception 'Esta comprobación ya no se puede decidir aquí'; end if;
    if p_sistema = 'solicitud' and (p_decision not in ('autorizada', 'rechazada') or est <> 'pendiente') then raise exception 'Esta solicitud ya no se puede decidir aquí'; end if;
    u := privado.ajuste('comp_url');
  else raise exception 'Sistema inválido';
  end if;
  if p_decision in ('rechazar', 'rechazada') and com is null then raise exception 'Escribe el motivo del rechazo'; end if;
  if exists (select 1 from public.compras_decisiones where sistema = p_sistema and folio = p_folio and estado = 'enviando' and created_at > now() - interval '10 minutes') then
    raise exception 'Ya hay una decisión en camino para %', p_folio;
  end if;
  if k is null or u is null then raise exception 'Falta conectar la app (pide al administrador que pegue la llave de enlace)'; end if;
  select pf.nombre into nom from public.perfiles pf where pf.id = auth.uid();
  body := case p_sistema
    when 'oc' then jsonb_build_object('accion', 'erp_decidir', 'token', k, 'folio', p_folio, 'decision', p_decision, 'comentario', coalesce(com, ''), 'nombre', nom)
    else jsonb_build_object('accion', 'erp_estado', 'token', k, 'tipo', p_sistema, 'folio', p_folio, 'estado', p_decision, 'comentario', com, 'nombre', nom) end;
  insert into public.compras_decisiones (sistema, folio, decision, comentario, nombre, req)
  values (p_sistema, p_folio, p_decision, com, nom, net.http_post(url := u, body := body, timeout_milliseconds := 60000))
  returning compras_decisiones.id into v_id;
  insert into public.bitacora (tabla, registro_id, accion, despues)
  values (case when p_sistema = 'oc' then 'compras_oc' else 'compras_gastos' end, auth.uid(), 'DECISION',
          jsonb_build_object('folio', p_folio, 'decision', p_decision, 'comentario', com));
  return v_id;
end $$;
revoke execute on function public.compras_decidir(text, text, text, text) from public, anon;
grant execute on function public.compras_decidir(text, text, text, text) to authenticated;

-- ═════════════ F. Aprobar o descartar una propuesta de alta ═════════════
create or replace function public.propuesta_aprobar(p_id uuid, p_datos jsonb) returns uuid[] language plpgsql security definer set search_path = '' as $$
declare p public.propuestas_alta; ids uuid[] := '{}'; nid uuid; i int; n int; series text[]; emp uuid; cat uuid; ub uuid; des text;
begin
  if not privado.puede_editar() then raise exception 'Sin permiso'; end if;
  select * into p from public.propuestas_alta where id = p_id for update;
  if p.id is null then raise exception 'No existe la propuesta'; end if;
  if p.estado <> 'pendiente' then raise exception 'Esta propuesta ya fue %', p.estado; end if;
  emp := coalesce(nullif(p_datos->>'empresa_id', '')::uuid, p.empresa_id);
  cat := coalesce(nullif(p_datos->>'categoria_id', '')::uuid, p.categoria_id);
  ub := nullif(p_datos->>'ubicacion_id', '')::uuid;
  des := coalesce(nullif(btrim(p_datos->>'descripcion'), ''), p.descripcion);
  n := least(greatest(coalesce((p_datos->>'cantidad')::int, p.cantidad), 1), 200);
  if emp is null then raise exception 'Elige la empresa'; end if;
  if cat is null then raise exception 'Elige la categoría'; end if;
  if not privado.tiene_empresa(emp) then raise exception 'No tienes acceso a esa empresa'; end if;
  series := array(select btrim(x) from jsonb_array_elements_text(coalesce(p_datos->'series', '[]'::jsonb)) x);
  for i in 1..n loop
    -- queda disponible: la entrega a una persona se hace con su resguardo firmado, como siempre
    insert into public.activos (empresa_id, categoria_id, descripcion, serie, ubicacion_id, estatus, notas, legacy_id)
    values (emp, cat, des, nullif(series[i], ''), ub, 'disponible'::public.estatus_activo,
            btrim(concat_ws(' · ', 'Alta desde la orden de compra ' || p.oc_folio, nullif(p.proveedor, ''), case when p.factura is not null then 'Factura ' || p.factura end, nullif(btrim(p_datos->>'notas'), ''))),
            'oc:' || p.oc_folio || ':' || p.linea || ':' || i)
    returning id into nid;
    ids := ids || nid;
  end loop;
  update public.propuestas_alta set estado = 'aprobada', activos = ids, decidido_por = auth.uid(), decidido_at = now(), empresa_id = emp, categoria_id = cat, descripcion = des, cantidad = n
   where id = p_id;
  return ids;
end $$;
revoke execute on function public.propuesta_aprobar(uuid, jsonb) from public, anon;
grant execute on function public.propuesta_aprobar(uuid, jsonb) to authenticated;

create or replace function public.propuesta_descartar(p_id uuid, p_motivo text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado.puede_editar() then raise exception 'Sin permiso'; end if;
  update public.propuestas_alta set estado = 'descartada', motivo = nullif(btrim(coalesce(p_motivo, '')), ''), decidido_por = auth.uid(), decidido_at = now()
   where id = p_id and estado = 'pendiente' and (empresa_id is null or privado.tiene_empresa(empresa_id));
  if not found then raise exception 'La propuesta ya no está pendiente'; end if;
end $$;
revoke execute on function public.propuesta_descartar(uuid, text) from public, anon;
grant execute on function public.propuesta_descartar(uuid, text) to authenticated;

-- ═════════════ G. Campana de notificaciones dentro del ERP ═════════════
create or replace function public.mis_notificaciones() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'oc_por_autorizar', case when privado.compras_puede('oc_autorizar') then (select count(*) from public.compras_oc o where o.estado = 'por_autorizar' and (o.empresa_id is null or privado.tiene_empresa(o.empresa_id) or privado.es_admin())) else 0 end,
    'comp_por_revisar', case when privado.compras_puede('comp_autorizar') then (select count(*) from public.compras_gastos g where g.tipo = 'comprobacion' and g.estado in ('recibida', 'revision') and (g.empresa_id is null or privado.tiene_empresa(g.empresa_id) or privado.es_admin())) else 0 end,
    'sol_pendientes', case when privado.compras_puede('comp_autorizar') then (select count(*) from public.compras_gastos g where g.tipo = 'solicitud' and g.estado = 'pendiente' and (g.empresa_id is null or privado.tiene_empresa(g.empresa_id) or privado.es_admin())) else 0 end,
    'propuestas', case when privado.puede_editar() then (select count(*) from public.propuestas_alta p where p.estado = 'pendiente' and (p.empresa_id is null or privado.tiene_empresa(p.empresa_id))) else 0 end,
    'decisiones_error', (select count(*) from public.compras_decisiones d where d.usuario = auth.uid() and d.estado = 'error' and d.resuelto_at > now() - interval '2 days')
  )
$$;
revoke execute on function public.mis_notificaciones() from public, anon;
grant execute on function public.mis_notificaciones() to authenticated;

-- Llave de enlace: solo el administrador principal, para pegarla en "Propiedades del script" de las dos apps
create or replace function public.compras_llave_enlace() returns text language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce((select es_super and activo from public.perfiles where id = auth.uid()), false) then raise exception 'Solo el administrador principal'; end if;
  insert into public.bitacora (tabla, registro_id, accion, despues) values ('compras_enlace', auth.uid(), 'VER_LLAVE', '{}'::jsonb);
  return privado.llave_compras();
end $$;
revoke execute on function public.compras_llave_enlace() from public, anon;
grant execute on function public.compras_llave_enlace() to authenticated;

create or replace function public.compras_estado_enlace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.es_admin() then raise exception 'Sin permiso'; end if;
  return jsonb_build_object('oc_url', privado.ajuste('oc_url'), 'comp_url', privado.ajuste('comp_url'),
    'oc_ultimo', privado.ajuste('oc_ultimo'), 'comp_ultimo', privado.ajuste('comp_ultimo'));
end $$;
revoke execute on function public.compras_estado_enlace() from public, anon;
grant execute on function public.compras_estado_enlace() to authenticated;

do $$ begin
  perform cron.unschedule('compras-sync');
exception when others then null; end $$;
select cron.schedule('compras-sync', '*/10 * * * *', 'select privado.compras_sync()');
