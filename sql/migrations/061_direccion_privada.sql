-- ============================================================================
-- Bahía Shops · 061 · La dirección de la tienda, siempre guardada y privada
-- (tanda 3 del relevamiento «conservar datos»)
--
-- Correr entero. Va en transacción: si algo falla, no cambia nada. Se puede
-- correr dos veces.
--
-- Hasta ahora, una tienda «solo zona» no guardaba su dirección (ni su punto
-- exacto: solo el centro del casillero), y vendedores.direccion se podía leer
-- desde el navegador. Desde esta migración:
--   1. public.vendedores_privado: la dirección y el punto exactos de cada
--      tienda, en los dos modos. RLS activo y sin políticas, sin permisos
--      para anon ni authenticated: solo el servidor (service_role) y el admin.
--      Lo escribe /api/vendedor/ubicacion.
--   2. vendedores.direccion sigue siendo la copia PÚBLICA: solo tiene algo si
--      la tienda muestra su dirección (eso no cambia). Que el navegador deje
--      de leerla va en la 062, que se corre DESPUÉS de publicar el código
--      (hasta entonces Mi ubicación y Envíos la leen desde el navegador).
--   3. pedidos.vendedor_direccion: la dirección privada de la tienda,
--      congelada al comprar. OJO: quien compró SÍ la
--      podía leer; la 063 la mueve a pedidos_privado.
--   4. Las tiendas que ya muestran su dirección pasan la suya (y su punto,
--      que es exacto) a vendedores_privado. Las «solo zona» no tenían
--      dirección guardada: Mi ubicación se la pide.
--   5. privado.borrar_tienda (solo «Borrar tienda de prueba») también borra
--      su fila de vendedores_privado.
-- ============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. La tabla privada
-- ---------------------------------------------------------------------------
create table if not exists public.vendedores_privado (
  vendedor_id integer primary key references public.vendedores(id) on delete restrict,
  direccion text,
  latitud numeric,
  longitud numeric,
  actualizado_en timestamptz not null default now(),
  constraint vendedores_privado_direccion_largo check (direccion is null or char_length(direccion) <= 200)
);

comment on table public.vendedores_privado is
  'Dirección y punto exactos de cada tienda, en los dos modos (también «solo zona»). Solo servidor y admin: nunca se muestran en la web ni en el mapa.';

alter table public.vendedores_privado enable row level security;
revoke all on table public.vendedores_privado from public, anon, authenticated;
grant select, insert, update on table public.vendedores_privado to service_role;

-- ---------------------------------------------------------------------------
-- 3. La dirección congelada en el pedido
-- ---------------------------------------------------------------------------
alter table public.pedidos add column if not exists vendedor_direccion text;

-- ---------------------------------------------------------------------------
-- 4. Lo que ya hay
-- ---------------------------------------------------------------------------
insert into public.vendedores_privado (vendedor_id, direccion, latitud, longitud)
select v.id, v.direccion, v.latitud, v.longitud
  from public.vendedores v
 where v.direccion_visible and v.direccion is not null
on conflict (vendedor_id) do nothing;

update public.pedidos p
   set vendedor_direccion = vp.direccion
  from public.vendedores_privado vp
 where vp.vendedor_id = p.vendedor_id
   and p.vendedor_direccion is null
   and vp.direccion is not null;

-- ---------------------------------------------------------------------------
-- 5. Borrar tienda de prueba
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

  -- Las reseñas (sus respuestas se van con ellas) y las caídas de plan ya no
  -- se borran en cascada (059).
  if to_regclass('public.resenas') is not null then
    delete from public.resenas where vendedor_id = p_vendedor_id;
  end if;
  if to_regclass('public.plan_caidas') is not null then
    delete from public.plan_caidas where vendedor_id = p_vendedor_id;
  end if;

  foreach v_tabla in array array['vendedor_sellos', 'mercadopago_cuentas', 'vendedor_bloqueos', 'envio_zona_fallas',
                                 'vendedor_comisiones', 'vendedor_planes', 'vendedores_privado']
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
-- Verificación (una fila). Tiene que dar: tabla true, rls true, anon_lee
-- false, auth_lee false, columna_pedido true,
-- visibles_copiadas = tiendas_visibles, borrar_tienda true.
-- ============================================================================
-- select to_regclass('public.vendedores_privado') is not null as tabla,
--        (select relrowsecurity from pg_class where oid = 'public.vendedores_privado'::regclass) as rls,
--        has_table_privilege('anon', 'public.vendedores_privado', 'select') as anon_lee,
--        has_table_privilege('authenticated', 'public.vendedores_privado', 'select') as auth_lee,
--        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pedidos'
--                  and column_name = 'vendedor_direccion') as columna_pedido,
--        (select count(*) from public.vendedores_privado) as visibles_copiadas,
--        (select count(*) from public.vendedores where direccion_visible and direccion is not null) as tiendas_visibles,
--        position('vendedores_privado' in pg_get_functiondef('privado.borrar_tienda(integer)'::regprocedure)) > 0 as borrar_tienda;

-- ============================================================================
-- Deshacer: volver a correr borrar_tienda de la 059. La tabla y la
-- columna nuevas se pueden dejar (o drop table / drop column).
-- ============================================================================
