-- ============================================================================
-- Bahía Shops · 054 · Aceptación de los términos, por cuenta (14/11/2026)
-- Correr entero en el SQL Editor de Supabase. Va en transacción: si algo
-- falla, no cambia nada. Se puede correr dos veces sin romper nada.
--
-- CORRERLA ANTES DE PUBLICAR EL CÓDIGO DE LA ACEPTACIÓN (la casilla en la
-- bienvenida, el checkout y el alta). Ese código lee y escribe estas tablas:
-- sin ellas, el checkout no puede crear pedidos. El código de hoy anda igual
-- con la migración corrida: no la conoce, y el disparador de vendedores
-- (punto 6) nace tolerante.
--
-- Qué deja hecho:
--   1. condiciones_versiones: las versiones de los Términos y la Política de
--      Privacidad que alguien aceptó alguna vez. La vigente para la base es
--      la más nueva (las versiones son fechas: '2026-11-14'). No guarda los
--      textos: están en el código, en src/legal/. No hace falta cargarlas a
--      mano: la base se entera de una versión nueva con la primera aceptación
--      (punto 4).
--   2. aceptaciones_condiciones: quién aceptó qué versión, cuándo (la hora la
--      pone la base) y desde dónde (bienvenida, checkout, alta_tienda; panel
--      queda previsto para cuando se pida aceptar una versión nueva). Una
--      fila por cuenta y versión: aceptar de nuevo la misma no cambia nada.
--   3. Permisos: las dos nacen cerradas (034). Cada cuenta lee solo sus
--      aceptaciones (RLS). Nadie las escribe directo, ni el navegador ni
--      service_role: solo la función del punto 4. Nadie las edita ni las
--      borra (salvo la cascada, punto 5).
--   4. privado.registrar_aceptacion (y su puerta rpc_registrar_aceptacion,
--      solo service_role): registra la versión si es nueva y la aceptación.
--      Rechaza una versión más vieja que la vigente ('version_vieja').
--   5. Borrado, como se decidió:
--        · Cuenta borrada del todo (cerrar_cuenta, camino 1: borra auth.users
--          y la cascada borra usuarios): la cascada desde usuarios borra sus
--          aceptaciones.
--        · Cuenta anonimizada (camino 2) o tienda cerrada o borrada: la fila
--          de usuarios queda, y sus aceptaciones también.
--      No se reescribe ninguna función de borrado.
--      Una cuenta eliminada no puede aceptar nada nuevo:
--      privado.rechazar_cuenta_cerrada (016).
--   6. Disparador en vendedores, MODO TOLERANTE: si una persona crea su tienda
--      desde el navegador sin haber aceptado la versión vigente, la deja
--      pasar y lo anota como WARNING en el registro de Postgres
--      ('condiciones_sin_aceptar'). La 055 lo vuelve obligatorio.
--      Solo mira las escrituras con sesión de una persona (auth.uid()): el
--      servidor (service_role), el SQL Editor y los scripts de prueba no
--      tienen auth.uid() y pasan siempre.
-- ============================================================================
begin;

create schema if not exists privado;
grant usage on schema privado to service_role;

-- ---------------------------------------------------------------------------
-- 1. Las versiones
-- ---------------------------------------------------------------------------
create table if not exists public.condiciones_versiones (
  version text primary key
    check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  registrada_en timestamptz not null default now()
);

comment on table public.condiciones_versiones is
  'Versiones de los Términos y la Política de Privacidad aceptadas alguna vez. La vigente es la más nueva. Los textos están en src/legal/.';

-- ---------------------------------------------------------------------------
-- 2. Las aceptaciones
-- ---------------------------------------------------------------------------
create table if not exists public.aceptaciones_condiciones (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  version text not null references public.condiciones_versiones(version),
  origen text not null
    check (origen in ('bienvenida', 'checkout', 'alta_tienda', 'panel')),
  aceptado_en timestamptz not null default now(),
  constraint aceptaciones_condiciones_una_por_version unique (usuario_id, version)
);

