-- ============================================================================
-- Bahía Shops · 067 · A nombre de quién está el CUIT, e historial de cuentas
-- de Mercado Pago con su documento (tanda 5a del relevamiento «conservar datos»)
--
-- Correr entero. Va en transacción: si algo falla, no cambia nada. Se puede
-- correr dos veces. Correr ANTES de publicar el código de la tanda 5a.
--
-- Qué deja hecho:
--   1. vendedores_privado.cuit_titular ('propio' | 'tercero') y
--      .cuit_titular_nombre (razón social o nombre del titular, si es de una
--      empresa o de otra persona). Las tiendas de antes quedan en null.
--   2. privado.guardar_cuit con dos parámetros más (titular y nombre). La
--      versión de cuatro parámetros (la que usa el código publicado hoy) sigue
--      existiendo hasta que se publique el código nuevo. Reglas nuevas:
--        titular_empresa  un CUIT de empresa (30, 33, 34) no puede ser «propio»
--        no_coincide_dni  «propio», CUIT de persona y la cuenta tiene un DNI
--                         que no es el del medio del CUIT
--        falta_titular    «tercero» sin razón social / nombre (2 a 120)
--   3. public.vendedores_cuentas_mp: una fila por cada vez que la tienda
--      conecta una cuenta de Mercado Pago, sin pisar las anteriores. Guarda
--      qué cuenta era, cuándo se conectó (y se desconectó), el documento que
--      informa Mercado Pago (tipo y número, y el CUIT y la razón social si es
--      una empresa), el CUIT de la tienda en ese momento y el resultado de
--      compararlos: coincide | no_coincide | sin_cuit | sin_datos. Y si el
--      admin ya lo revisó. RLS activo, sin permisos para anon ni
--      authenticated: solo servidor y admin.
--   3b. privado.cerrar_tienda (058) también anota la desconexión en ese
--      historial (los tokens se siguen borrando: son credenciales).
--   4. privado.borrar_tienda (solo «Borrar tienda de prueba») borra también
--      esas filas.
-- ============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. El titular del CUIT
-- ---------------------------------------------------------------------------
alter table public.vendedores_privado
  add column if not exists cuit_titular text,
  add column if not exists cuit_titular_nombre text;

alter table public.vendedores_privado drop constraint if exists vendedores_privado_cuit_titular_valido;
alter table public.vendedores_privado add constraint vendedores_privado_cuit_titular_valido
  check (cuit_titular is null or cuit_titular in ('propio', 'tercero'));
alter table public.vendedores_privado drop constraint if exists vendedores_privado_cuit_titular_nombre_largo;
alter table public.vendedores_privado add constraint vendedores_privado_cuit_titular_nombre_largo
  check (cuit_titular_nombre is null or char_length(cuit_titular_nombre) between 2 and 120);

