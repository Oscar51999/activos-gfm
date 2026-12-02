-- ───────────── 0040 · Incidencias de RH dentro del ERP ─────────────
-- La app de Incidencias RH (formulario, liga del jefe, panel de RH y correos) sigue igual.
-- El ERP la lee cada 10 minutos con la misma llave de enlace que Compras y gastos y, a quien tenga permiso,
-- le deja marcar "Recibida y registrada" o cancelar; la app lo guarda y manda sus correos de siempre.
-- No se copian firmas, correos, tokens ni adjuntos (solo cuántos hay).
-- Permisos (en perfiles.compras): rh_ver, rh_registrar.

insert into privado.ajustes (clave, valor) values
  ('rh_url', 'https://script.google.com/macros/s/AKfycby0klqCfoy76bCiDEaE6b7zQtkNxmRBEs4_YH84nE5Ssh2i_bUd748LtIpoVEQ3HvatIQ/exec')
on conflict (clave) do update set valor = excluded.valor;

create table if not exists public.rh_incidencias (
  folio text primary key,
  estado text not null,
  fecha_registro timestamptz, fecha_solicitud date,
  empresa_txt text, empresa_id uuid references public.empresas(id) on delete set null,
  empleado_id uuid references public.empleados(id) on delete set null,
  nombre text, puesto text, area text, jefe_nombre text,
  total_dias_horas text, fecha_inicio date, hora_inicio text, fecha_fin date, hora_fin text, fecha_reincorporacion date,
  categoria text, tipo text, especificar text, vac_dias text, motivo text, justificacion text,
  jefe_decision text, jefe_fecha timestamptz, jefe_comentario text,
  rh_usuario text, rh_fecha timestamptz, rh_comentario text, notas_rh text,
  adjuntos int not null default 0,
  historial jsonb not null default '[]',
  sincronizado_at timestamptz not null default now()
);
create index if not exists rh_incidencias_estado on public.rh_incidencias (estado);
create index if not exists rh_incidencias_empresa on public.rh_incidencias (empresa_id);
create index if not exists rh_incidencias_empleado on public.rh_incidencias (empleado_id);
create index if not exists rh_incidencias_inicio on public.rh_incidencias (fecha_inicio desc);
alter table public.rh_incidencias enable row level security;
drop policy if exists rh_incidencias_select on public.rh_incidencias;
create policy rh_incidencias_select on public.rh_incidencias for select to authenticated
  using ((privado.compras_puede('rh_ver') or privado.compras_puede('rh_registrar')) and (empresa_id is null or privado.tiene_empresa(empresa_id)));
revoke all on public.rh_incidencias from anon;
revoke insert, update, delete on public.rh_incidencias from authenticated;
grant select on public.rh_incidencias to authenticated;

alter table public.compras_decisiones drop constraint if exists compras_decisiones_sistema_check;
alter table public.compras_decisiones add constraint compras_decisiones_sistema_check check (sistema in ('oc', 'comprobacion', 'solicitud', 'incidencia'));
drop policy if exists compras_decisiones_select on public.compras_decisiones;
create policy compras_decisiones_select on public.compras_decisiones for select to authenticated
  using (case sistema when 'oc' then privado.compras_puede('oc_ver') or privado.compras_puede('oc_autorizar')
                      when 'incidencia' then privado.compras_puede('rh_ver') or privado.compras_puede('rh_registrar')
                      else privado.compras_puede('comp_ver') or privado.compras_puede('comp_autorizar') end);

