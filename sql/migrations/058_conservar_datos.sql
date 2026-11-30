-- ============================================================================
-- Bahía Shops · 058 · Conservar los datos al cerrar una cuenta o una tienda
-- (tanda 0 del relevamiento «conservar datos»)
--
-- Correr entero. Va en transacción: si algo falla, no cambia nada. Se puede
-- correr dos veces.
--
-- Hasta ahora, «Eliminar mi cuenta» borraba la cuenta entera (sin pedidos) o
-- dejaba una cáscara anónima (con pedidos), y cerrar una tienda vaciaba casi
-- toda su fila. Desde esta migración no se borra nada de la persona, de la
-- tienda ni de sus compras: la cuenta se CIERRA (no se ve, no puede entrar) y
-- sus datos quedan guardados, solo para el admin y el servidor.
--
-- Qué deja hecho:
--   1. privado.cuentas_cerradas: lo que auth guardaba de la cuenta (mail,
--      metadatos de Google, identidades), copiado antes de cerrarla. Sin
--      contraseña ni tokens. El esquema privado no está expuesto: solo se lee
--      con SQL o desde el servidor.
--   2. El mail de usuarios es único solo entre cuentas abiertas: quien cerró
--      su cuenta puede volver a registrarse con el mismo mail (cuenta nueva).
--   3. privado.cerrar_tienda: marca cerrada_en y saca la pausa. Ya no vacía
--      columnas ni borra sellos, comisiones, planes ni productos. Sigue
--      borrando la fila de mercadopago_cuentas (son los tokens: credenciales)
--      y apaga mercadopago_conectado. Los pedidos guardan mp_user_id_cobro.
--   4. privado.columnas_a_limpiar_tienda: se borra (ya no la usa nadie).
--   5. privado.cerrar_cuenta: un solo camino, el cierre. Conserva usuarios
--      (nombre, apellido, mail, apodo, teléfono), direcciones, favoritos,
--      votos, mensajes de contacto, contactos de gastronomía y los datos
--      congelados de los pedidos. La tienda pausada siempre se cierra (nunca
--      se borra). En auth: copia (1), borra las identidades (si no, «Continuar
--      con Google» volvería a entrar a la cuenta cerrada), las sesiones y los
--      tokens, cambia el mail por uno .invalid y la banea. Devuelve
--      resultado 'cerrada' (antes 'borrada' o 'anonimizada').
--   6. Se sacan los disparadores que soltaban o borraban datos al cerrar una
--      cuenta: denuncias y reseñas sin dueña, ciudades pedidas, interesados
--      de Servicios (al cerrar y al borrar) y códigos de mail.
--   7. privado.vendedores_sin_suscripcion_viva: ya no borra payer_email de
--      las suscripciones al cerrar la tienda. El freno BS423 sigue igual.
--
-- Lo que NO toca (otras tandas): borrar productos (tanda 2), la respuesta de
-- una reseña eliminada (tanda 1), borrar tienda de prueba (tanda 5).
-- ============================================================================
begin;

create schema if not exists privado;
grant usage on schema privado to service_role;

-- ---------------------------------------------------------------------------
-- 1. Lo que auth tenía de cada cuenta cerrada
-- ---------------------------------------------------------------------------
create table if not exists privado.cuentas_cerradas (
  usuario_id uuid primary key,
  cerrada_en timestamptz not null default now(),
  auth_usuario jsonb not null,
  auth_identidades jsonb not null default '[]'::jsonb
);

comment on table privado.cuentas_cerradas is
  'Copia de auth.users (sin contraseña ni tokens) y de auth.identities de cada cuenta cerrada, tomada antes de cerrarla. Se conserva sin plazo. Solo admin y servidor.';

revoke all on table privado.cuentas_cerradas from public, anon, authenticated;
grant select on table privado.cuentas_cerradas to service_role;

