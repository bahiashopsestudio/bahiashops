-- ============================================================================
-- Bahía Shops · 060 · El pedido se cuenta solo, y lo que se elimina se archiva
-- (tanda 2 del relevamiento «conservar datos»)
--
-- Correr entero. Va en transacción: si algo falla, no cambia nada. Se puede
-- correr dos veces.
--
-- Qué deja hecho:
--   1. pedidos: copia congelada de lo que hoy depende de otras tablas.
--        comprador_email          el mail de la cuenta al comprar
--        vendedor_usuario_id      la dueña de la tienda al vender
--        vendedor_email_contacto  el mail de contacto de la tienda
--        vendedor_telefono        el WhatsApp de la tienda
--      Las escribe /api/pedidos/crear. Los pedidos que ya existen se
--      completan con lo que hay hoy en la base (un mail .invalid no se copia).
--      OJO: quien compró SÍ las podía leer (pedidos tiene SELECT de tabla para
--      authenticated). La 063 las mueve a pedidos_privado.
--   2. pedido_items: producto_id_original (no se pone en null cuando se borra
--      el producto) y descripcion (la del producto al comprar).
--   3. privado.pedido_eventos: cada cambio de estado de cada pedido, con la
--      fecha y quién lo escribió (rol y cuenta, si la hay). Lo escribe un
--      disparador: no depende de que cada ruta se acuerde. No se puede
--      editar ni borrar. Los pedidos que ya existen arrancan con una fila de
--      su estado actual.
--   4. privado.productos_eliminados: cuando se elimina un producto (la tienda,
--      o borrar tienda de prueba), antes se copia entero: la fila, fotos,
--      variantes, sellos y denuncias. Las denuncias se siguen yendo con el
--      producto, pero quedan en la copia.
--   5. privado.resenas_eliminadas: cuando el admin elimina una reseña, antes
--      se copian su fila completa (texto, avisos de moderación, comentario de
--      la tienda) y su respuesta. Lo público no cambia: la reseña eliminada
--      sigue oculta para siempre, sin texto ni respuesta.
--
-- Todo lo privado está en el esquema privado: no está expuesto, solo se lee
-- con SQL o desde el servidor.
-- ============================================================================
begin;

create schema if not exists privado;
grant usage on schema privado to service_role;

-- ---------------------------------------------------------------------------
-- 1. Lo congelado en el pedido
-- ---------------------------------------------------------------------------
alter table public.pedidos
  add column if not exists comprador_email text,
  add column if not exists vendedor_usuario_id uuid,
  add column if not exists vendedor_email_contacto text,
  add column if not exists vendedor_telefono text;

update public.pedidos p
   set comprador_email = u.email
  from public.usuarios u
 where u.id = p.comprador_id
   and p.comprador_email is null
   and u.email not ilike '%.invalid';

update public.pedidos p
   set vendedor_usuario_id     = coalesce(p.vendedor_usuario_id, v.usuario_id),
       vendedor_email_contacto = coalesce(p.vendedor_email_contacto, v.email_contacto),
       vendedor_telefono       = coalesce(p.vendedor_telefono, v.telefono_contacto)
  from public.vendedores v
 where v.id = p.vendedor_id
   and (p.vendedor_usuario_id is null or p.vendedor_email_contacto is null or p.vendedor_telefono is null);

-- ---------------------------------------------------------------------------
-- 2. Los ítems
-- ---------------------------------------------------------------------------
alter table public.pedido_items
  add column if not exists producto_id_original bigint,
  add column if not exists descripcion text;

update public.pedido_items
   set producto_id_original = producto_id
 where producto_id_original is null and producto_id is not null;

update public.pedido_items i
   set descripcion = pr.descripcion
  from public.productos pr
 where pr.id = i.producto_id and i.descripcion is null;

-- ---------------------------------------------------------------------------
-- 3. La historia de estados de cada pedido
-- ---------------------------------------------------------------------------
create table if not exists privado.pedido_eventos (
  id bigint generated always as identity primary key,
  pedido_id bigint not null,
  estado_anterior text,
  estado_nuevo text not null,
  cancelado_motivo text,
  mp_payment_id text,
  quien_rol text,
  quien_id uuid,
  ocurrio_en timestamptz not null default now()
);
create index if not exists pedido_eventos_pedido on privado.pedido_eventos (pedido_id, ocurrio_en);

