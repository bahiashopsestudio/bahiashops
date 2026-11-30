-- ============================================================================
-- Bahía Shops · 064 · DNI de las cuentas y CUIT de las tiendas, privados
-- (tanda 4 del relevamiento «conservar datos»)
--
-- Correr entero. Va en transacción: si algo falla, no cambia nada. Se puede
-- correr dos veces. Correr ANTES de publicar el código de la tanda 4.
--
-- Qué deja hecho:
--   1. privado.dni_valido(text) y privado.cuit_valido(text): el formato (DNI:
--      7 u 8 números, desde 1.000.000; CUIT: 11 números, prefijo 20, 23, 24,
--      27, 30, 33 o 34, y dígito verificador).
--   2. public.usuarios_privado: el DNI de cada cuenta. RLS activo, sin
--      políticas ni permisos para anon y authenticated: solo servidor y admin.
--   3. vendedores_privado.cuit (junto con la dirección, 061). No es
--      obligatorio en la base: las tiendas de antes no lo tienen.
--   4. pedidos_privado.comprador_dni y .vendedor_cuit: copiados en cada compra.
--   5. privado.guardar_dni(cuenta, dni, solo_verificar) y
--      privado.guardar_cuit(tienda, cuit, cuenta, solo_verificar): la única
--      forma de escribirlos (desde el servidor, con sus puertas public.rpc_*).
--      Devuelven { ok } o { ok: false, motivo }:
--        invalido        no pasa el formato
--        en_uso          lo tiene otra cuenta abierta / otra tienda sin cerrar
--        ya_cargado      la cuenta (o tienda) ya tiene otro: lo cambia el admin
--        cuenta_cerrada  la cuenta está cerrada
--      Único entre cuentas abiertas (y tiendas sin cerrar): quien eliminó su
--      cuenta puede volver con el mismo DNI. Un candado por número evita que
--      dos pedidos a la vez carguen el mismo.
--   6. Dos disparadores que hacen cumplir lo único en la base misma, aunque
--      alguien escriba a mano (sin pasar por guardar_*): un DNI en una sola
--      cuenta abierta y un CUIT en una sola tienda sin cerrar.
--   La columna vieja vendedores.cuit se borra en la 065, DESPUÉS del push:
--   el admin publicado todavía la lee.
-- ============================================================================
begin;

create schema if not exists privado;

-- ---------------------------------------------------------------------------
-- 1. Formatos
-- ---------------------------------------------------------------------------
create or replace function privado.dni_valido(p text)
returns boolean
language sql
immutable
as $$
  select p ~ '^[0-9]{7,8}$' and p::bigint >= 1000000;
$$;

