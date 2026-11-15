-- ============================================================================
-- Bahía Shops · 056 · Confirmar el mail de contacto de la tienda con un código
-- (15/11/2026)
-- Correr entero en el SQL Editor de Supabase. Va en transacción: si algo
-- falla, no cambia nada. Se puede correr dos veces sin romper nada.
--
-- PARA REVISAR. CORRERLA JUSTO ANTES DE PUBLICAR EL CÓDIGO QUE LA ACOMPAÑA:
-- desde que corre, el navegador no puede guardar un mail de contacto nuevo
-- sin confirmarlo, y el código de hoy no tiene cómo confirmarlo. Entre la
-- migración y el push, quien tilde «Usar otro email» en el alta o en Mis
-- datos ve un error (el resto del alta y de Mis datos anda igual).
--
-- Qué deja hecho:
--   1. codigos_email_contacto: los códigos de 4 números que se mandan para
--      confirmar un mail. Van atados a la cuenta (en el alta la tienda todavía
--      no existe). El código no se guarda: se guarda su sha256 con una sal.
--      Vence a los 15 minutos, sirve una vez y tiene 5 intentos; al quinto
--      error queda anulado. Pedir uno nuevo anula el anterior.
--   2. Topes, para que no se pueda usar para mandarle mails a cualquiera y
--      para cuidar el plan gratis de Resend:
--        · por cuenta: uno por minuto, 3 por hora y 5 por día;
--        · por mail de destino (sumando todas las cuentas): 3 por día;
--        · en total: 40 por día (deja lugar para ventas y avisos). La 057
--          lo baja a 20.
--      Los registros de más de 7 días se borran solos al pedir un código.
--   3. vendedores.email_contacto_confirmado_en: cuándo se confirmó el mail de
--      contacto. Los avisos a la tienda usan email_contacto solo si esta
--      columna tiene fecha (lib/mailTienda.js, en el código).
--   4. Disparador en vendedores (alta y Mis datos): un mail de contacto nuevo
--      o cambiado solo se guarda si la cuenta lo confirmó con un código en
--      las últimas 24 horas; si no, BS422 ('email_contacto_sin_confirmar') y
--      no se guarda nada (el mail anterior sigue). Guardar el mismo mail que
--      ya estaba no pide nada (y si estaba sin confirmar y la cuenta acaba de
--      confirmarlo con un código, queda confirmado). Sacarlo (null) siempre
--      se puede. El mail se guarda en minúsculas y sin espacios.
--      Sin sesión de una persona (el servidor, el SQL Editor, los scripts) se
--      guarda igual, pero sin confirmar.
--   5. Las puertas para el servidor (solo service_role):
--        rpc_crear_codigo_email(usuario, email, codigo)
--          → { ok: true, vence_en } o { ok: false, motivo, espera_segundos? }
--            motivo: mail_invalido | espera | tope_hora | tope_dia |
--                    tope_destino | tope_global
--        rpc_confirmar_codigo_email(usuario, email, codigo)
--          → { ok: true } o { ok: false, motivo, quedan? }
--            motivo: sin_codigo | vencido | agotado | incorrecto
--        rpc_descartar_codigo_email(usuario)
--          → borra el último código pedido, si el mail no salió (Resend
--            falló), para que no cuente para los topes.
--      El código lo genera el servidor (crypto.randomInt) y viaja una sola
--      vez a la base, que guarda solo el hash.
--   6. Borrado: la tabla cuelga de usuarios con cascada (cuenta borrada del
--      todo). Si la cuenta se anonimiza, un disparador borra sus códigos
--      (tienen mails). Una cuenta eliminada no pide códigos nuevos (016).
--      Los mails de contacto ya cargados quedan sin confirmar: sus avisos
--      van al mail de la cuenta hasta que se confirmen.
-- ============================================================================
begin;

create schema if not exists privado;
grant usage on schema privado to service_role;

-- ---------------------------------------------------------------------------
-- 1. Los códigos
-- ---------------------------------------------------------------------------
create table if not exists public.codigos_email_contacto (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  email text not null
    check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  codigo_hash text not null,
  sal text not null,
  creado_en timestamptz not null default now(),
  vence_en timestamptz not null default now() + interval '15 minutes',
  intentos smallint not null default 0 check (intentos between 0 and 5),
  confirmado_en timestamptz,
  anulado_en timestamptz
);

create index if not exists codigos_email_contacto_usuario on public.codigos_email_contacto (usuario_id, creado_en desc);
create index if not exists codigos_email_contacto_email on public.codigos_email_contacto (email, creado_en desc);
create index if not exists codigos_email_contacto_creado on public.codigos_email_contacto (creado_en);

