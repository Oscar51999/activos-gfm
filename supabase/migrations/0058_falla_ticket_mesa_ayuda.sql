-- ───────────── 0058 · Cada reporte de falla (escaneo del sticker NFC/RFID o QR) abre un ticket en la Mesa de ayuda IT ─────────────
set lock_timeout = '8s';
alter table public.reportes add column if not exists ticket_enviado_at timestamptz;

-- Al guardar un reporte se manda a la Mesa de ayuda (mismo formato que su formulario público), con el equipo, su
-- responsable, la ubicación, la foto y el enlace a la ficha. El folio FAL- va en el texto para ligar el ticket de regreso.
create or replace function privado.tg_reporte_a_mesa()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  url text := privado.ajuste('mesa_url');
  a record; v_quien text; v_tipo text; v_texto text; v_imgs jsonb := '[]'::jsonb;
begin
  -- los que vienen de la propia Mesa de ayuda no se reenvían (evita duplicar)
  if url is null or new.origen = 'mesa_ayuda' or new.ticket_externo is not null then return new; end if;
  select ac.id, ac.codigo, ac.descripcion, ac.serie, ac.numero_economico, e.nombre as empresa, u.nombre as ubicacion,
         trim(coalesce(emp.nombres, '') || ' ' || coalesce(emp.apellidos, '')) as responsable
    into a
    from public.activos ac join public.empresas e on e.id = ac.empresa_id
    left join public.ubicaciones u on u.id = ac.ubicacion_id
    left join public.empleados emp on emp.id = ac.responsable_id
   where ac.id = new.activo_id;
  v_quien := coalesce(nullif(trim(new.reporta_nombre), ''), (select p.nombre from public.perfiles p where p.id = new.reportado_por), nullif(a.responsable, ''), 'Reporte por escaneo');
  v_tipo := case new.tipo when 'falla' then 'Falla' when 'dano' then 'Daño' when 'robo' then 'Robo' when 'extravio' then 'Extravío' else 'Otro' end;
  v_texto := '[' || new.folio || ' · reporte desde el sticker / QR del equipo] ' || v_tipo || ': ' || new.descripcion
    || E'\nEquipo: ' || a.codigo || ' · ' || a.descripcion
    || coalesce(' · Serie ' || nullif(a.serie, ''), '') || coalesce(' · No. económico ' || nullif(a.numero_economico, ''), '')
    || coalesce(E'\nResponsable: ' || nullif(a.responsable, ''), '')
    || E'\nFicha: ' || coalesce(privado.ajuste('app_url'), '') || '/activos/' || a.id;
  if new.foto is not null and new.foto like 'data:image/%' then
    v_imgs := jsonb_build_array(jsonb_build_object('nombre', new.folio || '.jpg', 'tipo', split_part(substr(new.foto, 6), ';', 1), 'datos', new.foto));
  end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object(
      'id', new.folio,
      'fecha', to_char(now() at time zone 'America/Mazatlan', 'DD/MM/YYYY HH24:MI'),
      'nombre', v_quien,
      'area', 'Otro',
      'categoria', 'Hardware',
      'urgencia', case new.prioridad when 'alta' then 'Alta' when 'baja' then 'Baja' else 'Media' end,
      'contacto', coalesce(nullif(trim(new.reporta_contacto), ''), ''),
      'descripcion', v_texto,
      'empresa', a.empresa,
      'ubicacion', coalesce(a.ubicacion, ''),
      'imagenes', v_imgs),
    timeout_milliseconds := 30000);
  update public.reportes set ticket_enviado_at = now() where id = new.id;
  -- trae el ticket nuevo al ERP en el siguiente ciclo de sincronización
  return new;
exception when others then
  return new;   -- si la Mesa de ayuda no responde, el reporte se guarda igual
end $$;
drop trigger if exists reporte_a_mesa on public.reportes;
create trigger reporte_a_mesa after insert on public.reportes for each row execute function privado.tg_reporte_a_mesa();

-- Cuando el ticket llega de la Mesa de ayuda (sincronización), se liga al reporte por su folio FAL-
create or replace function privado.tg_ticket_liga_reporte()
returns trigger language plpgsql security definer set search_path = '' as $$
declare f text := substring(coalesce(new.descripcion, '') from '\[(FAL-\d+)');
begin
  if f is not null then
    update public.reportes set ticket_externo = new.id where folio = f and ticket_externo is null
       and not exists (select 1 from public.reportes r2 where r2.ticket_externo = new.id);
  end if;
  return new;
end $$;
drop trigger if exists ticket_liga_reporte on public.tickets_ayuda;
create trigger ticket_liga_reporte after insert or update of descripcion on public.tickets_ayuda for each row execute function privado.tg_ticket_liga_reporte();

select 'CHK|ok · mesa_url ' || (privado.ajuste('mesa_url') is not null) || ' · reportes abiertos ' || (select count(*) from public.reportes where estatus = 'abierto') as resultado;