-- ---------------------------------------------------------------------------
-- 2. Guardar el CUIT con su titular
-- ---------------------------------------------------------------------------
create or replace function privado.guardar_cuit(p_vendedor integer, p_cuit text, p_usuario uuid,
                                                p_solo_verificar boolean, p_titular text, p_titular_nombre text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cuit text := regexp_replace(coalesce(p_cuit, ''), '[^0-9]', '', 'g');
  v_nombre text := nullif(btrim(regexp_replace(coalesce(p_titular_nombre, ''), '\s+', ' ', 'g')), '');
  v_dni text;
  v_actual text;
begin
  if not privado.cuit_valido(v_cuit) then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;
  if p_titular is null or p_titular not in ('propio', 'tercero') then
    return jsonb_build_object('ok', false, 'motivo', 'falta_titular');
  end if;
  if p_titular = 'propio' then
    if substr(v_cuit, 1, 2) in ('30', '33', '34') then
      return jsonb_build_object('ok', false, 'motivo', 'titular_empresa');
    end if;
    select dni into v_dni from public.usuarios_privado where usuario_id = p_usuario;
    if v_dni is not null and substr(v_cuit, 3, 8)::bigint <> v_dni::bigint then
      return jsonb_build_object('ok', false, 'motivo', 'no_coincide_dni');
    end if;
    v_nombre := null;
  elsif v_nombre is null or char_length(v_nombre) not between 2 and 120 then
    return jsonb_build_object('ok', false, 'motivo', 'falta_titular');
  end if;

  perform pg_advisory_xact_lock(hashtext('cuit:' || v_cuit));

  if exists (select 1 from public.usuarios where id = p_usuario and cerrada_en is not null) then
    return jsonb_build_object('ok', false, 'motivo', 'cuenta_cerrada');
  end if;

  if p_vendedor is not null then
    if not exists (select 1 from public.vendedores where id = p_vendedor and usuario_id = p_usuario) then
      return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;
    select cuit into v_actual from public.vendedores_privado where vendedor_id = p_vendedor;
    if v_actual is not null and v_actual <> v_cuit then
      return jsonb_build_object('ok', false, 'motivo', 'ya_cargado');
    end if;
  end if;

  if exists (select 1 from public.vendedores_privado vp
               join public.vendedores v on v.id = vp.vendedor_id
              where vp.cuit = v_cuit and v.cerrada_en is null
                and vp.vendedor_id is distinct from p_vendedor) then
    return jsonb_build_object('ok', false, 'motivo', 'en_uso');
  end if;

  if p_solo_verificar or p_vendedor is null then
    return jsonb_build_object('ok', true, 'cuit', v_cuit);
  end if;

  -- Si ya tenía este mismo CUIT (y quizás sin titular, de antes), se completa
  -- el titular; nunca se cambia un CUIT distinto (ya_cargado, arriba).
  insert into public.vendedores_privado (vendedor_id, cuit, cuit_cargado_en, cuit_titular, cuit_titular_nombre, actualizado_en)
  values (p_vendedor, v_cuit, now(), p_titular, v_nombre, now())
  on conflict (vendedor_id) do update
    set cuit = excluded.cuit,
        cuit_cargado_en = coalesce(public.vendedores_privado.cuit_cargado_en, now()),
        cuit_titular = excluded.cuit_titular,
        cuit_titular_nombre = excluded.cuit_titular_nombre,
        actualizado_en = now();

  return jsonb_build_object('ok', true, 'cuit', v_cuit);
end;
$$;

create or replace function public.rpc_guardar_cuit(p_vendedor integer, p_cuit text, p_usuario uuid,
                                                   p_solo_verificar boolean, p_titular text, p_titular_nombre text)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.guardar_cuit(p_vendedor, p_cuit, p_usuario, p_solo_verificar, p_titular, p_titular_nombre) $$;

revoke all on function privado.guardar_cuit(integer, text, uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.rpc_guardar_cuit(integer, text, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.rpc_guardar_cuit(integer, text, uuid, boolean, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Historial de cuentas de Mercado Pago, con su documento
-- ---------------------------------------------------------------------------
create table if not exists public.vendedores_cuentas_mp (
  id bigint generated always as identity primary key,
  vendedor_id integer not null references public.vendedores(id) on delete restrict,
  mp_user_id text,
  mp_nickname text,
  conectada_en timestamptz not null default now(),
  desconectada_en timestamptz,
  origen text not null default 'conexion' check (origen in ('conexion', 'migracion_067')),
  doc_tipo text,
  doc_numero text,
  empresa_cuit text,
  empresa_razon_social text,
  cuit_tienda text,
  comparacion text not null check (comparacion in ('coincide', 'no_coincide', 'sin_cuit', 'sin_datos')),
  comparado_en timestamptz not null default now(),
  revisado_en timestamptz,
  revisado_por uuid references public.usuarios(id) on delete restrict,
  revisado_nota text check (revisado_nota is null or char_length(revisado_nota) <= 500)
);
create index if not exists vendedores_cuentas_mp_vendedor on public.vendedores_cuentas_mp (vendedor_id, conectada_en desc);
create index if not exists vendedores_cuentas_mp_pendientes on public.vendedores_cuentas_mp (comparado_en)
  where comparacion = 'no_coincide' and revisado_en is null;

comment on table public.vendedores_cuentas_mp is
  'Cada cuenta de Mercado Pago que conectó cada tienda (una fila por conexión, sin pisar las anteriores), con el documento que informa Mercado Pago y su comparación con el CUIT de la tienda. Solo servidor y admin.';

alter table public.vendedores_cuentas_mp enable row level security;
revoke all on table public.vendedores_cuentas_mp from public, anon, authenticated;
grant select, insert, update on table public.vendedores_cuentas_mp to service_role;

-- ---------------------------------------------------------------------------
-- 3b. Cerrar una tienda (058) también anota la desconexión en el historial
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
  -- guardarlos es un riesgo. Qué cuenta era queda en vendedores_cuentas_mp.
  delete from public.mercadopago_cuentas where vendedor_id = p_vendedor_id;
  update public.vendedores_cuentas_mp
     set desconectada_en = now()
   where vendedor_id = p_vendedor_id and desconectada_en is null;

  return jsonb_build_object('productos_borrados', 0);
end;
$$;

revoke all on function privado.cerrar_tienda(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Borrar tienda de prueba
-- ---------------------------------------------------------------------------
create or replace function privado.borrar_tienda(p_vendedor_id integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tabla text;
  v_productos integer;
begin
  v_productos := privado.borrar_productos(array(
    select id from public.productos where vendedor_id = p_vendedor_id));

  if to_regclass('public.resenas') is not null then
    delete from public.resenas where vendedor_id = p_vendedor_id;
  end if;
  if to_regclass('public.plan_caidas') is not null then
    delete from public.plan_caidas where vendedor_id = p_vendedor_id;
  end if;

  foreach v_tabla in array array['vendedor_sellos', 'mercadopago_cuentas', 'vendedor_bloqueos', 'envio_zona_fallas',
                                 'vendedor_comisiones', 'vendedor_planes', 'vendedores_privado', 'vendedores_cuentas_mp']
  loop
    if to_regclass('public.' || v_tabla) is not null then
      execute format('delete from public.%I where vendedor_id = $1', v_tabla) using p_vendedor_id;
    end if;
  end loop;

  delete from public.vendedores where id = p_vendedor_id;

  return jsonb_build_object('productos_borrados', v_productos);
end;
$$;

revoke all on function privado.borrar_tienda(integer) from public, anon, authenticated;

commit;

-- ============================================================================
-- Verificación (permisos con has_*_privilege para anon y authenticated: todo
-- false; service_role puede guardar).
-- ============================================================================
-- select has_table_privilege('anon', 'public.vendedores_cuentas_mp', 'select') as anon_lee_historial,
--        has_table_privilege('authenticated', 'public.vendedores_cuentas_mp', 'select') as auth_lee_historial,
--        has_table_privilege('authenticated', 'public.vendedores_cuentas_mp', 'insert') as auth_inserta_historial,
--        has_column_privilege('authenticated', 'public.vendedores_privado', 'cuit_titular_nombre', 'select') as auth_lee_titular,
--        has_function_privilege('authenticated', 'public.rpc_guardar_cuit(integer, text, uuid, boolean, text, text)', 'execute') as auth_guarda_cuit,
--        has_function_privilege('service_role', 'public.rpc_guardar_cuit(integer, text, uuid, boolean, text, text)', 'execute') as service_role_guarda,
--        (select relrowsecurity from pg_class where oid = 'public.vendedores_cuentas_mp'::regclass) as rls,
--        position('vendedores_cuentas_mp' in pg_get_functiondef('privado.borrar_tienda(integer)'::regprocedure)) > 0 as borrar_tienda;

-- ============================================================================
-- Deshacer: drop function rpc_guardar_cuit / guardar_cuit de seis parámetros
-- (la de cuatro sigue); volver a correr borrar_tienda de la 061. La tabla y
-- las columnas nuevas se pueden dejar o borrar.
-- ============================================================================