comment on table privado.pedido_eventos is
  'Cada cambio de estado de cada pedido (lo escribe un disparador). No se edita ni se borra. Solo admin y servidor.';

create or replace function privado.pedidos_anotar_evento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' or new.estado is distinct from old.estado then
    insert into privado.pedido_eventos
      (pedido_id, estado_anterior, estado_nuevo, cancelado_motivo, mp_payment_id, quien_rol, quien_id)
    values
      (new.id, case when tg_op = 'UPDATE' then old.estado end, new.estado, new.cancelado_motivo, new.mp_payment_id,
       coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
                current_user),
       nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                       nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')::uuid);
  end if;
  return null;
end;
$$;

drop trigger if exists pedidos_anotar_evento on public.pedidos;
create trigger pedidos_anotar_evento after insert or update of estado on public.pedidos
  for each row execute function privado.pedidos_anotar_evento();

create or replace function privado.no_se_toca()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Este registro no se edita ni se borra.' using errcode = '22023';
end;
$$;

drop trigger if exists pedido_eventos_no_se_tocan on privado.pedido_eventos;
create trigger pedido_eventos_no_se_tocan before update or delete on privado.pedido_eventos
  for each row execute function privado.no_se_toca();

-- Los pedidos que ya existen: una fila con su estado de hoy (una sola vez).
insert into privado.pedido_eventos (pedido_id, estado_anterior, estado_nuevo, cancelado_motivo, mp_payment_id, quien_rol, ocurrio_en)
select p.id, null, p.estado, p.cancelado_motivo, p.mp_payment_id, 'migracion_060', p.actualizado_en
  from public.pedidos p
 where not exists (select 1 from privado.pedido_eventos e where e.pedido_id = p.id);

-- ---------------------------------------------------------------------------
-- 4. Los productos eliminados
-- ---------------------------------------------------------------------------
create table if not exists privado.productos_eliminados (
  producto_id bigint primary key,
  vendedor_id integer,
  eliminado_en timestamptz not null default now(),
  producto jsonb not null,
  fotos jsonb not null default '[]'::jsonb,
  variantes jsonb not null default '[]'::jsonb,
  sellos jsonb not null default '[]'::jsonb,
  denuncias jsonb not null default '[]'::jsonb
);

comment on table privado.productos_eliminados is
  'Copia completa de cada producto eliminado (fila, fotos, variantes, sellos, denuncias), tomada antes de borrarlo. Solo admin y servidor.';

