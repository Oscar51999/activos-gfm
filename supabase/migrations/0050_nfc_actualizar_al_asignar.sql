-- 0050 · Cuando el activo cambia de responsable, o empresa, los datos grabados en su sticker NFC
-- quedan viejos: se marca "por grabar o actualizar" para volver a grabarlo en Etiquetas NFC.
-- (Al leer el sticker, el ERP siempre muestra los datos al día; esto es solo para el texto grabado en el chip.)
create or replace function privado.tg_activo_nfc_desactualizado() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.nfc_grabado_at is not null and new.nfc_grabado_at is not distinct from old.nfc_grabado_at
     and (new.responsable_id is distinct from old.responsable_id or new.empresa_id is distinct from old.empresa_id) then
    new.nfc_grabado_at := null;
  end if;
  return new;
end $$;
drop trigger if exists activos_nfc_desactualizado on public.activos;
create trigger activos_nfc_desactualizado before update of responsable_id, empresa_id on public.activos
  for each row execute function privado.tg_activo_nfc_desactualizado();

select 'CHK|50|' || count(*) from pg_trigger where tgname = 'activos_nfc_desactualizado';