comment on table public.aceptaciones_condiciones is
  'Quién aceptó qué versión de los términos, cuándo (hora de la base) y desde dónde. Se borra con la cuenta; se conserva si la cuenta se anonimiza.';

-- ---------------------------------------------------------------------------
-- 3. Permisos
-- ---------------------------------------------------------------------------
alter table public.condiciones_versiones enable row level security;
alter table public.aceptaciones_condiciones enable row level security;

revoke all on table public.condiciones_versiones from public, anon, authenticated, service_role;
grant select on table public.condiciones_versiones to service_role;

revoke all on table public.aceptaciones_condiciones from public, anon, authenticated, service_role;
grant select on table public.aceptaciones_condiciones to authenticated, service_role;

drop policy if exists "Cada cuenta lee sus aceptaciones" on public.aceptaciones_condiciones;
create policy "Cada cuenta lee sus aceptaciones" on public.aceptaciones_condiciones
  for select
  to authenticated
  using (usuario_id = (select auth.uid()));

-- Una cuenta eliminada no acepta nada nuevo (la función es la de la 016).
drop trigger if exists rechazar_cuenta_cerrada on public.aceptaciones_condiciones;
create trigger rechazar_cuenta_cerrada before insert on public.aceptaciones_condiciones
  for each row execute function privado.rechazar_cuenta_cerrada('usuario_id');

