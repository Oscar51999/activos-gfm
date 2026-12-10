-- ───────────── 0056 · Reactivar un activo dado de baja (por error o porque se recuperó) ─────────────
set lock_timeout = '8s';

alter table public.bajas_activos drop constraint if exists bajas_activos_estatus_check;
alter table public.bajas_activos add constraint bajas_activos_estatus_check
  check (estatus in ('pendiente', 'autorizada', 'rechazada', 'revertida'));
alter table public.bajas_activos add column if not exists reactivado_por uuid references auth.users(id) on delete set null;
alter table public.bajas_activos add column if not exists reactivado_at timestamptz;
alter table public.bajas_activos add column if not exists motivo_reactivacion text;

-- Regresa el activo a "Disponible" (sin responsable) y marca su última baja autorizada como revertida.
-- Solo supervisor o administrador; queda anotado en las notas del activo y en el acta de baja.
create or replace function public.reactivar_activo(p_activo uuid, p_motivo text)
returns text language plpgsql security definer set search_path = '' as $$
declare a public.activos%rowtype; b public.bajas_activos%rowtype;
begin
  if not privado.puede_editar() then raise exception 'Solo un supervisor o administrador puede reactivar activos'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe por qué se reactiva el activo'; end if;
  select * into a from public.activos where id = p_activo for update;
  if a.id is null or not privado.tiene_empresa(a.empresa_id) then raise exception 'Activo no encontrado'; end if;
  if a.estatus <> 'baja' then raise exception 'Este activo no está dado de baja'; end if;
  select * into b from public.bajas_activos where activo_id = p_activo and estatus = 'autorizada'
   order by autorizado_at desc nulls last, created_at desc limit 1 for update;
  update public.activos set estatus = 'disponible', responsable_id = null,
         notas = trim(coalesce(notas, '') || E'\n' || 'Reactivado ' || to_char(current_date, 'DD/MM/YYYY')
                 || coalesce(' (revierte la baja ' || b.folio || ')', '') || ': ' || trim(p_motivo))
   where id = p_activo;
  if b.id is not null then
    update public.bajas_activos set estatus = 'revertida', reactivado_por = auth.uid(), reactivado_at = now(), motivo_reactivacion = trim(p_motivo)
     where id = b.id;
  end if;
  return a.codigo;
end $$;
revoke execute on function public.reactivar_activo(uuid, text) from public, anon;
grant execute on function public.reactivar_activo(uuid, text) to authenticated;

select 'CHK|ok · activos en baja: ' || (select count(*) from public.activos where estatus = 'baja')
       || ' · bajas autorizadas: ' || (select count(*) from public.bajas_activos where estatus = 'autorizada') as resultado;