comment on table public.codigos_email_contacto is
  'Códigos de 4 números para confirmar el mail de contacto de una tienda. Solo el hash. Se borran a los 7 días y con la cuenta.';

alter table public.codigos_email_contacto enable row level security;
revoke all on table public.codigos_email_contacto from public, anon, authenticated, service_role;
grant select on table public.codigos_email_contacto to service_role;

drop trigger if exists rechazar_cuenta_cerrada on public.codigos_email_contacto;
create trigger rechazar_cuenta_cerrada before insert on public.codigos_email_contacto
  for each row execute function privado.rechazar_cuenta_cerrada('usuario_id');

-- ---------------------------------------------------------------------------
-- 2. Pedir un código (con los topes)
-- ---------------------------------------------------------------------------
create or replace function privado.crear_codigo_email(p_usuario_id uuid, p_email text, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ultimo timestamptz;
  v_sal text := gen_random_uuid()::text;
  v_vence timestamptz;
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254 then
    return jsonb_build_object('ok', false, 'motivo', 'mail_invalido');
  end if;
  if coalesce(p_codigo, '') !~ '^[0-9]{4}$' then
    raise exception 'codigo_invalido' using errcode = 'P0001';
  end if;

  -- Dos pedidos a la vez de la misma cuenta se ponen en fila.
  perform pg_advisory_xact_lock(hashtext('codigo_email:' || p_usuario_id::text));

  delete from public.codigos_email_contacto where creado_en < now() - interval '7 days';

  select max(creado_en) into v_ultimo from public.codigos_email_contacto where usuario_id = p_usuario_id;
  if v_ultimo is not null and v_ultimo > now() - interval '1 minute' then
    return jsonb_build_object('ok', false, 'motivo', 'espera',
      'espera_segundos', ceil(extract(epoch from (v_ultimo + interval '1 minute' - now())))::int);
  end if;
  if (select count(*) from public.codigos_email_contacto
       where usuario_id = p_usuario_id and creado_en > now() - interval '1 hour') >= 3 then
    return jsonb_build_object('ok', false, 'motivo', 'tope_hora');
  end if;
  if (select count(*) from public.codigos_email_contacto
       where usuario_id = p_usuario_id and creado_en > now() - interval '1 day') >= 5 then
    return jsonb_build_object('ok', false, 'motivo', 'tope_dia');
  end if;
  if (select count(*) from public.codigos_email_contacto
       where email = v_email and creado_en > now() - interval '1 day') >= 3 then
    return jsonb_build_object('ok', false, 'motivo', 'tope_destino');
  end if;
  if (select count(*) from public.codigos_email_contacto
       where creado_en > now() - interval '1 day') >= 40 then
    return jsonb_build_object('ok', false, 'motivo', 'tope_global');
  end if;

  -- El código anterior que no se usó deja de servir.
  update public.codigos_email_contacto
     set anulado_en = now()
   where usuario_id = p_usuario_id and confirmado_en is null and anulado_en is null;

  insert into public.codigos_email_contacto (usuario_id, email, codigo_hash, sal)
  values (p_usuario_id, v_email, encode(sha256(convert_to(v_sal || p_codigo, 'UTF8')), 'hex'), v_sal)
  returning vence_en into v_vence;

  return jsonb_build_object('ok', true, 'vence_en', v_vence);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Confirmar un código (los intentos se cuentan aunque falle)
-- ---------------------------------------------------------------------------
create or replace function privado.confirmar_codigo_email(p_usuario_id uuid, p_email text, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_fila public.codigos_email_contacto%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('codigo_email:' || p_usuario_id::text));

  select * into v_fila
    from public.codigos_email_contacto
   where usuario_id = p_usuario_id and email = v_email
     and confirmado_en is null and anulado_en is null
   order by creado_en desc
   limit 1
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'sin_codigo');
  end if;
  if v_fila.vence_en <= now() then
    update public.codigos_email_contacto set anulado_en = now() where id = v_fila.id;
    return jsonb_build_object('ok', false, 'motivo', 'vencido');
  end if;
  if v_fila.intentos >= 5 then
    update public.codigos_email_contacto set anulado_en = now() where id = v_fila.id;
    return jsonb_build_object('ok', false, 'motivo', 'agotado');
  end if;

  if coalesce(p_codigo, '') ~ '^[0-9]{4}$'
     and encode(sha256(convert_to(v_fila.sal || p_codigo, 'UTF8')), 'hex') = v_fila.codigo_hash then
    update public.codigos_email_contacto set confirmado_en = now(), intentos = intentos + 1 where id = v_fila.id;
    return jsonb_build_object('ok', true);
  end if;

  update public.codigos_email_contacto
     set intentos = intentos + 1,
         anulado_en = case when intentos + 1 >= 5 then now() else null end
   where id = v_fila.id;
  if v_fila.intentos + 1 >= 5 then
    return jsonb_build_object('ok', false, 'motivo', 'agotado');
  end if;
  return jsonb_build_object('ok', false, 'motivo', 'incorrecto', 'quedan', 5 - (v_fila.intentos + 1));
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Descartar el último código si el mail no salió
-- ---------------------------------------------------------------------------
create or replace function privado.descartar_codigo_email(p_usuario_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.codigos_email_contacto
   where id = (select id from public.codigos_email_contacto
                where usuario_id = p_usuario_id and confirmado_en is null
                order by creado_en desc limit 1);
$$;

create or replace function public.rpc_crear_codigo_email(p_usuario_id uuid, p_email text, p_codigo text)
returns jsonb language sql security invoker
as $$ select privado.crear_codigo_email(p_usuario_id, p_email, p_codigo) $$;

create or replace function public.rpc_confirmar_codigo_email(p_usuario_id uuid, p_email text, p_codigo text)
returns jsonb language sql security invoker
as $$ select privado.confirmar_codigo_email(p_usuario_id, p_email, p_codigo) $$;

create or replace function public.rpc_descartar_codigo_email(p_usuario_id uuid)
returns void language sql security invoker
as $$ select privado.descartar_codigo_email(p_usuario_id) $$;

-- ---------------------------------------------------------------------------
-- 5. vendedores: cuándo se confirmó el mail de contacto
-- ---------------------------------------------------------------------------
-- Nace sin permisos para el navegador (vendedores tiene permisos por columna):
-- solo la escribe el disparador de abajo.
alter table public.vendedores add column if not exists email_contacto_confirmado_en timestamptz;

create or replace function privado.vendedores_email_contacto_confirmado()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_anterior text := case when tg_op = 'UPDATE' then nullif(lower(btrim(coalesce(old.email_contacto, ''))), '') end;
begin
  new.email_contacto := nullif(lower(btrim(coalesce(new.email_contacto, ''))), '');

  -- Sin mail aparte: los avisos van al de la cuenta.
  if new.email_contacto is null then
    new.email_contacto_confirmado_en := null;
    return new;
  end if;

  -- El mismo mail que ya estaba: si ya estaba confirmado, queda igual; si no,
  -- queda confirmado solo si la cuenta acaba de confirmarlo con un código.
  -- Nunca se rechaza: guardar Mis datos sin tocar el mail tiene que andar.
  if tg_op = 'UPDATE' and new.email_contacto = v_anterior then
    if old.email_contacto_confirmado_en is not null then
      new.email_contacto_confirmado_en := old.email_contacto_confirmado_en;
    elsif exists (select 1 from public.codigos_email_contacto c
                   where c.usuario_id = new.usuario_id
                     and c.email = new.email_contacto
                     and c.confirmado_en > now() - interval '24 hours') then
      new.email_contacto_confirmado_en := now();
    else
      new.email_contacto_confirmado_en := null;
    end if;
    return new;
  end if;

  -- Un mail nuevo: confirmado por la cuenta con un código en las últimas 24 h.
  if exists (select 1 from public.codigos_email_contacto c
              where c.usuario_id = new.usuario_id
                and c.email = new.email_contacto
                and c.confirmado_en > now() - interval '24 hours') then
    new.email_contacto_confirmado_en := now();
    return new;
  end if;

  -- El servidor, el SQL Editor y los scripts: se guarda, sin confirmar.
  if auth.uid() is null then
    new.email_contacto_confirmado_en := null;
    return new;
  end if;

  raise exception 'email_contacto_sin_confirmar'
    using errcode = 'BS422',
          detail = 'Para usar otro mail, confirmalo con el código que te mandamos.';
end;
$$;

drop trigger if exists vendedores_email_contacto_confirmado on public.vendedores;
create trigger vendedores_email_contacto_confirmado
  before insert or update of email_contacto on public.vendedores
  for each row execute function privado.vendedores_email_contacto_confirmado();

-- ---------------------------------------------------------------------------
-- 6. Cuenta anonimizada: se borran sus códigos (tienen mails)
-- ---------------------------------------------------------------------------
create or replace function privado.codigos_email_borrar_al_cerrar_cuenta()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.cerrada_en is not null and old.cerrada_en is null then
    delete from public.codigos_email_contacto where usuario_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists codigos_email_borrar_al_cerrar_cuenta on public.usuarios;
create trigger codigos_email_borrar_al_cerrar_cuenta
  after update of cerrada_en on public.usuarios
  for each row execute function privado.codigos_email_borrar_al_cerrar_cuenta();

-- ---------------------------------------------------------------------------
-- 7. Permisos de las funciones
-- ---------------------------------------------------------------------------
revoke all on function privado.crear_codigo_email(uuid, text, text) from public, anon, authenticated;
revoke all on function privado.confirmar_codigo_email(uuid, text, text) from public, anon, authenticated;
revoke all on function privado.descartar_codigo_email(uuid) from public, anon, authenticated;
revoke all on function privado.vendedores_email_contacto_confirmado() from public, anon, authenticated;
revoke all on function privado.codigos_email_borrar_al_cerrar_cuenta() from public, anon, authenticated;
revoke all on function public.rpc_crear_codigo_email(uuid, text, text) from public, anon, authenticated;
revoke all on function public.rpc_confirmar_codigo_email(uuid, text, text) from public, anon, authenticated;
revoke all on function public.rpc_descartar_codigo_email(uuid) from public, anon, authenticated;
grant execute on function privado.crear_codigo_email(uuid, text, text) to service_role;
grant execute on function privado.confirmar_codigo_email(uuid, text, text) to service_role;
grant execute on function privado.descartar_codigo_email(uuid) to service_role;
grant execute on function public.rpc_crear_codigo_email(uuid, text, text) to service_role;
grant execute on function public.rpc_confirmar_codigo_email(uuid, text, text) to service_role;
grant execute on function public.rpc_descartar_codigo_email(uuid) to service_role;

commit;

-- ============================================================================
-- Verificación (una sola fila). Tiene que dar: rls true; anon y authenticated
-- sin nada; service_role lee pero no escribe directo y ejecuta las puertas;
-- authenticated no las ejecuta; la columna nueva sin permisos para el
-- navegador; los tres disparadores en true.
-- ============================================================================
select jsonb_pretty(jsonb_build_object(
  'rls', (select relrowsecurity from pg_class where oid = 'public.codigos_email_contacto'::regclass),
  'anon_puede_algo', has_table_privilege('anon', 'public.codigos_email_contacto', 'select,insert,update,delete'),
  'authenticated_puede_algo', has_table_privilege('authenticated', 'public.codigos_email_contacto', 'select,insert,update,delete'),
  'service_role_lee', has_table_privilege('service_role', 'public.codigos_email_contacto', 'select'),
  'service_role_escribe_directo', has_table_privilege('service_role', 'public.codigos_email_contacto', 'insert,update,delete'),
  'service_role_pide_codigo', has_function_privilege('service_role', 'public.rpc_crear_codigo_email(uuid, text, text)', 'execute'),
  'authenticated_pide_codigo', has_function_privilege('authenticated', 'public.rpc_crear_codigo_email(uuid, text, text)', 'execute'),
  'navegador_escribe_confirmado_en', has_column_privilege('authenticated', 'public.vendedores', 'email_contacto_confirmado_en', 'insert,update'),
  'disparador_vendedores', exists (select 1 from pg_trigger where tgrelid = 'public.vendedores'::regclass and tgname = 'vendedores_email_contacto_confirmado'),
  'disparador_cuenta_cerrada', exists (select 1 from pg_trigger where tgrelid = 'public.usuarios'::regclass and tgname = 'codigos_email_borrar_al_cerrar_cuenta'),
  'rechaza_cuenta_cerrada', exists (select 1 from pg_trigger where tgrelid = 'public.codigos_email_contacto'::regclass and tgname = 'rechazar_cuenta_cerrada')
));

-- ============================================================================
-- Deshacer (borra los códigos y la fecha de confirmación; los mails de
-- contacto quedan):
-- ============================================================================
-- begin;
-- drop trigger if exists vendedores_email_contacto_confirmado on public.vendedores;
-- drop trigger if exists codigos_email_borrar_al_cerrar_cuenta on public.usuarios;
-- drop function if exists privado.vendedores_email_contacto_confirmado();
-- drop function if exists privado.codigos_email_borrar_al_cerrar_cuenta();
-- drop function if exists public.rpc_crear_codigo_email(uuid, text, text);
-- drop function if exists public.rpc_confirmar_codigo_email(uuid, text, text);
-- drop function if exists public.rpc_descartar_codigo_email(uuid);
-- drop function if exists privado.crear_codigo_email(uuid, text, text);
-- drop function if exists privado.confirmar_codigo_email(uuid, text, text);
-- drop function if exists privado.descartar_codigo_email(uuid);
-- drop table if exists public.codigos_email_contacto;
-- alter table public.vendedores drop column if exists email_contacto_confirmado_en;
-- commit;
