-- ───────────── 0041 · Requisiciones de compra dentro del ERP ─────────────
-- La app de Requisiciones (formulario, panel y correos) sigue igual; no se le cambió nada.
-- El ERP lee su lista cada 10 minutos (la misma que usa el panel) y, a quien tenga permiso, le deja
-- autorizar o rechazar; el cambio se guarda en la app igual que desde el panel.
-- No se copia el contacto del solicitante ni las imágenes (solo cuántas hay). Permisos: req_ver, req_autorizar.

insert into privado.ajustes (clave, valor) values
  ('req_url', 'https://script.google.com/macros/s/AKfycbzP6eJ7PI653CMcyfAkbgsCxY9qLWWD6kPQrLixoMwPEW8QZKr2ozyAm0ZAsmQ_tNPO/exec')
on conflict (clave) do update set valor = excluded.valor;

create table if not exists public.compras_requisiciones (
  folio text primary key,
  estado text not null,
  recibida timestamptz, fecha date,
  solicitante text, autoriza text,
  empresa_txt text, empresa_id uuid references public.empresas(id) on delete set null,
  cc text, obra text, oficina text, tipo text, categoria text, insumo text, presupuesto text,
  items jsonb not null default '[]',
  compras jsonb not null default '{}',
  viaje jsonb,
  fecha_cierre timestamptz,
  sincronizado_at timestamptz not null default now()
);
create index if not exists compras_requisiciones_estado on public.compras_requisiciones (estado);
create index if not exists compras_requisiciones_empresa on public.compras_requisiciones (empresa_id);
create index if not exists compras_requisiciones_recibida on public.compras_requisiciones (recibida desc);
alter table public.compras_requisiciones enable row level security;
drop policy if exists compras_requisiciones_select on public.compras_requisiciones;
create policy compras_requisiciones_select on public.compras_requisiciones for select to authenticated
  using ((privado.compras_puede('req_ver') or privado.compras_puede('req_autorizar')) and (empresa_id is null or privado.tiene_empresa(empresa_id)));
revoke all on public.compras_requisiciones from anon;
revoke insert, update, delete on public.compras_requisiciones from authenticated;
grant select on public.compras_requisiciones to authenticated;

alter table public.compras_decisiones drop constraint if exists compras_decisiones_sistema_check;
alter table public.compras_decisiones add constraint compras_decisiones_sistema_check check (sistema in ('oc', 'comprobacion', 'solicitud', 'incidencia', 'requisicion'));
drop policy if exists compras_decisiones_select on public.compras_decisiones;
create policy compras_decisiones_select on public.compras_decisiones for select to authenticated
  using (case sistema when 'oc' then privado.compras_puede('oc_ver') or privado.compras_puede('oc_autorizar')
                      when 'incidencia' then privado.compras_puede('rh_ver') or privado.compras_puede('rh_registrar')
                      when 'requisicion' then privado.compras_puede('req_ver') or privado.compras_puede('req_autorizar')
                      else privado.compras_puede('comp_ver') or privado.compras_puede('comp_autorizar') end);

