-- ============================================================================
-- Bahía Shops · 068 · Registro de acciones del admin, candado de «borrar
-- tienda de prueba», cambiar DNI y CUIT desde el admin, y nada de lo que
-- borraba el admin se pierde (tanda 5b del relevamiento «conservar datos»)
--
-- Correr entero. Va en transacción: si algo falla, no cambia nada. Se puede
-- correr dos veces. No borra ninguna tienda.
--
-- Qué deja hecho:
--   1. privado.acciones_admin: cada acción del admin que toca datos de
--      personas o tiendas (quién, qué, sobre qué, cuándo y el detalle, con
--      el valor de antes cuando cambia algo). No se edita ni se borra.
--   2. privado.ajustes: interruptores. 'borrar_tiendas_de_prueba' nace
--      encendido. Para apagar el borrado después del lanzamiento:
--        update privado.ajustes set valor = false, actualizado_en = now()
--         where clave = 'borrar_tiendas_de_prueba';
--   3. vendedores.prueba_marcada_en / prueba_marcada_por: la tienda que el
--      admin marcó como de prueba. El navegador no las lee.
--   4. Borrar una tienda de prueba, con candado: solo si está marcada y el
--      interruptor está encendido. Puede tener ventas pagadas. Antes de
--      borrar, queda en el registro: la fila de la tienda, quién la borró y
--      cuántos pedidos, productos y reseñas tenía. La versión vieja (sin
--      admin), que usa el código publicado, ya no borra nada.
--   5. Cambiar el DNI de una cuenta y el CUIT de una tienda desde el admin,
--      con motivo. El valor de antes queda en el registro.
--   6. Interesados de Servicios: el admin ya no los borra, los descarta
--      (descartado_en, descartado_por). Siguen guardados. Si alguien
--      descartado se vuelve a anotar con el mismo mail, vuelve a la lista
--      como nuevo, con la marca de cuándo se lo había descartado.
--   7. Planes especiales: antes de quitar uno (el admin lo borra de
--      vendedor_planes), se copia a privado.vendedor_planes_historial.
-- ============================================================================
begin;

create schema if not exists privado;

-- ---------------------------------------------------------------------------
-- 1. Registro de acciones del admin
-- ---------------------------------------------------------------------------
create table if not exists privado.acciones_admin (
  id bigint generated always as identity primary key,
  admin_id uuid,
  accion text not null,
  objeto_tipo text not null,
  objeto_id text,
  detalle jsonb not null default '{}'::jsonb,
  ocurrio_en timestamptz not null default now()
);
create index if not exists acciones_admin_objeto on privado.acciones_admin (objeto_tipo, objeto_id, ocurrio_en desc);

comment on table privado.acciones_admin is
  'Cada acción del admin que toca datos de personas o tiendas: quién, qué, sobre qué, cuándo y el detalle (con el valor de antes). No se edita ni se borra.';

drop trigger if exists acciones_admin_no_se_tocan on privado.acciones_admin;
create trigger acciones_admin_no_se_tocan before update or delete on privado.acciones_admin
  for each row execute function privado.no_se_toca();

create or replace function privado.registrar_accion_admin(p_admin uuid, p_accion text, p_objeto_tipo text,
                                                          p_objeto_id text, p_detalle jsonb default '{}'::jsonb)
returns bigint
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into privado.acciones_admin (admin_id, accion, objeto_tipo, objeto_id, detalle)
  values (p_admin, p_accion, p_objeto_tipo, p_objeto_id, coalesce(p_detalle, '{}'::jsonb))
  returning id;
$$;

-- ---------------------------------------------------------------------------
-- 2. Interruptores
-- ---------------------------------------------------------------------------
create table if not exists privado.ajustes (
  clave text primary key,
  valor boolean not null,
  descripcion text,
  actualizado_en timestamptz not null default now()
);

insert into privado.ajustes (clave, valor, descripcion)
values ('borrar_tiendas_de_prueba', true,
        'Si el admin puede borrar tiendas marcadas como de prueba. Apagar después del lanzamiento.')