-- ---------------------------------------------------------------------------
-- 4. Registrar una aceptación
--
-- Devuelve { ok: true, nueva: true | false, aceptado_en }. nueva es false si
-- esa cuenta ya había aceptado esa versión (queda la primera aceptación).
-- ---------------------------------------------------------------------------
create or replace function privado.registrar_aceptacion(p_usuario_id uuid, p_version text, p_origen text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vigente text;
  v_id bigint;
  v_aceptado timestamptz;
begin
  select max(version) into v_vigente from public.condiciones_versiones;
  if v_vigente is not null and p_version < v_vigente then
    raise exception 'version_vieja' using errcode = 'P0001';
  end if;

  insert into public.condiciones_versiones (version) values (p_version)
    on conflict (version) do nothing;

  insert into public.aceptaciones_condiciones (usuario_id, version, origen)
    values (p_usuario_id, p_version, p_origen)
    on conflict (usuario_id, version) do nothing
    returning id into v_id;

  select aceptado_en into v_aceptado
    from public.aceptaciones_condiciones
   where usuario_id = p_usuario_id and version = p_version;

  return jsonb_build_object('ok', true, 'nueva', v_id is not null, 'aceptado_en', v_aceptado);
end;
$$;

create or replace function public.rpc_registrar_aceptacion(p_usuario_id uuid, p_version text, p_origen text)
returns jsonb
language sql
security invoker
as $$ select privado.registrar_aceptacion(p_usuario_id, p_version, p_origen) $$;

-- ¿La cuenta aceptó la versión vigente? Sin ninguna versión registrada no
-- hay nada que exigir: true.
create or replace function privado.acepto_condiciones_vigentes(p_usuario_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with vigente as (select max(version) as version from public.condiciones_versiones)
  select (select version from vigente) is null
      or exists (select 1 from public.aceptaciones_condiciones a
                  where a.usuario_id = p_usuario_id
                    and a.version = (select version from vigente));
$$;

-- ---------------------------------------------------------------------------
-- 5. Borrado: lo hace la cascada del punto 2 (usuario_id ... on delete
-- cascade). No hay nada más que escribir.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 6. Crear una tienda sin haber aceptado (MODO TOLERANTE: avisa y deja pasar)
-- ---------------------------------------------------------------------------
create or replace function privado.vendedores_exigir_condiciones()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Solo el navegador: una escritura con la sesión de una persona.
  if auth.uid() is null then
    return new;
  end if;

  if not privado.acepto_condiciones_vigentes(new.usuario_id) then
    raise warning 'condiciones_sin_aceptar: la cuenta % creó una tienda sin aceptar las condiciones vigentes', new.usuario_id;
  end if;

  return new;
end;
$$;

drop trigger if exists vendedores_exigir_condiciones on public.vendedores;
create trigger vendedores_exigir_condiciones before insert on public.vendedores
  for each row execute function privado.vendedores_exigir_condiciones();

-- ---------------------------------------------------------------------------
-- 7. Permisos de las funciones
-- ---------------------------------------------------------------------------
revoke all on function privado.registrar_aceptacion(uuid, text, text) from public, anon, authenticated;
revoke all on function privado.acepto_condiciones_vigentes(uuid) from public, anon, authenticated;
revoke all on function privado.vendedores_exigir_condiciones() from public, anon, authenticated;
revoke all on function public.rpc_registrar_aceptacion(uuid, text, text) from public, anon, authenticated;
grant execute on function privado.registrar_aceptacion(uuid, text, text) to service_role;
grant execute on function public.rpc_registrar_aceptacion(uuid, text, text) to service_role;

commit;

-- ============================================================================
-- Verificación (una sola fila). Tiene que dar: las dos rls en true; anon y
-- authenticated sin escritura; authenticated lee aceptaciones pero no
-- versiones; service_role lee pero no escribe directo y ejecuta la puerta;
-- authenticated no ejecuta la puerta; los dos disparadores en true; modo
-- 'tolerante'.
-- ============================================================================
select jsonb_pretty(jsonb_build_object(
  'rls_versiones', (select relrowsecurity from pg_class where oid = 'public.condiciones_versiones'::regclass),
  'rls_aceptaciones', (select relrowsecurity from pg_class where oid = 'public.aceptaciones_condiciones'::regclass),
  'anon_puede_algo', has_table_privilege('anon', 'public.aceptaciones_condiciones', 'select,insert,update,delete')
                  or has_table_privilege('anon', 'public.condiciones_versiones', 'select,insert,update,delete'),
  'authenticated_escribe', has_table_privilege('authenticated', 'public.aceptaciones_condiciones', 'insert,update,delete'),
  'authenticated_lee_aceptaciones', has_table_privilege('authenticated', 'public.aceptaciones_condiciones', 'select'),
  'authenticated_lee_versiones', has_table_privilege('authenticated', 'public.condiciones_versiones', 'select'),
  'service_role_lee', has_table_privilege('service_role', 'public.aceptaciones_condiciones', 'select'),
  'service_role_escribe_directo', has_table_privilege('service_role', 'public.aceptaciones_condiciones', 'insert,update,delete'),
  'service_role_registra', has_function_privilege('service_role', 'public.rpc_registrar_aceptacion(uuid, text, text)', 'execute'),
  'authenticated_registra', has_function_privilege('authenticated', 'public.rpc_registrar_aceptacion(uuid, text, text)', 'execute'),
  'cascada_desde_usuarios', (select confdeltype = 'c' from pg_constraint
                              where conrelid = 'public.aceptaciones_condiciones'::regclass and contype = 'f'
                                and confrelid = 'public.usuarios'::regclass),
  'rechaza_cuenta_cerrada', exists (select 1 from pg_trigger where tgrelid = 'public.aceptaciones_condiciones'::regclass and tgname = 'rechazar_cuenta_cerrada'),
  'disparador_vendedores', exists (select 1 from pg_trigger where tgrelid = 'public.vendedores'::regclass and tgname = 'vendedores_exigir_condiciones'),
  'modo', case when position('BS412' in pg_get_functiondef('privado.vendedores_exigir_condiciones()'::regprocedure)) > 0
               then 'obligatorio' else 'tolerante' end
));

-- ============================================================================
-- Deshacer (borra las aceptaciones registradas):
-- ============================================================================
-- begin;
-- drop trigger if exists vendedores_exigir_condiciones on public.vendedores;
-- drop function if exists privado.vendedores_exigir_condiciones();
-- drop function if exists public.rpc_registrar_aceptacion(uuid, text, text);
-- drop function if exists privado.registrar_aceptacion(uuid, text, text);
-- drop function if exists privado.acepto_condiciones_vigentes(uuid);
-- drop table if exists public.aceptaciones_condiciones;
-- drop table if exists public.condiciones_versiones;
-- commit;