-- ---------------------------------------------------------------------------
-- 2. Mail único solo entre cuentas abiertas
-- ---------------------------------------------------------------------------
alter table public.usuarios drop constraint if exists usuarios_email_key;
create unique index if not exists usuarios_email_abierta_unico
  on public.usuarios (email) where cerrada_en is null;

-- ---------------------------------------------------------------------------
-- 3. Cerrar una tienda sin borrar nada
-- ---------------------------------------------------------------------------
create or replace function privado.cerrar_tienda(p_vendedor_id integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.vendedores
     set cerrada_en = now(), pausada_en = null, mensaje_pausa = null,
         mercadopago_conectado = false
   where id = p_vendedor_id;

  -- Los tokens de Mercado Pago son credenciales: no sirven como registro y
  -- guardarlos es un riesgo. Qué cuenta cobró cada venta queda en el pedido.
  delete from public.mercadopago_cuentas where vendedor_id = p_vendedor_id;

  return jsonb_build_object('productos_borrados', 0);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. La lista de columnas a vaciar ya no existe
-- ---------------------------------------------------------------------------
drop function if exists privado.columnas_a_limpiar_tienda();

-- ---------------------------------------------------------------------------
-- 5. Cerrar una cuenta sin borrar nada
--
-- Devuelve un jsonb:
--   { ok: false, motivos: [...] }                       no se tocó nada
--   { ok: true, resultado: 'ya_cerrada' }               ya estaba hecha
--   { ok: true, resultado: 'cerrada', emails: [...], nombre,
--     pedidos_cancelados: [...], tienda: { id, nombre, accion: 'cerrada' } | null }
-- ---------------------------------------------------------------------------
create or replace function privado.cerrar_cuenta(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_u           public.usuarios%rowtype;
  v_eval        jsonb;
  v_emails      text[];
  v_cancelados  jsonb;
  v_tienda_id   integer;
  v_tienda_nom  text;
  v_tienda      jsonb := null;
  v_email_nuevo text := 'eliminada-' || p_id::text || '@cuenta-eliminada.invalid';
begin
  -- Se bloquea la fila: nadie puede crear una tienda, un pedido ni una
  -- dirección para esta cuenta hasta que esto termine.
  select * into v_u from public.usuarios where id = p_id for update;

  if not found then
    if exists (select 1 from auth.users where id = p_id) then
      return jsonb_build_object('ok', false, 'motivos', '["SIN_PERFIL"]'::jsonb);
    end if;
    return jsonb_build_object('ok', true, 'resultado', 'ya_cerrada');
  end if;

  if v_u.cerrada_en is not null then
    return jsonb_build_object('ok', true, 'resultado', 'ya_cerrada');
  end if;

  perform 1 from public.pedidos where comprador_id = p_id for update;
  perform 1 from public.vendedores where usuario_id = p_id for update;
  perform 1 from public.pedidos
   where vendedor_id in (select id from public.vendedores where usuario_id = p_id and cerrada_en is null)
     for update;

  -- Las verificaciones, dentro de la misma transacción que las escrituras.
  v_eval := privado.evaluar_eliminar_cuenta(p_id);
  if jsonb_array_length(v_eval -> 'motivos') > 0 then
    return jsonb_build_object('ok', false, 'motivos', v_eval -> 'motivos');
  end if;

  v_emails := array(
    select distinct lower(btrim(e))
    from unnest(array[v_u.email, (select u.email from auth.users u where u.id = p_id)]) as e
    where nullif(btrim(e), '') is not null
  );

  -- Los pedidos de comprador que nunca llegaron a un pago se cancelan (no se
  -- borran): sus links vencen solos.
  with c as (
    update public.pedidos
       set estado = 'cancelado', cancelado_motivo = 'cuenta_eliminada', actualizado_en = now()
     where comprador_id = p_id
       and estado in ('pendiente', 'rechazado')
    returning id, vendedor_id, mp_preference_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'vendedor_id', vendedor_id, 'mp_preference_id', mp_preference_id) order by id),
         '[]'::jsonb)
  into v_cancelados
  from c;

  -- La tienda (pausada: si estuviera activa, la evaluación ya lo frenó). Se
  -- cierra siempre, con pedidos o sin ellos.
  select id, nombre_negocio into v_tienda_id, v_tienda_nom
    from public.vendedores
   where usuario_id = p_id and cerrada_en is null
   order by id
   limit 1;

  if v_tienda_id is not null then
    update public.pedidos
       set estado = 'cancelado', cancelado_motivo = 'tienda_cerrada', actualizado_en = now()
     where vendedor_id = v_tienda_id
       and estado = 'pendiente';

    perform privado.cerrar_tienda(v_tienda_id);
    v_tienda := jsonb_build_object('id', v_tienda_id, 'nombre', nullif(btrim(v_tienda_nom), ''), 'accion', 'cerrada');
  end if;

  -- La copia de lo que auth tiene de la cuenta, antes de tocarlo. Sin la
  -- contraseña ni los tokens de un solo uso.
  insert into privado.cuentas_cerradas (usuario_id, auth_usuario, auth_identidades)
  select u.id,
         to_jsonb(u) - array['encrypted_password', 'confirmation_token', 'recovery_token',
                             'email_change_token_new', 'email_change_token_current',
                             'phone_change_token', 'reauthentication_token'],
         coalesce((select jsonb_agg(to_jsonb(i)) from auth.identities i where i.user_id = p_id), '[]'::jsonb)
    from auth.users u
   where u.id = p_id
  on conflict (usuario_id) do nothing;

  -- La cuenta queda cerrada. Nada de usuarios se vacía.
  update public.usuarios
     set es_admin = false, cerrada_en = now(), actualizado_en = now()
   where id = p_id;

  -- auth: que no pueda entrar, y que el mismo mail (o la misma cuenta de
  -- Google) pueda crear una cuenta nueva.
  delete from auth.flow_state     where user_id::text = p_id::text;
  delete from auth.refresh_tokens where user_id::text = p_id::text;
  delete from auth.identities           where user_id = p_id;
  delete from auth.sessions             where user_id = p_id;
  delete from auth.one_time_tokens      where user_id = p_id;
  delete from auth.mfa_factors          where user_id = p_id;
  delete from auth.oauth_consents       where user_id = p_id;
  delete from auth.oauth_authorizations where user_id = p_id;
  delete from auth.webauthn_credentials where user_id = p_id;
  delete from auth.webauthn_challenges  where user_id = p_id;

  update auth.users
     set email = v_email_nuevo, phone = null,
         raw_user_meta_data = '{}'::jsonb, raw_app_meta_data = '{}'::jsonb,
         encrypted_password = '', email_change = '', phone_change = '',
         last_sign_in_at = null,
         banned_until = now() + interval '100 years', updated_at = now()
   where id = p_id;

  return jsonb_build_object(
    'ok', true, 'resultado', 'cerrada',
    'emails', to_jsonb(v_emails), 'nombre', nullif(btrim(v_u.nombre), ''),
    'pedidos_cancelados', v_cancelados, 'tienda', v_tienda);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Fuera los disparadores que borraban o soltaban datos