on conflict (clave) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Tiendas marcadas como de prueba
-- ---------------------------------------------------------------------------
alter table public.vendedores
  add column if not exists prueba_marcada_en timestamptz,
  add column if not exists prueba_marcada_por uuid references public.usuarios(id) on delete restrict;

-- El navegador lee vendedores por columna: estas dos no tienen grant.
revoke select (prueba_marcada_en, prueba_marcada_por) on public.vendedores from anon, authenticated;

create or replace function privado.marcar_tienda_prueba(p_vendedor integer, p_admin uuid, p_marcar boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_antes timestamptz;
begin
  select prueba_marcada_en into v_antes from public.vendedores where id = p_vendedor for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;

  update public.vendedores
     set prueba_marcada_en = case when p_marcar then coalesce(prueba_marcada_en, now()) end,
         prueba_marcada_por = case when p_marcar then coalesce(prueba_marcada_por, p_admin) end
   where id = p_vendedor;

  perform privado.registrar_accion_admin(p_admin,
    case when p_marcar then 'marcar_tienda_prueba' else 'desmarcar_tienda_prueba' end,
    'vendedor', p_vendedor::text, jsonb_build_object('antes', v_antes));
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Borrar una tienda de prueba, con candado
-- ---------------------------------------------------------------------------
create or replace function privado.borrar_tienda_de_prueba(p_vendedor_id integer, p_admin uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tienda public.vendedores%rowtype;
  v_pedidos integer;
  v_detalle jsonb;
begin
  if not coalesce((select valor from privado.ajustes where clave = 'borrar_tiendas_de_prueba'), false) then
    return jsonb_build_object('ok', false, 'motivo', 'apagado');
  end if;

  select * into v_tienda from public.vendedores where id = p_vendedor_id for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if v_tienda.prueba_marcada_en is null then
    return jsonb_build_object('ok', false, 'motivo', 'no_marcada');
  end if;

  perform 1 from public.pedidos where vendedor_id = p_vendedor_id for update;

  -- Lo que se va, antes de borrarlo: al registro.
  v_detalle := jsonb_build_object(
    'tienda', to_jsonb(v_tienda),
    'pedidos', (select count(*) from public.pedidos where vendedor_id = p_vendedor_id),
    'pedidos_con_pago', (select count(*) from public.pedidos where vendedor_id = p_vendedor_id
                          and nullif(btrim(coalesce(mp_payment_id, '')), '') is not null),
    'productos', (select count(*) from public.productos where vendedor_id = p_vendedor_id),
    'resenas', (select count(*) from public.resenas where vendedor_id = p_vendedor_id)
  );
  perform privado.registrar_accion_admin(p_admin, 'borrar_tienda_prueba', 'vendedor', p_vendedor_id::text, v_detalle);

  if to_regclass('public.pagos_dobles') is not null then
    delete from public.pagos_dobles
     where pedido_id in (select id from public.pedidos where vendedor_id = p_vendedor_id);
  end if;
  if to_regclass('public.resenas') is not null then
    delete from public.resenas
     where pedido_id in (select id from public.pedidos where vendedor_id = p_vendedor_id);
  end if;
  delete from public.pedidos_privado
   where pedido_id in (select id from public.pedidos where vendedor_id = p_vendedor_id);
  delete from public.pedido_items
   where pedido_id in (select id from public.pedidos where vendedor_id = p_vendedor_id)
      or producto_id in (select id from public.productos where vendedor_id = p_vendedor_id);
  delete from public.pedidos where vendedor_id = p_vendedor_id;
  get diagnostics v_pedidos = row_count;

  perform privado.borrar_tienda(p_vendedor_id);

  return jsonb_build_object('ok', true, 'id', p_vendedor_id, 'nombre', v_tienda.nombre_negocio, 'pedidos_borrados', v_pedidos);
end;
$$;

-- La versión vieja (sin admin) ya no borra nada: el código publicado hasta el
-- push la llama, y no tiene que poder saltear el candado.
create or replace function privado.borrar_tienda_de_prueba(p_vendedor_id integer)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$ select jsonb_build_object('ok', false, 'motivo', 'falta_admin') $$;

create or replace function public.rpc_borrar_tienda_de_prueba(p_vendedor_id integer, p_admin_id uuid)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.borrar_tienda_de_prueba(p_vendedor_id, p_admin_id) $$;

create or replace function public.rpc_marcar_tienda_prueba(p_vendedor_id integer, p_admin_id uuid, p_marcar boolean)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.marcar_tienda_prueba(p_vendedor_id, p_admin_id, p_marcar) $$;

create or replace function public.rpc_borrar_tiendas_de_prueba_activo()
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select valor from privado.ajustes where clave = 'borrar_tiendas_de_prueba'), false) $$;