-- Empleado de la incidencia: mismo nombre completo (sin acentos), de preferencia en la misma empresa
create or replace function privado.empleado_por_nombre(p_nombre text, p_empresa uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.empleados e
   where e.activo and coalesce(btrim(p_nombre), '') <> ''
     and upper(translate(regexp_replace(btrim(e.nombres || ' ' || coalesce(e.apellidos, '')), '\s+', ' ', 'g'), 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU'))
       = upper(translate(regexp_replace(btrim(p_nombre), '\s+', ' ', 'g'), 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU'))
   order by (p_empresa is not null and e.empresa_id = p_empresa) desc
   limit 1
$$;

create or replace function privado.rh_procesar(j jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare t jsonb; n int := 0; emp uuid;
begin
  for t in select * from jsonb_array_elements(coalesce(j->'items', '[]'::jsonb)) loop
    continue when coalesce(t->>'folio', '') = '';
    emp := privado.empresa_de_texto(t->>'empresa');
    insert into public.rh_incidencias as x (folio, estado, fecha_registro, fecha_solicitud, empresa_txt, empresa_id, empleado_id, nombre, puesto, area, jefe_nombre,
      total_dias_horas, fecha_inicio, hora_inicio, fecha_fin, hora_fin, fecha_reincorporacion, categoria, tipo, especificar, vac_dias, motivo, justificacion,
      jefe_decision, jefe_fecha, jefe_comentario, rh_usuario, rh_fecha, rh_comentario, notas_rh, adjuntos, historial, sincronizado_at)
    values (t->>'folio', coalesce(nullif(t->>'estado', ''), 'pendiente_jefe'), privado.a_fecha(t->>'fechaRegistro'), privado.a_fecha(t->>'fechaSolicitud')::date,
      t->>'empresa', emp, privado.empleado_por_nombre(t->>'nombre', emp), t->>'nombre', t->>'puesto', t->>'area', t->>'jefeNombre',
      t->>'totalDiasHoras', privado.a_fecha(t->>'fechaInicio')::date, t->>'horaInicio', privado.a_fecha(t->>'fechaFin')::date, t->>'horaFin', privado.a_fecha(t->>'fechaReincorporacion')::date,
      t->>'categoria', t->>'tipo', t->>'especificar', t->>'vacDias', t->>'motivo', coalesce(nullif(t->>'justificacionOtro', ''), t->>'justificacion'),
      t->>'jefeDecision', privado.a_fecha(t->>'jefeFecha'), t->>'jefeComentario', t->>'rhUsuario', privado.a_fecha(t->>'rhFecha'), t->>'rhComentario', t->>'notasRH',
      coalesce(privado.num(t->>'adjuntos')::int, 0), case when jsonb_typeof(t->'historial') = 'array' then t->'historial' else '[]'::jsonb end, now())
    on conflict (folio) do update set estado = excluded.estado, fecha_registro = excluded.fecha_registro, fecha_solicitud = excluded.fecha_solicitud,
      empresa_txt = excluded.empresa_txt, empresa_id = excluded.empresa_id, empleado_id = coalesce(excluded.empleado_id, x.empleado_id), nombre = excluded.nombre, puesto = excluded.puesto,
      area = excluded.area, jefe_nombre = excluded.jefe_nombre, total_dias_horas = excluded.total_dias_horas, fecha_inicio = excluded.fecha_inicio, hora_inicio = excluded.hora_inicio,
      fecha_fin = excluded.fecha_fin, hora_fin = excluded.hora_fin, fecha_reincorporacion = excluded.fecha_reincorporacion, categoria = excluded.categoria, tipo = excluded.tipo,
      especificar = excluded.especificar, vac_dias = excluded.vac_dias, motivo = excluded.motivo, justificacion = excluded.justificacion, jefe_decision = excluded.jefe_decision,
      jefe_fecha = excluded.jefe_fecha, jefe_comentario = excluded.jefe_comentario, rh_usuario = excluded.rh_usuario, rh_fecha = excluded.rh_fecha, rh_comentario = excluded.rh_comentario,
      notas_rh = excluded.notas_rh, adjuntos = excluded.adjuntos, historial = excluded.historial, sincronizado_at = now();
    n := n + 1;
  end loop;
  delete from public.rh_incidencias i where i.folio not in (select x->>'folio' from jsonb_array_elements(coalesce(j->'items', '[]'::jsonb)) x where x->>'folio' is not null);
  return n;
end $$;
revoke all on function privado.rh_procesar(jsonb) from public, anon, authenticated;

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
  foreach sis in array array['oc', 'comp', 'rh'] loop
    v_req := nullif(privado.ajuste(sis || '_req'), '')::bigint;
    if v_req is not null then
      select status_code, content into resp from net._http_response where id = v_req;
      if resp.status_code = 200 then
        begin j := resp.content::jsonb; exception when others then j := null; end;
        if j is not null and (j->>'ok')::boolean then
          perform privado.poner_ajuste(sis || '_ultimo', now()::text || ' · ' ||
            case sis when 'oc' then privado.compras_procesar_oc(j) when 'rh' then privado.rh_procesar(j) else privado.compras_procesar_gastos(j) end || ' registro(s)');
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
  if not (privado.compras_puede('oc_ver') or privado.compras_puede('oc_autorizar') or privado.compras_puede('comp_ver') or privado.compras_puede('comp_autorizar') or privado.compras_puede('rh_ver') or privado.compras_puede('rh_registrar') or privado.puede_editar()) then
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
  if p_decision in ('rechazar', 'rechazada') and com is null then raise exception 'Escribe el motivo del rechazo'; end if;
  if exists (select 1 from public.compras_decisiones where sistema = p_sistema and folio = p_folio and estado = 'enviando' and created_at > now() - interval '10 minutes') then
    raise exception 'Ya hay una decisión en camino para %', p_folio;
  end if;
  if k is null or u is null then raise exception 'Falta conectar la app (pide al administrador que pegue la llave de enlace)'; end if;
  select pf.nombre into nom from public.perfiles pf where pf.id = auth.uid();
  body := case p_sistema
    when 'incidencia' then jsonb_build_object('accion', 'erp_estado', 'token', k, 'folio', p_folio, 'estado', case p_decision when 'registrar' then 'registrada' else 'cancelada' end, 'comentario', com, 'nombre', nom)
    when 'oc' then jsonb_build_object('accion', 'erp_decidir', 'token', k, 'folio', p_folio, 'decision', p_decision, 'comentario', coalesce(com, ''), 'nombre', nom)
    else jsonb_build_object('accion', 'erp_estado', 'token', k, 'tipo', p_sistema, 'folio', p_folio, 'estado', p_decision, 'comentario', com, 'nombre', nom) end;
  insert into public.compras_decisiones (sistema, folio, decision, comentario, nombre, req)
  values (p_sistema, p_folio, p_decision, com, nom, net.http_post(url := u, body := body, timeout_milliseconds := 60000))
  returning compras_decisiones.id into v_id;
  insert into public.bitacora (tabla, registro_id, accion, despues)
  values (case p_sistema when 'oc' then 'compras_oc' when 'incidencia' then 'rh_incidencias' else 'compras_gastos' end, auth.uid(), 'DECISION',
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
    'decisiones_error', (select count(*) from public.compras_decisiones d where d.usuario = auth.uid() and d.estado = 'error' and d.resuelto_at > now() - interval '2 days')
  )
$$;
revoke execute on function public.mis_notificaciones() from public, anon;
grant execute on function public.mis_notificaciones() to authenticated;

create or replace function public.compras_estado_enlace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.es_admin() then raise exception 'Sin permiso'; end if;
  return jsonb_build_object('oc_url', privado.ajuste('oc_url'), 'comp_url', privado.ajuste('comp_url'),
    'oc_ultimo', privado.ajuste('oc_ultimo'), 'comp_ultimo', privado.ajuste('comp_ultimo'), 'rh_url', privado.ajuste('rh_url'), 'rh_ultimo', privado.ajuste('rh_ultimo'));
end $$;
revoke execute on function public.compras_estado_enlace() from public, anon;
grant execute on function public.compras_estado_enlace() to authenticated;