create or replace function privado.req_procesar(j jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare t jsonb; n int := 0; ms numeric;
begin
  for t in select * from jsonb_array_elements(coalesce(j->'items', '[]'::jsonb)) loop
    continue when coalesce(t->>'id', '') = '';
    ms := privado.num(t->>'receivedAt');
    insert into public.compras_requisiciones as x (folio, estado, recibida, fecha, solicitante, autoriza, empresa_txt, empresa_id, cc, obra, oficina, tipo, categoria, insumo, presupuesto,
      items, compras, viaje, fecha_cierre, sincronizado_at)
    values (t->>'id', coalesce(nullif(t->>'estado', ''), 'pendiente'), case when ms > 0 then to_timestamp(ms / 1000) end, privado.a_fecha(t->>'fecha')::date,
      t->>'solicitante', t->>'autoriza', t->>'empresa', privado.empresa_de_texto(t->>'empresa'), t->>'cc', t->>'obra', t->>'oficina',
      case when t->>'tipo' = 'Normal' then 'Ordinaria' else t->>'tipo' end, t->'extra'->>'categoria', t->>'insumo', t->>'presupuesto',
      coalesce((select jsonb_agg((it.v - 'imagenesUrls' - 'imagenes') || jsonb_build_object('imagenes', coalesce(jsonb_array_length(case when jsonb_typeof(it.v->'imagenesUrls') = 'array' then it.v->'imagenesUrls' end), 0)))
                from jsonb_array_elements(case when jsonb_typeof(t->'items') = 'array' then t->'items' else '[]'::jsonb end) it(v)), '[]'::jsonb),
      case when jsonb_typeof(t->'compras') = 'object' then t->'compras' else '{}'::jsonb end,
      nullif((t->'extra') - 'categoria', '{}'::jsonb),
      case when privado.num(t->>'fechaCierre') > 0 then to_timestamp(privado.num(t->>'fechaCierre') / 1000) end, now())
    on conflict (folio) do update set estado = excluded.estado, recibida = excluded.recibida, fecha = excluded.fecha, solicitante = excluded.solicitante, autoriza = excluded.autoriza,
      empresa_txt = excluded.empresa_txt, empresa_id = excluded.empresa_id, cc = excluded.cc, obra = excluded.obra, oficina = excluded.oficina, tipo = excluded.tipo,
      categoria = excluded.categoria, insumo = excluded.insumo, presupuesto = excluded.presupuesto, items = excluded.items, compras = excluded.compras, viaje = excluded.viaje,
      fecha_cierre = excluded.fecha_cierre, sincronizado_at = now();
    n := n + 1;
  end loop;
  delete from public.compras_requisiciones q where q.folio not in (select x->>'id' from jsonb_array_elements(coalesce(j->'items', '[]'::jsonb)) x where x->>'id' is not null);
  return n;
end $$;
revoke all on function privado.req_procesar(jsonb) from public, anon, authenticated;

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
      elsif d.sistema = 'requisicion' then
        update public.compras_requisiciones set estado = d.decision, fecha_cierre = coalesce(fecha_cierre, now()) where folio = d.folio;
      elsif d.sistema = 'incidencia' then
        update public.rh_incidencias set estado = case d.decision when 'registrar' then 'registrada' else 'cancelada' end,
          rh_usuario = case when d.decision = 'registrar' then 'ERP · ' || coalesce(d.nombre, '') else rh_usuario end, rh_comentario = coalesce(d.comentario, rh_comentario) where folio = d.folio;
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
  foreach sis in array array['oc', 'comp', 'rh', 'req'] loop
    v_req := nullif(privado.ajuste(sis || '_req'), '')::bigint;
    if v_req is not null then
      select status_code, content into resp from net._http_response where id = v_req;
      if resp.status_code = 200 then
        begin j := resp.content::jsonb; exception when others then j := null; end;
        -- Requisiciones contesta la lista sola (un arreglo), sin llave
        if sis = 'req' and jsonb_typeof(j) = 'array' then j := jsonb_build_object('ok', true, 'items', j); end if;
        if j is not null and (j->>'ok')::boolean then
          perform privado.poner_ajuste(sis || '_ultimo', now()::text || ' · ' ||
            case sis when 'oc' then privado.compras_procesar_oc(j) when 'rh' then privado.rh_procesar(j) when 'req' then privado.req_procesar(j) else privado.compras_procesar_gastos(j) end || ' registro(s)');
        elsif j is not null then
          perform privado.poner_ajuste(sis || '_ultimo', now()::text || ' · la app respondió: ' || left(coalesce(j->>'error', '?'), 80));
        end if;
      end if;
    end if;
    u := privado.ajuste(sis || '_url');
    if sis = 'req' and u like 'https://script.google.com/%' then
      perform privado.poner_ajuste('req_req', net.http_get(url := u || '?action=list', timeout_milliseconds := 60000)::text);
    elsif k is not null and u like 'https://script.google.com/%' then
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
  if not (privado.compras_puede('oc_ver') or privado.compras_puede('oc_autorizar') or privado.compras_puede('comp_ver') or privado.compras_puede('comp_autorizar') or privado.compras_puede('rh_ver') or privado.compras_puede('rh_registrar') or privado.compras_puede('req_ver') or privado.compras_puede('req_autorizar') or privado.puede_editar()) then
    raise exception 'Sin permiso';
  end if;
  return privado.compras_sync();
end $$;
revoke execute on function public.compras_sincronizar() from public, anon;
grant execute on function public.compras_sincronizar() to authenticated;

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
  elsif p_sistema = 'requisicion' then
    if not privado.compras_puede('req_autorizar') then raise exception 'No tienes permiso para autorizar requisiciones'; end if;
    select estado into est from public.compras_requisiciones where folio = p_folio;
    if est is null then raise exception 'No existe la requisición %', p_folio; end if;
    if p_decision not in ('autorizada', 'rechazada', 'pendiente') or p_decision = est then raise exception 'Decisión inválida'; end if;
    u := privado.ajuste('req_url');
  elsif p_sistema = 'incidencia' then
    if not privado.compras_puede('rh_registrar') then raise exception 'No tienes permiso para registrar incidencias'; end if;
    select estado into est from public.rh_incidencias where folio = p_folio;
    if est is null then raise exception 'No existe el folio %', p_folio; end if;
    if p_decision = 'registrar' and est <> 'autorizada_jefe' then raise exception 'Solo se registran las autorizadas por el jefe directo'; end if;
    if p_decision = 'cancelar' and est in ('cancelada') then raise exception 'Ya está cancelada'; end if;
    if p_decision not in ('registrar', 'cancelar') then raise exception 'Decisión inválida'; end if;
    if p_decision = 'cancelar' and com is null then raise exception 'Escribe el motivo de la cancelación'; end if;
    u := privado.ajuste('rh_url');
  else raise exception 'Sistema inválido';
  end if;
  if p_decision in ('rechazar', 'rechazada') and com is null and p_sistema <> 'requisicion' then raise exception 'Escribe el motivo del rechazo'; end if;
  if exists (select 1 from public.compras_decisiones where sistema = p_sistema and folio = p_folio and estado = 'enviando' and created_at > now() - interval '10 minutes') then
    raise exception 'Ya hay una decisión en camino para %', p_folio;
  end if;
  if (k is null and p_sistema <> 'requisicion') or u is null then raise exception 'Falta conectar la app (pide al administrador que pegue la llave de enlace)'; end if;
  select pf.nombre into nom from public.perfiles pf where pf.id = auth.uid();
  body := case p_sistema
    when 'incidencia' then jsonb_build_object('accion', 'erp_estado', 'token', k, 'folio', p_folio, 'estado', case p_decision when 'registrar' then 'registrada' else 'cancelada' end, 'comentario', com, 'nombre', nom)
    when 'oc' then jsonb_build_object('accion', 'erp_decidir', 'token', k, 'folio', p_folio, 'decision', p_decision, 'comentario', coalesce(com, ''), 'nombre', nom)
    else jsonb_build_object('accion', 'erp_estado', 'token', k, 'tipo', p_sistema, 'folio', p_folio, 'estado', p_decision, 'comentario', com, 'nombre', nom) end;
  insert into public.compras_decisiones (sistema, folio, decision, comentario, nombre, req)
  values (p_sistema, p_folio, p_decision, com, nom,
    case when p_sistema = 'requisicion'
      then net.http_get(url := u, params := jsonb_build_object('action', 'update', 'id', p_folio, 'field', 'estado', 'value', p_decision), timeout_milliseconds := 60000)
      else net.http_post(url := u, body := body, timeout_milliseconds := 60000) end)
  returning compras_decisiones.id into v_id;
  insert into public.bitacora (tabla, registro_id, accion, despues)
  values (case p_sistema when 'oc' then 'compras_oc' when 'incidencia' then 'rh_incidencias' when 'requisicion' then 'compras_requisiciones' else 'compras_gastos' end, auth.uid(), 'DECISION',
          jsonb_build_object('folio', p_folio, 'decision', p_decision, 'comentario', com));
  return v_id;
end $$;
revoke execute on function public.compras_decidir(text, text, text, text) from public, anon;
grant execute on function public.compras_decidir(text, text, text, text) to authenticated;

create or replace function public.mis_notificaciones() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'oc_por_autorizar', case when privado.compras_puede('oc_autorizar') then (select count(*) from public.compras_oc o where o.estado = 'por_autorizar' and (o.empresa_id is null or privado.tiene_empresa(o.empresa_id) or privado.es_admin())) else 0 end,
    'comp_por_revisar', case when privado.compras_puede('comp_autorizar') then (select count(*) from public.compras_gastos g where g.tipo = 'comprobacion' and g.estado in ('recibida', 'revision') and (g.empresa_id is null or privado.tiene_empresa(g.empresa_id) or privado.es_admin())) else 0 end,
    'sol_pendientes', case when privado.compras_puede('comp_autorizar') then (select count(*) from public.compras_gastos g where g.tipo = 'solicitud' and g.estado = 'pendiente' and (g.empresa_id is null or privado.tiene_empresa(g.empresa_id) or privado.es_admin())) else 0 end,
    'propuestas', case when privado.puede_editar() then (select count(*) from public.propuestas_alta p where p.estado = 'pendiente' and (p.empresa_id is null or privado.tiene_empresa(p.empresa_id))) else 0 end,
    'rh_por_registrar', case when privado.compras_puede('rh_registrar') then (select count(*) from public.rh_incidencias i where i.estado = 'autorizada_jefe' and (i.empresa_id is null or privado.tiene_empresa(i.empresa_id) or privado.es_admin())) else 0 end,
    'req_pendientes', case when privado.compras_puede('req_ver') or privado.compras_puede('req_autorizar') then (select count(*) from public.compras_requisiciones q where q.estado = 'pendiente' and (q.empresa_id is null or privado.tiene_empresa(q.empresa_id) or privado.es_admin())) else 0 end,
    'decisiones_error', (select count(*) from public.compras_decisiones d where d.usuario = auth.uid() and d.estado = 'error' and d.resuelto_at > now() - interval '2 days')
  )
$$;
revoke execute on function public.mis_notificaciones() from public, anon;
grant execute on function public.mis_notificaciones() to authenticated;

create or replace function public.compras_estado_enlace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.es_admin() then raise exception 'Sin permiso'; end if;
  return jsonb_build_object('oc_url', privado.ajuste('oc_url'), 'comp_url', privado.ajuste('comp_url'),
    'oc_ultimo', privado.ajuste('oc_ultimo'), 'comp_ultimo', privado.ajuste('comp_ultimo'), 'rh_url', privado.ajuste('rh_url'), 'rh_ultimo', privado.ajuste('rh_ultimo'), 'req_ultimo', privado.ajuste('req_ultimo'));
end $$;
revoke execute on function public.compras_estado_enlace() from public, anon;
grant execute on function public.compras_estado_enlace() to authenticated;


-- Abril Castro: ve y autoriza requisiciones (le llegan en la campana del ERP)
update public.perfiles set compras = (select array(select distinct unnest(compras || array['req_ver', 'req_autorizar'])))
 where lower(email) = 'abril.castro@grupofirmedemexico.com';
