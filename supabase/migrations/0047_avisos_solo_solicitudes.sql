-- ───────────── 0047 · Avisos al celular menos invasivos ─────────────
-- Al celular solo llega cuando cae una SOLICITUD nueva (requisición, OC, comprobación, solicitud de recurso, incidencia de RH).
-- El recordatorio de km y las bajas con equipo se quedan solo en la campana del ERP.
create or replace function public.push_pendientes(p_clave text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n jsonb; prev jsonb; partes text[]; url text; out jsonb := '[]'; k text; nuevo int; viejo int; km_av timestamptz;
  etiquetas jsonb := '{"req_pendientes":["requisición(es) pendiente(s)","/requisiciones"],"oc_por_autorizar":["orden(es) de compra por autorizar","/compras?v=oc"],
    "comp_por_revisar":["comprobación(es) por revisar","/compras?v=comp"],"sol_pendientes":["solicitud(es) de recurso pendiente(s)","/compras?v=sol"],
    "rh_por_registrar":["incidencia(s) de RH por registrar","/incidencias"]}';
begin
  if p_clave is null or p_clave <> privado.clave_push() then raise exception 'No autorizado'; end if;
  -- de 9 de la noche a 7 de la mañana no se molesta; lo que llegue se avisa a las 7
  if extract(hour from now() at time zone 'America/Mazatlan') >= 21 or extract(hour from now() at time zone 'America/Mazatlan') < 7 then return out; end if;
  for r in select distinct s.perfil_id from public.push_suscripciones s join public.perfiles p on p.id = s.perfil_id and p.activo loop
    perform set_config('request.jwt.claim.sub', r.perfil_id::text, true);
    n := public.mis_notificaciones();
    select datos, km_aviso into prev, km_av from privado.push_estado where perfil_id = r.perfil_id;
    prev := coalesce(prev, '{}'); partes := '{}'; url := null;
    for k in select jsonb_object_keys(etiquetas) loop
      nuevo := coalesce((n ->> k)::int, 0); viejo := coalesce((prev ->> k)::int, 0);
      if nuevo > viejo then
        partes := partes || (nuevo::text || ' ' || (etiquetas -> k ->> 0));
        url := coalesce(url, etiquetas -> k ->> 1);
      end if;
    end loop;
    insert into privado.push_estado (perfil_id, datos, km_aviso, updated_at) values (r.perfil_id, n, km_av, now())
      on conflict (perfil_id) do update set datos = excluded.datos, km_aviso = excluded.km_aviso, updated_at = now();
    if cardinality(partes) > 0 then
      select out || coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
               'titulo', 'Nueva solicitud · Grupo Firme', 'cuerpo', 'Te llegó: ' || array_to_string(partes, ' · '), 'url', 'https://activos.gfmexico.mx/#' || url)), '[]')
        into out from public.push_suscripciones s where s.perfil_id = r.perfil_id;
      update public.push_suscripciones set ultimo_envio = now() where perfil_id = r.perfil_id;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  return out;
end $$;