-- ---------------------------------------------------------------------------
-- 5. Cambiar DNI y CUIT desde el admin
-- ---------------------------------------------------------------------------
create or replace function privado.admin_cambiar_dni(p_usuario uuid, p_dni text, p_admin uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_dni text := regexp_replace(coalesce(p_dni, ''), '[^0-9]', '', 'g');
  v_antes text;
begin
  if char_length(btrim(coalesce(p_motivo, ''))) < 3 then
    return jsonb_build_object('ok', false, 'motivo', 'falta_motivo');
  end if;
  if not privado.dni_valido(v_dni) then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if not exists (select 1 from public.usuarios where id = p_usuario) then
    return jsonb_build_object('ok', false, 'motivo', 'no_existe');
  end if;

  select dni into v_antes from public.usuarios_privado where usuario_id = p_usuario;
  if v_antes = v_dni then return jsonb_build_object('ok', true, 'sin_cambios', true); end if;

  begin
    insert into public.usuarios_privado (usuario_id, dni, dni_cargado_en, actualizado_en)
    values (p_usuario, v_dni, now(), now())
    on conflict (usuario_id) do update set dni = excluded.dni, dni_cargado_en = now(), actualizado_en = now();
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'motivo', 'en_uso');
  end;

  perform privado.registrar_accion_admin(p_admin, 'cambiar_dni', 'usuario', p_usuario::text,
    jsonb_build_object('antes', v_antes, 'despues', v_dni, 'motivo', btrim(p_motivo)));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function privado.admin_cambiar_cuit(p_vendedor integer, p_cuit text, p_titular text,
                                                      p_titular_nombre text, p_admin uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cuit text := regexp_replace(coalesce(p_cuit, ''), '[^0-9]', '', 'g');
  v_nombre text := nullif(btrim(regexp_replace(coalesce(p_titular_nombre, ''), '\s+', ' ', 'g')), '');
  v_usuario uuid;
  v_dni text;
  v_antes record;
begin
  if char_length(btrim(coalesce(p_motivo, ''))) < 3 then
    return jsonb_build_object('ok', false, 'motivo', 'falta_motivo');
  end if;
  if not privado.cuit_valido(v_cuit) then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  select usuario_id into v_usuario from public.vendedores where id = p_vendedor;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;

  if p_titular is null or p_titular not in ('propio', 'tercero') then
    return jsonb_build_object('ok', false, 'motivo', 'falta_titular');
  end if;
  if p_titular = 'propio' then
    if substr(v_cuit, 1, 2) in ('30', '33', '34') then
      return jsonb_build_object('ok', false, 'motivo', 'titular_empresa');
    end if;
    select dni into v_dni from public.usuarios_privado where usuario_id = v_usuario;
    if v_dni is not null and substr(v_cuit, 3, 8)::bigint <> v_dni::bigint then
      return jsonb_build_object('ok', false, 'motivo', 'no_coincide_dni');
    end if;
    v_nombre := null;
  elsif v_nombre is null or char_length(v_nombre) not between 2 and 120 then
    return jsonb_build_object('ok', false, 'motivo', 'falta_titular');
  end if;

  select cuit, cuit_titular, cuit_titular_nombre into v_antes from public.vendedores_privado where vendedor_id = p_vendedor;

  begin
    insert into public.vendedores_privado (vendedor_id, cuit, cuit_cargado_en, cuit_titular, cuit_titular_nombre, actualizado_en)
    values (p_vendedor, v_cuit, now(), p_titular, v_nombre, now())
    on conflict (vendedor_id) do update
      set cuit = excluded.cuit, cuit_cargado_en = now(), cuit_titular = excluded.cuit_titular,
          cuit_titular_nombre = excluded.cuit_titular_nombre, actualizado_en = now();
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'motivo', 'en_uso');
  end;

  perform privado.registrar_accion_admin(p_admin, 'cambiar_cuit', 'vendedor', p_vendedor::text,
    jsonb_build_object('antes', jsonb_build_object('cuit', v_antes.cuit, 'titular', v_antes.cuit_titular, 'titular_nombre', v_antes.cuit_titular_nombre),
                       'despues', jsonb_build_object('cuit', v_cuit, 'titular', p_titular, 'titular_nombre', v_nombre),
                       'motivo', btrim(p_motivo)));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.rpc_admin_cambiar_dni(p_usuario uuid, p_dni text, p_admin_id uuid, p_motivo text)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.admin_cambiar_dni(p_usuario, p_dni, p_admin_id, p_motivo) $$;