-- ---------------------------------------------------------------------------
drop trigger if exists denuncias_sin_duena_al_cerrar_cuenta on public.usuarios;
drop trigger if exists resenas_sin_duena_al_cerrar_cuenta on public.usuarios;
drop trigger if exists ciudades_pedidas_borrar_al_cerrar_cuenta on public.usuarios;
drop trigger if exists servicios_interesados_borrar_al_cerrar_cuenta on public.usuarios;
drop trigger if exists servicios_interesados_borrar_al_borrar_cuenta on public.usuarios;
drop trigger if exists codigos_email_borrar_al_cerrar_cuenta on public.usuarios;

drop function if exists privado.denuncias_sin_duena_al_cerrar_cuenta();
drop function if exists privado.resenas_sin_duena_al_cerrar_cuenta();
drop function if exists privado.ciudades_pedidas_borrar_al_cerrar_cuenta();
drop function if exists privado.servicios_interesados_borrar_al_cerrar_cuenta();
drop function if exists privado.codigos_email_borrar_al_cerrar_cuenta();

-- ---------------------------------------------------------------------------
-- 7. La suscripción conserva el mail de quien pagaba
-- ---------------------------------------------------------------------------
create or replace function privado.vendedores_sin_suscripcion_viva()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' or (old.cerrada_en is null and new.cerrada_en is not null) then
    if exists (select 1 from public.vendedor_suscripciones
                where vendedor_id = old.id and estado in ('creando', 'pending', 'authorized', 'paused')) then
      raise exception 'La tienda % tiene una suscripción viva en Mercado Pago: hay que cancelarla antes.', old.id
        using errcode = 'BS423';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permisos (los de siempre: solo service_role)