create or replace function privado.borrar_productos(p_ids integer[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tabla text;
  v_borrados integer;
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    return 0;
  end if;

  -- La copia, antes de tocar nada.
  insert into privado.productos_eliminados (producto_id, vendedor_id, producto, fotos, variantes, sellos, denuncias)
  select pr.id, pr.vendedor_id, to_jsonb(pr),
         case when to_regclass('public.producto_media') is not null then
           coalesce((select jsonb_agg(to_jsonb(m)) from public.producto_media m where m.producto_id = pr.id), '[]'::jsonb)
         else '[]'::jsonb end,
         case when to_regclass('public.producto_variantes') is not null then
           coalesce((select jsonb_agg(to_jsonb(v)) from public.producto_variantes v where v.producto_id = pr.id), '[]'::jsonb)
         else '[]'::jsonb end,
         case when to_regclass('public.producto_sellos') is not null then
           coalesce((select jsonb_agg(to_jsonb(s)) from public.producto_sellos s where s.producto_id = pr.id), '[]'::jsonb)
         else '[]'::jsonb end,
         case when to_regclass('public.denuncias_productos') is not null then
           coalesce((select jsonb_agg(to_jsonb(d)) from public.denuncias_productos d where d.producto_id = pr.id), '[]'::jsonb)
         else '[]'::jsonb end
    from public.productos pr
   where pr.id = any (p_ids)
  on conflict (producto_id) do nothing;

  -- Los pedidos se quedan con su copia (nombre, variante, precio, foto,
  -- descripción) y con producto_id_original.
  if to_regclass('public.pedido_items') is not null then
    update public.pedido_items
       set producto_id_original = coalesce(producto_id_original, producto_id),
           producto_id = null
     where producto_id = any (p_ids);
  end if;

  foreach v_tabla in array array['favoritos', 'coleccion_productos', 'tesoros',
                                  'producto_media', 'producto_variantes', 'producto_sellos']
  loop
    if to_regclass('public.' || v_tabla) is not null then
      execute format('delete from public.%I where producto_id = any ($1)', v_tabla) using p_ids;
    end if;
  end loop;

  delete from public.productos where id = any (p_ids);
  get diagnostics v_borrados = row_count;
  return v_borrados;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Las reseñas eliminadas
-- ---------------------------------------------------------------------------
create table if not exists privado.resenas_eliminadas (
  resena_id bigint primary key,
  eliminada_en timestamptz not null default now(),
  resena jsonb not null,
  respuesta jsonb
);

comment on table privado.resenas_eliminadas is
  'Copia de cada reseña eliminada por el admin (texto, avisos, comentario de la tienda) y de su respuesta, tomada antes de borrarlas. Solo admin y servidor.';

-- AFTER UPDATE OF eliminada_en: en old la reseña todavía tiene su texto (el
-- BEFORE de resenas_no_se_editan lo borra solo en new).
create or replace function privado.resenas_borrar_respuesta()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.eliminada_en is not null and old.eliminada_en is null then
    insert into privado.resenas_eliminadas (resena_id, eliminada_en, resena, respuesta)
    values (old.id, new.eliminada_en, to_jsonb(old),
            (select to_jsonb(r) from public.respuestas_resena r where r.resena_id = new.id))
    on conflict (resena_id) do nothing;

    delete from public.respuestas_resena where resena_id = new.id;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------
revoke all on table privado.pedido_eventos from public, anon, authenticated;
revoke all on table privado.productos_eliminados from public, anon, authenticated;
revoke all on table privado.resenas_eliminadas from public, anon, authenticated;
grant select on table privado.pedido_eventos, privado.productos_eliminados, privado.resenas_eliminadas to service_role;

revoke all on function privado.pedidos_anotar_evento() from public, anon, authenticated;
revoke all on function privado.no_se_toca() from public, anon, authenticated;
revoke all on function privado.borrar_productos(integer[]) from public, anon, authenticated;
revoke all on function privado.resenas_borrar_respuesta() from public, anon, authenticated;

commit;

-- ============================================================================
-- Verificación (una fila). Tiene que dar: columnas_pedidos 4,
-- columnas_items 2, items_sin_original 0, eventos = pedidos,
-- disparador true, tablas 3, borrar_archiva true, resena_archiva true,
-- anon_lee 0.
-- ============================================================================
-- select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'pedidos'
--           and column_name in ('comprador_email', 'vendedor_usuario_id', 'vendedor_email_contacto', 'vendedor_telefono')) as columnas_pedidos,
--        (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'pedido_items'
--           and column_name in ('producto_id_original', 'descripcion')) as columnas_items,
--        (select count(*) from public.pedido_items where producto_id is not null and producto_id_original is null) as items_sin_original,
--        (select count(distinct pedido_id) from privado.pedido_eventos) as eventos,
--        (select count(*) from public.pedidos) as pedidos,
--        exists (select 1 from pg_trigger where tgname = 'pedidos_anotar_evento') as disparador,
--        (select count(*) from pg_tables where schemaname = 'privado'
--           and tablename in ('pedido_eventos', 'productos_eliminados', 'resenas_eliminadas')) as tablas,
--        position('productos_eliminados' in pg_get_functiondef('privado.borrar_productos(integer[])'::regprocedure)) > 0 as borrar_archiva,
--        position('resenas_eliminadas' in pg_get_functiondef('privado.resenas_borrar_respuesta()'::regprocedure)) > 0 as resena_archiva,
--        (select count(*) from unnest(array['privado.pedido_eventos', 'privado.productos_eliminados', 'privado.resenas_eliminadas']) t
--           where has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select')) as anon_lee;

-- ============================================================================
-- Deshacer: drop trigger pedidos_anotar_evento on public.pedidos; volver a
-- correr borrar_productos de la 047 y resenas_borrar_respuesta de la 039.
-- Las columnas y las tablas privadas se pueden dejar (no las lee nadie más);
-- si hace falta, drop column / drop table.
-- ============================================================================