create or replace function public.rpc_admin_cambiar_cuit(p_vendedor integer, p_cuit text, p_titular text,
                                                         p_titular_nombre text, p_admin_id uuid, p_motivo text)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.admin_cambiar_cuit(p_vendedor, p_cuit, p_titular, p_titular_nombre, p_admin_id, p_motivo) $$;

create or replace function public.rpc_registrar_accion_admin(p_admin_id uuid, p_accion text, p_objeto_tipo text,
                                                             p_objeto_id text, p_detalle jsonb default '{}'::jsonb)
returns bigint language sql security definer set search_path = public, pg_temp
as $$ select privado.registrar_accion_admin(p_admin_id, p_accion, p_objeto_tipo, p_objeto_id, p_detalle) $$;

-- ---------------------------------------------------------------------------
-- 6. Interesados de Servicios: descartar en vez de borrar
-- ---------------------------------------------------------------------------
alter table public.servicios_interesados
  add column if not exists descartado_en timestamptz,
  add column if not exists descartado_por uuid references public.usuarios(id) on delete restrict,
  add column if not exists descartado_antes_en timestamptz,
  add column if not exists reanotado_en timestamptz,
  add column if not exists rubro_anterior text;

-- Si alguien descartado se vuelve a anotar con el mismo mail, vuelve a la
-- lista como nuevo (reanotado_en), con la marca de cuándo se lo había
-- descartado (descartado_antes_en; quién lo descartó queda en el registro
-- del admin). Si cambió de rubro, el anterior queda en rubro_anterior. La
-- fecha de la primera anotación (creado_en) no se toca. Si no estaba
-- descartado, no cambia nada (como antes).
create or replace function privado.registrar_interes_servicios(p_email text, p_rubro text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tope constant integer := 100;
  v_inicio_del_dia timestamptz :=
    date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires')
      at time zone 'America/Argentina/Buenos_Aires';
  v_hoy integer;
  v_email text := lower(btrim(p_email));
  v_rubro text := btrim(p_rubro);
begin
  perform pg_advisory_xact_lock(hashtext('servicios_interesados'));

  select count(*) into v_hoy
    from public.servicios_interesados
   where creado_en >= v_inicio_del_dia or reanotado_en >= v_inicio_del_dia;

  if v_hoy >= v_tope then
    return jsonb_build_object('ok', false, 'motivo', 'tope');
  end if;

  insert into public.servicios_interesados (email, rubro)
  values (v_email, v_rubro)
  on conflict (email) do update
    set descartado_antes_en = public.servicios_interesados.descartado_en,
        descartado_en = null,
        descartado_por = null,
        reanotado_en = now(),
        rubro_anterior = case when public.servicios_interesados.rubro is distinct from excluded.rubro
                              then public.servicios_interesados.rubro
                              else public.servicios_interesados.rubro_anterior end,
        rubro = excluded.rubro
    where public.servicios_interesados.descartado_en is not null;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function privado.registrar_interes_servicios(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Planes especiales: copia antes de quitarlos
-- ---------------------------------------------------------------------------
create table if not exists privado.vendedor_planes_historial (
  id bigint generated always as identity primary key,
  vendedor_id integer not null,
  plan jsonb not null,
  quitado_en timestamptz not null default now()
);

comment on table privado.vendedor_planes_historial is
  'Copia de cada plan especial quitado (la fila de vendedor_planes tal como estaba). Solo admin y servidor.';

create or replace function privado.vendedor_planes_guardar_al_quitar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into privado.vendedor_planes_historial (vendedor_id, plan) values (old.vendedor_id, to_jsonb(old));
  return old;
end;
$$;

drop trigger if exists vendedor_planes_guardar_al_quitar on public.vendedor_planes;
create trigger vendedor_planes_guardar_al_quitar before delete on public.vendedor_planes
  for each row execute function privado.vendedor_planes_guardar_al_quitar();

-- ---------------------------------------------------------------------------
-- Permisos: todo solo para service_role
-- ---------------------------------------------------------------------------
revoke all on table privado.acciones_admin, privado.ajustes, privado.vendedor_planes_historial from public, anon, authenticated;
grant select on table privado.acciones_admin, privado.ajustes, privado.vendedor_planes_historial to service_role;

revoke all on function privado.registrar_accion_admin(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function privado.marcar_tienda_prueba(integer, uuid, boolean) from public, anon, authenticated;
revoke all on function privado.borrar_tienda_de_prueba(integer, uuid) from public, anon, authenticated;
revoke all on function privado.borrar_tienda_de_prueba(integer) from public, anon, authenticated;
revoke all on function privado.admin_cambiar_dni(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function privado.admin_cambiar_cuit(integer, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function privado.vendedor_planes_guardar_al_quitar() from public, anon, authenticated;

revoke all on function public.rpc_borrar_tienda_de_prueba(integer, uuid) from public, anon, authenticated;
revoke all on function public.rpc_marcar_tienda_prueba(integer, uuid, boolean) from public, anon, authenticated;
revoke all on function public.rpc_borrar_tiendas_de_prueba_activo() from public, anon, authenticated;
revoke all on function public.rpc_admin_cambiar_dni(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.rpc_admin_cambiar_cuit(integer, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.rpc_registrar_accion_admin(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.rpc_borrar_tienda_de_prueba(integer, uuid), public.rpc_marcar_tienda_prueba(integer, uuid, boolean),
  public.rpc_borrar_tiendas_de_prueba_activo(), public.rpc_admin_cambiar_dni(uuid, text, uuid, text),
  public.rpc_admin_cambiar_cuit(integer, text, text, text, uuid, text),
  public.rpc_registrar_accion_admin(uuid, text, text, text, jsonb) to service_role;

commit;

-- ============================================================================
-- Verificación (permisos con has_*_privilege para anon y authenticated: todo
-- false). No se borró ninguna tienda.
-- ============================================================================
-- select has_table_privilege('authenticated', 'privado.acciones_admin', 'select') as auth_lee_registro,
--        has_column_privilege('authenticated', 'public.vendedores', 'prueba_marcada_en', 'select') as auth_lee_prueba,
--        has_column_privilege('anon', 'public.vendedores', 'prueba_marcada_en', 'select') as anon_lee_prueba,
--        has_function_privilege('authenticated', 'public.rpc_borrar_tienda_de_prueba(integer, uuid)', 'execute') as auth_borra,
--        has_function_privilege('authenticated', 'public.rpc_borrar_tienda_de_prueba(integer)', 'execute') as auth_borra_vieja,
--        has_function_privilege('authenticated', 'public.rpc_admin_cambiar_dni(uuid, text, uuid, text)', 'execute') as auth_cambia_dni,
--        (select valor from privado.ajustes where clave = 'borrar_tiendas_de_prueba') as borrado_encendido,
--        privado.borrar_tienda_de_prueba(15) ->> 'motivo' as vieja_sin_admin,
--        (select count(*) from public.vendedores) as tiendas;

-- ============================================================================
-- Deshacer: volver a correr borrar_tienda_de_prueba de la 063 (la de un
-- parámetro); drop de las funciones y rpc nuevas y del disparador de
-- vendedor_planes. Las tablas y columnas nuevas se pueden dejar.
-- ============================================================================
