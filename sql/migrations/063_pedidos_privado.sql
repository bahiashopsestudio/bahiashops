-- ============================================================================
-- Bahía Shops · 063 · Lo congelado privado del pedido, en su propia tabla
-- (arreglo de las tandas 2 y 3 del relevamiento «conservar datos»)
--
-- Correr entero. Va en transacción: si algo falla, no cambia nada. Se puede
-- correr dos veces. Correr ANTES de publicar el código de las tandas 2 y 3:
-- ese código ya escribe en pedidos_privado.
--
-- Por qué: authenticated tiene SELECT sobre TODA la tabla pedidos (RLS le
-- deja ver solo sus propios pedidos, pero de esos, todas las columnas). Las
-- columnas que sumaron la 060 y la 061 quedaban a la vista de quien compró:
-- la dirección privada de la tienda (también la de una «solo zona»), su
-- teléfono, su mail de contacto y el id de la dueña. Hasta esta migración
-- vendedor_direccion estaba vacía en todos los pedidos y el código que la
-- escribe no estaba publicado: no se mostró nada.
--
-- Qué deja hecho:
--   1. public.pedidos_privado: una fila por pedido con lo congelado que no
--      tiene que ver nadie más que el servidor y el admin. RLS activo, sin
--      políticas y sin permisos para anon ni authenticated. Acá van a ir
--      también el DNI de quien compra y el CUIT de la tienda (tanda 4).
--   2. Copia lo que ya había en pedidos y saca esas cinco columnas de
--      pedidos: comprador_email, vendedor_usuario_id,
--      vendedor_email_contacto, vendedor_telefono, vendedor_direccion.
--   3. privado.borrar_tienda_de_prueba borra también esas filas.
-- ============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. La tabla
-- ---------------------------------------------------------------------------
create table if not exists public.pedidos_privado (
  pedido_id bigint primary key references public.pedidos(id) on delete restrict,
  comprador_email text,
  vendedor_usuario_id uuid,
  vendedor_email_contacto text,
  vendedor_telefono text,
  vendedor_direccion text,
  creado_en timestamptz not null default now()
);

comment on table public.pedidos_privado is
  'Lo congelado de cada pedido que solo ven el servidor y el admin: mail de quien compró, dueña, contacto y dirección privada de la tienda (y DNI/CUIT desde la tanda 4).';

alter table public.pedidos_privado enable row level security;
revoke all on table public.pedidos_privado from public, anon, authenticated;
grant select, insert, update on table public.pedidos_privado to service_role;

-- ---------------------------------------------------------------------------
-- 2. Lo que ya había, y fuera de pedidos
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'pedidos' and column_name = 'comprador_email') then
    insert into public.pedidos_privado
      (pedido_id, comprador_email, vendedor_usuario_id, vendedor_email_contacto, vendedor_telefono, vendedor_direccion)
    select id, comprador_email, vendedor_usuario_id, vendedor_email_contacto, vendedor_telefono, vendedor_direccion
      from public.pedidos
    on conflict (pedido_id) do nothing;
  end if;
end;
$$;

alter table public.pedidos
  drop column if exists comprador_email,
  drop column if exists vendedor_usuario_id,
  drop column if exists vendedor_email_contacto,
  drop column if exists vendedor_telefono,
  drop column if exists vendedor_direccion;

-- ---------------------------------------------------------------------------
-- 3. Borrar tienda de prueba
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

  -- Lo que apunta a sus pedidos y ya no se borra en cascada (059, 063).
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

  return jsonb_build_object('ok', true, 'id', p_vendedor_id, 'nombre', v_nombre, 'pedidos_borrados', v_pedidos);
end;
$$;

revoke all on function privado.borrar_tienda_de_prueba(integer) from public, anon, authenticated;
grant execute on function privado.borrar_tienda_de_prueba(integer) to service_role;

commit;

-- ============================================================================
-- Verificación (una fila). Tiene que dar: tabla true, rls true, anon_lee
-- false, auth_lee false, columnas_en_pedidos 0, filas = pedidos,
-- con_mail > 0, borrar_prueba true.
-- ============================================================================
-- select to_regclass('public.pedidos_privado') is not null as tabla,
--        (select relrowsecurity from pg_class where oid = 'public.pedidos_privado'::regclass) as rls,
--        has_table_privilege('anon', 'public.pedidos_privado', 'select') as anon_lee,
--        has_table_privilege('authenticated', 'public.pedidos_privado', 'select') as auth_lee,
--        (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'pedidos'
--           and column_name in ('comprador_email', 'vendedor_usuario_id', 'vendedor_email_contacto',
--                               'vendedor_telefono', 'vendedor_direccion')) as columnas_en_pedidos,
--        (select count(*) from public.pedidos_privado) as filas,
--        (select count(*) from public.pedidos) as pedidos,
--        (select count(*) from public.pedidos_privado where comprador_email is not null) as con_mail,
--        position('pedidos_privado' in pg_get_functiondef('privado.borrar_tienda_de_prueba(integer)'::regprocedure)) > 0 as borrar_prueba;

-- ============================================================================
-- Deshacer: volver a agregar las cinco columnas a pedidos, copiarlas desde
-- pedidos_privado y volver a correr borrar_tienda_de_prueba de la 059. O
-- restaurar la copia previa.
-- ============================================================================