create or replace function privado.cuit_valido(p text)
returns boolean
language plpgsql
immutable
as $$
declare
  v_pesos constant int[] := array[5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  v_suma int := 0;
  v_dv int;
begin
  if p is null or p !~ '^[0-9]{11}$' then return false; end if;
  if substr(p, 1, 2) not in ('20', '23', '24', '27', '30', '33', '34') then return false; end if;
  for i in 1..10 loop
    v_suma := v_suma + substr(p, i, 1)::int * v_pesos[i];
  end loop;
  v_dv := 11 - (v_suma % 11);
  if v_dv = 11 then v_dv := 0; end if;
  if v_dv = 10 then return false; end if;
  return v_dv = substr(p, 11, 1)::int;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. El DNI de cada cuenta
-- ---------------------------------------------------------------------------
create table if not exists public.usuarios_privado (
  usuario_id uuid primary key references public.usuarios(id) on delete restrict,
  dni text,
  dni_cargado_en timestamptz,
  actualizado_en timestamptz not null default now(),
  constraint usuarios_privado_dni_valido check (dni is null or privado.dni_valido(dni))
);
create index if not exists usuarios_privado_dni on public.usuarios_privado (dni);

comment on table public.usuarios_privado is
  'Datos privados de cada cuenta (el DNI). Solo servidor y admin: nunca se muestran a tiendas ni en la web.';

alter table public.usuarios_privado enable row level security;
revoke all on table public.usuarios_privado from public, anon, authenticated;
grant select, insert, update on table public.usuarios_privado to service_role;

-- ---------------------------------------------------------------------------
-- 3. El CUIT de cada tienda
-- ---------------------------------------------------------------------------
alter table public.vendedores_privado
  add column if not exists cuit text,
  add column if not exists cuit_cargado_en timestamptz;

alter table public.vendedores_privado drop constraint if exists vendedores_privado_cuit_valido;
alter table public.vendedores_privado add constraint vendedores_privado_cuit_valido
  check (cuit is null or privado.cuit_valido(cuit));
create index if not exists vendedores_privado_cuit on public.vendedores_privado (cuit);

-- ---------------------------------------------------------------------------
-- 4. En el pedido
-- ---------------------------------------------------------------------------
alter table public.pedidos_privado
  add column if not exists comprador_dni text,
  add column if not exists vendedor_cuit text;

-- ---------------------------------------------------------------------------
-- 5. Guardar
-- ---------------------------------------------------------------------------
create or replace function privado.guardar_dni(p_usuario uuid, p_dni text, p_solo_verificar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_dni text := regexp_replace(coalesce(p_dni, ''), '[^0-9]', '', 'g');
  v_actual text;
begin
  if not privado.dni_valido(v_dni) then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;

  perform pg_advisory_xact_lock(hashtext('dni:' || v_dni));

  if exists (select 1 from public.usuarios where id = p_usuario and cerrada_en is not null) then
    return jsonb_build_object('ok', false, 'motivo', 'cuenta_cerrada');
  end if;

  select dni into v_actual from public.usuarios_privado where usuario_id = p_usuario;
  if v_actual = v_dni then
    return jsonb_build_object('ok', true, 'dni', v_dni);
  end if;
  if v_actual is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ya_cargado');
  end if;

  if exists (select 1 from public.usuarios_privado up
               join public.usuarios u on u.id = up.usuario_id
              where up.dni = v_dni and up.usuario_id <> p_usuario and u.cerrada_en is null) then
    return jsonb_build_object('ok', false, 'motivo', 'en_uso');
  end if;

  if p_solo_verificar then
    return jsonb_build_object('ok', true, 'dni', v_dni);
  end if;

  insert into public.usuarios_privado (usuario_id, dni, dni_cargado_en, actualizado_en)
  values (p_usuario, v_dni, now(), now())
  on conflict (usuario_id) do update
    set dni = excluded.dni, dni_cargado_en = now(), actualizado_en = now();

  return jsonb_build_object('ok', true, 'dni', v_dni);
end;
$$;

-- p_vendedor null: verificar en el alta, antes de que la tienda exista.
create or replace function privado.guardar_cuit(p_vendedor integer, p_cuit text, p_usuario uuid, p_solo_verificar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cuit text := regexp_replace(coalesce(p_cuit, ''), '[^0-9]', '', 'g');
  v_actual text;
begin
  if not privado.cuit_valido(v_cuit) then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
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
    if v_actual = v_cuit then
      return jsonb_build_object('ok', true, 'cuit', v_cuit);
    end if;
    if v_actual is not null then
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

  insert into public.vendedores_privado (vendedor_id, cuit, cuit_cargado_en, actualizado_en)
  values (p_vendedor, v_cuit, now(), now())
  on conflict (vendedor_id) do update
    set cuit = excluded.cuit, cuit_cargado_en = now(), actualizado_en = now();

  return jsonb_build_object('ok', true, 'cuit', v_cuit);
end;
$$;

create or replace function public.rpc_guardar_dni(p_usuario uuid, p_dni text, p_solo_verificar boolean default false)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.guardar_dni(p_usuario, p_dni, p_solo_verificar) $$;

create or replace function public.rpc_guardar_cuit(p_vendedor integer, p_cuit text, p_usuario uuid, p_solo_verificar boolean default false)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.guardar_cuit(p_vendedor, p_cuit, p_usuario, p_solo_verificar) $$;

revoke all on function privado.dni_valido(text) from public, anon, authenticated;
revoke all on function privado.cuit_valido(text) from public, anon, authenticated;
-- Las usan los check de usuarios_privado y vendedores_privado, que escribe el
-- servidor (service_role): sin esto, guardar la ubicación fallaría.
grant execute on function privado.dni_valido(text), privado.cuit_valido(text) to service_role;
revoke all on function privado.guardar_dni(uuid, text, boolean) from public, anon, authenticated;
revoke all on function privado.guardar_cuit(integer, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.rpc_guardar_dni(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.rpc_guardar_cuit(integer, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.rpc_guardar_dni(uuid, text, boolean) to service_role;
grant execute on function public.rpc_guardar_cuit(integer, text, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Únicos en la base misma
-- ---------------------------------------------------------------------------
create or replace function privado.dni_unico_entre_abiertas()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.dni is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('dni:' || new.dni));
  if exists (select 1 from public.usuarios_privado up
               join public.usuarios u on u.id = up.usuario_id
              where up.dni = new.dni and up.usuario_id <> new.usuario_id and u.cerrada_en is null) then
    raise exception 'dni_en_uso' using errcode = '23505';
  end if;
  return new;
end;
$$;

drop trigger if exists dni_unico_entre_abiertas on public.usuarios_privado;
create trigger dni_unico_entre_abiertas before insert or update of dni on public.usuarios_privado
  for each row execute function privado.dni_unico_entre_abiertas();

create or replace function privado.cuit_unico_entre_abiertas()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.cuit is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('cuit:' || new.cuit));
  if exists (select 1 from public.vendedores_privado vp
               join public.vendedores v on v.id = vp.vendedor_id
              where vp.cuit = new.cuit and vp.vendedor_id <> new.vendedor_id and v.cerrada_en is null) then
    raise exception 'cuit_en_uso' using errcode = '23505';
  end if;
  return new;
end;
$$;

drop trigger if exists cuit_unico_entre_abiertas on public.vendedores_privado;
create trigger cuit_unico_entre_abiertas before insert or update of cuit on public.vendedores_privado
  for each row execute function privado.cuit_unico_entre_abiertas();

revoke all on function privado.dni_unico_entre_abiertas() from public, anon, authenticated;
revoke all on function privado.cuit_unico_entre_abiertas() from public, anon, authenticated;

commit;

-- ============================================================================
-- Verificación: con has_table_privilege / has_column_privilege / has_function_
-- privilege para anon y authenticated (todas false), más los formatos.
-- ============================================================================
-- select has_table_privilege('anon', 'public.usuarios_privado', 'select') as anon_lee_dni,
--        has_table_privilege('authenticated', 'public.usuarios_privado', 'select') as auth_lee_dni,
--        has_table_privilege('authenticated', 'public.usuarios_privado', 'insert') as auth_inserta_dni,
--        has_column_privilege('authenticated', 'public.vendedores_privado', 'cuit', 'select') as auth_lee_cuit,
--        has_column_privilege('authenticated', 'public.pedidos_privado', 'comprador_dni', 'select') as auth_lee_dni_pedido,
--        has_function_privilege('authenticated', 'public.rpc_guardar_dni(uuid, text, boolean)', 'execute') as auth_guarda_dni,
--        has_function_privilege('anon', 'public.rpc_guardar_cuit(integer, text, uuid, boolean)', 'execute') as anon_guarda_cuit,
--        (select relrowsecurity from pg_class where oid = 'public.usuarios_privado'::regclass) as rls,
--        (select count(*) from pg_trigger where tgname in ('dni_unico_entre_abiertas', 'cuit_unico_entre_abiertas')) as disparadores,
--        privado.cuit_valido('20123456786') as cuit_bueno, privado.cuit_valido('20123456780') as cuit_malo,
--        privado.dni_valido('12345678') as dni_bueno, privado.dni_valido('0123456') as dni_malo;

-- ============================================================================
-- Deshacer: drop trigger dni_unico_entre_abiertas / cuit_unico_entre_abiertas;
-- drop function de guardar_* y rpc_guardar_*. Las tablas y columnas nuevas
-- se pueden dejar o borrar (drop table usuarios_privado; drop column).
-- ============================================================================
