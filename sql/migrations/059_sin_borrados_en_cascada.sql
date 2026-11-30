-- ============================================================================
-- Bahía Shops · 059 · Nada de personas ni de compras se borra en cascada
-- (tanda 1 del relevamiento «conservar datos»)
--
-- Correr entero. Va en transacción: si algo falla, no cambia nada. Se puede
-- correr dos veces.
--
-- Desde la 058 ninguna función borra una cuenta, una tienda ni una compra.
-- Pero las claves foráneas seguían con ON DELETE CASCADE o SET NULL: un
-- borrado a mano (el panel de Supabase, «Delete user», un SQL equivocado) se
-- llevaba pedidos, reseñas, aceptaciones o productos, o soltaba al autor de
-- una reseña o una denuncia. Ahora esas claves son ON DELETE RESTRICT: el
-- borrado falla y no se pierde nada.
--
-- Qué deja hecho:
--   1. RESTRICT en las claves de personas y compras (la lista, abajo). Se
--      rehacen con su misma definición, cambiando solo el ON DELETE.
--   2. privado.borrar_tienda (solo la usa «Borrar tienda de prueba», admin):
--      como sus reseñas y caídas de plan ya no se van en cascada, las borra
--      ella antes de borrar la tienda.
--   3. privado.borrar_tienda_de_prueba: borra los pagos dobles y las reseñas
--      de sus pedidos antes de borrar los pedidos.
--
-- Quedan como estaban (no son datos de personas ni de compras, o los borra
-- alguien a propósito): fotos, variantes, sellos, colecciones, tesoros,
-- favoritos y votos, tokens de MP, puntajes (se recalculan), códigos de mail,
-- respuestas de reseñas (van con su reseña), denuncias por producto (tanda
-- 2) y las suscripciones (SET NULL: conservan su historial de cobros si se
-- borra una tienda de prueba).
-- ============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. ON DELETE RESTRICT
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_nueva text;
begin
  for r in
    select c.conrelid::regclass as tabla, c.conname, pg_get_constraintdef(c.oid) as def
      from pg_constraint c
     where c.contype = 'f'
       and c.connamespace = 'public'::regnamespace
       and c.conname = any (array[
         -- Personas
         'usuarios_id_fkey',                          -- usuarios -> auth.users
         'vendedores_usuario_id_fkey',                -- la tienda -> su dueña
         'direcciones_usuario_id_fkey',
         'aceptaciones_condiciones_usuario_id_fkey',
         'ciudades_pedidas_usuario_id_fkey',
         'denuncias_productos_usuario_id_fkey',       -- antes SET NULL
         'denuncias_productos_resuelta_por_fkey',     -- antes SET NULL
         'resenas_comprador_id_fkey',                 -- antes SET NULL
         'resenas_oculta_por_fkey',                   -- antes SET NULL
         'resenas_revisada_por_fkey',                 -- antes SET NULL
         'respuestas_resena_oculta_por_fkey',         -- antes SET NULL
         'respuestas_resena_revisada_por_fkey',       -- antes SET NULL
         -- Compras
         'pedido_items_pedido_id_fkey',
         'pagos_dobles_pedido_id_fkey',
         'resenas_pedido_id_fkey',
         -- Tiendas
         'productos_vendedor_id_fkey',
         'resenas_vendedor_id_fkey',
         'vendedor_bloqueos_vendedor_id_fkey',
         'vendedor_comisiones_vendedor_id_fkey',
         'vendedor_planes_vendedor_id_fkey',
         'plan_caidas_vendedor_id_fkey'
       ])
  loop
    v_nueva := regexp_replace(r.def, 'ON DELETE (CASCADE|SET NULL|SET DEFAULT|NO ACTION)', '', 'i');
    v_nueva := regexp_replace(v_nueva, 'ON DELETE RESTRICT', '', 'i');
    v_nueva := btrim(v_nueva) || ' ON DELETE RESTRICT';
    execute format('alter table %s drop constraint %I, add constraint %I %s',
                   r.tabla, r.conname, r.conname, v_nueva);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Borrar una tienda (solo tiendas de prueba, desde el admin)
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
                                 'vendedor_comisiones', 'vendedor_planes']
  loop
    if to_regclass('public.' || v_tabla) is not null then
      execute format('delete from public.%I where vendedor_id = $1', v_tabla) using p_vendedor_id;
    end if;
  end loop;

  delete from public.vendedores where id = p_vendedor_id;

  return jsonb_build_object('productos_borrados', v_productos);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Borrar una tienda de prueba con sus pedidos
