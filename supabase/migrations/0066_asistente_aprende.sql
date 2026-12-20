-- ───────────── 0066 · "Pregúntale" aprende: respuestas enseñadas y preguntas sin respuesta ─────────────
-- Sin IA ni costo: un administrador le enseña al asistente respuestas nuevas (con varias formas de preguntar),
-- y el asistente guarda las preguntas que no supo contestar o que no gustaron, para enseñárselas después.
set lock_timeout = '8s';

create table if not exists public.asistente_conocimiento (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(trim(titulo)) > 0),
  frases text[] not null default '{}',          -- formas de preguntar
  respuesta text not null check (length(trim(respuesta)) > 0),
  ruta text,                                     -- pantalla a la que lleva el botón (#/…)
  boton text,
  sugerencias text[] not null default '{}',
  activo boolean not null default true,
  usos int not null default 0,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists asistente_conocimiento_created_by on public.asistente_conocimiento (created_by);
drop trigger if exists asistente_conocimiento_updated on public.asistente_conocimiento;
create trigger asistente_conocimiento_updated before update on public.asistente_conocimiento for each row execute function privado.tg_set_updated_at();
alter table public.asistente_conocimiento enable row level security;
drop policy if exists asis_con_sel on public.asistente_conocimiento;
drop policy if exists asis_con_ins on public.asistente_conocimiento;
drop policy if exists asis_con_upd on public.asistente_conocimiento;
drop policy if exists asis_con_del on public.asistente_conocimiento;
create policy asis_con_sel on public.asistente_conocimiento for select to authenticated using (privado.usuario_activo());
create policy asis_con_ins on public.asistente_conocimiento for insert to authenticated with check (privado.es_admin());
create policy asis_con_upd on public.asistente_conocimiento for update to authenticated using (privado.es_admin()) with check (privado.es_admin());
create policy asis_con_del on public.asistente_conocimiento for delete to authenticated using (privado.es_admin());
revoke all on public.asistente_conocimiento from anon;

create table if not exists public.asistente_preguntas (
  id bigint generated always as identity primary key,
  perfil_id uuid references public.perfiles(id) on delete set null default auth.uid(),
  pregunta text not null,
  tema text,                       -- qué la contestó: guia, aprendida, sin_respuesta, activos…
  util boolean,                    -- 👍 true · 👎 false · sin calificar null
  atendida boolean not null default false,   -- ya se le enseñó la respuesta (o se descartó)
  created_at timestamptz not null default now()
);
create index if not exists asistente_preguntas_fecha on public.asistente_preguntas (created_at desc);
create index if not exists asistente_preguntas_perfil on public.asistente_preguntas (perfil_id);
alter table public.asistente_preguntas enable row level security;
drop policy if exists asis_pre_ins on public.asistente_preguntas;
drop policy if exists asis_pre_sel on public.asistente_preguntas;
drop policy if exists asis_pre_upd on public.asistente_preguntas;
drop policy if exists asis_pre_del on public.asistente_preguntas;
create policy asis_pre_ins on public.asistente_preguntas for insert to authenticated with check (privado.usuario_activo() and perfil_id = auth.uid());
create policy asis_pre_sel on public.asistente_preguntas for select to authenticated using (privado.es_admin() or perfil_id = auth.uid());
-- cada quien califica sus propias respuestas; el administrador marca como atendidas
create policy asis_pre_upd on public.asistente_preguntas for update to authenticated
  using (privado.es_admin() or perfil_id = auth.uid()) with check (privado.es_admin() or perfil_id = auth.uid());
create policy asis_pre_del on public.asistente_preguntas for delete to authenticated using (privado.es_admin());
revoke all on public.asistente_preguntas from anon;

-- Cuenta cuántas veces se usó una respuesta enseñada
create or replace function public.asistente_uso(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.asistente_conocimiento set usos = usos + 1 where id = p_id and privado.usuario_activo()
$$;
revoke execute on function public.asistente_uso(uuid) from public, anon;
grant execute on function public.asistente_uso(uuid) to authenticated;

select 'CHK|ok · ' || (select count(*) from information_schema.tables where table_name in ('asistente_conocimiento', 'asistente_preguntas')) || ' tablas' as resultado;
