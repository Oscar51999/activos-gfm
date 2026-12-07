-- 0049 · Estación NFC: saber qué stickers ya tienen grabados los datos del activo.
alter table public.activos add column if not exists nfc_grabado_at timestamptz;

-- Si cambia o se quita el sticker, lo grabado ya no cuenta (salvo que en la misma operación se marque como grabado).
create or replace function privado.tg_activo_nfc_grabado() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.nfc_uid is distinct from old.nfc_uid and new.nfc_grabado_at is not distinct from old.nfc_grabado_at then
    new.nfc_grabado_at := null;
  end if;
  return new;
end $$;
drop trigger if exists activos_nfc_grabado on public.activos;
create trigger activos_nfc_grabado before update of nfc_uid on public.activos for each row execute function privado.tg_activo_nfc_grabado();

select 'CHK|49|' || count(*) from information_schema.columns where table_name = 'activos' and column_name = 'nfc_grabado_at';