-- ---------------------------------------------------------------------------
create or replace function privado.borrar_tienda_de_prueba(p_vendedor_id integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nombre text;
  v_pedidos integer;
begin
  select nombre_negocio into v_nombre from public.vendedores where id = p_vendedor_id for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  perform 1 from public.pedidos where vendedor_id = p_vendedor_id for update;

  -- Lo que apunta a sus pedidos y ya no se borra en cascada (059).
  if to_regclass('public.pagos_dobles') is not null then
    delete from public.pagos_dobles
     where pedido_id in (select id from public.pedidos where vendedor_id = p_vendedor_id);
  end if;
  if to_regclass('public.resenas') is not null then
    delete from public.resenas
     where pedido_id in (select id from public.pedidos where vendedor_id = p_vendedor_id);
  end if;

  delete from public.pedido_items
   where pedido_id in (select id from public.pedidos where vendedor_id = p_vendedor_id)
      or producto_id in (select id from public.productos where vendedor_id = p_vendedor_id);
  delete from public.pedidos where vendedor_id = p_vendedor_id;
  get diagnostics v_pedidos = row_count;

  perform privado.borrar_tienda(p_vendedor_id);

  return jsonb_build_object('ok', true, 'id', p_vendedor_id, 'nombre', v_nombre, 'pedidos_borrados', v_pedidos);
end;
$$;

revoke all on function privado.borrar_tienda(integer) from public, anon, authenticated;
revoke all on function privado.borrar_tienda_de_prueba(integer) from public, anon, authenticated;
grant execute on function privado.borrar_tienda_de_prueba(integer) to service_role;

commit;

-- ============================================================================
-- Verificación. Tiene que dar 21 filas, todas con al_borrar = 'restrict'.
-- ============================================================================
-- select c.conrelid::regclass as tabla, c.conname,
--        case c.confdeltype when 'a' then 'no action' when 'r' then 'restrict' when 'c' then 'cascade'
--                           when 'n' then 'set null' when 'd' then 'set default' end as al_borrar
--   from pg_constraint c
--  where c.contype = 'f' and c.connamespace = 'public'::regnamespace
--    and c.conname in ('usuarios_id_fkey', 'vendedores_usuario_id_fkey', 'direcciones_usuario_id_fkey',
--      'aceptaciones_condiciones_usuario_id_fkey', 'ciudades_pedidas_usuario_id_fkey',
--      'denuncias_productos_usuario_id_fkey', 'denuncias_productos_resuelta_por_fkey',
--      'resenas_comprador_id_fkey', 'resenas_oculta_por_fkey', 'resenas_revisada_por_fkey',
--      'respuestas_resena_oculta_por_fkey', 'respuestas_resena_revisada_por_fkey',
--      'pedido_items_pedido_id_fkey', 'pagos_dobles_pedido_id_fkey', 'resenas_pedido_id_fkey',
--      'productos_vendedor_id_fkey', 'resenas_vendedor_id_fkey', 'vendedor_bloqueos_vendedor_id_fkey',
--      'vendedor_comisiones_vendedor_id_fkey', 'vendedor_planes_vendedor_id_fkey', 'plan_caidas_vendedor_id_fkey')
--  order by 1, 2;

-- ============================================================================
-- Deshacer: para cada clave, volver a su ON DELETE anterior (CASCADE salvo
-- las marcadas «antes SET NULL») con alter table … drop constraint … add
-- constraint …, y volver a correr borrar_tienda de la 046 y
-- borrar_tienda_de_prueba de la 031. O restaurar la copia previa.
-- ============================================================================