-- ---------------------------------------------------------------------------
revoke all on function privado.cerrar_tienda(integer) from public, anon, authenticated;
revoke all on function privado.cerrar_cuenta(uuid) from public, anon, authenticated;
revoke all on function privado.vendedores_sin_suscripcion_viva() from public, anon, authenticated;
grant execute on function privado.cerrar_cuenta(uuid) to service_role;

commit;

-- ============================================================================
-- Verificación (una sola fila). Tiene que dar: tabla true, indice true,
-- email_key false, limpiar false, disparadores 0, cerrar_tienda_limpia true,
-- cerrar_cuenta_sin_borrar true, payer_email false, anon_lee_copia false.
-- ============================================================================
-- select to_regclass('privado.cuentas_cerradas') is not null as tabla,
--        to_regclass('public.usuarios_email_abierta_unico') is not null as indice,
--        exists (select 1 from pg_constraint where conname = 'usuarios_email_key') as email_key,
--        to_regprocedure('privado.columnas_a_limpiar_tienda()') is not null as limpiar,
--        (select count(*) from pg_trigger where tgrelid = 'public.usuarios'::regclass
--          and tgname in ('denuncias_sin_duena_al_cerrar_cuenta', 'resenas_sin_duena_al_cerrar_cuenta',
--                         'ciudades_pedidas_borrar_al_cerrar_cuenta', 'servicios_interesados_borrar_al_cerrar_cuenta',
--                         'servicios_interesados_borrar_al_borrar_cuenta', 'codigos_email_borrar_al_cerrar_cuenta')) as disparadores,
--        position('vendedor_planes' in pg_get_functiondef('privado.cerrar_tienda(integer)'::regprocedure)) = 0 as cerrar_tienda_limpia,
--        position('delete from auth.users' in pg_get_functiondef('privado.cerrar_cuenta(uuid)'::regprocedure)) = 0
--          and position('delete from public.direcciones' in pg_get_functiondef('privado.cerrar_cuenta(uuid)'::regprocedure)) = 0 as cerrar_cuenta_sin_borrar,
--        position('payer_email' in pg_get_functiondef('privado.vendedores_sin_suscripcion_viva()'::regprocedure)) > 0 as payer_email,
--        has_table_privilege('anon', 'privado.cuentas_cerradas', 'select') as anon_lee_copia;

-- ============================================================================
-- Deshacer: restaurar la copia de seguridad previa (las funciones viejas
-- están en esquema.sql de esa copia) o volver a correr, en orden, las
-- secciones de cerrar_cuenta y cerrar_tienda de la 046 y la 031, los
-- disparadores de la 035, 037, 044, 053, 056 y la sección 4 de la 048, y
-- recrear usuarios_email_key (falla si ya hay dos cuentas con el mismo mail:
-- una cerrada y una nueva). privado.cuentas_cerradas se puede dejar.
-- ============================================================================
