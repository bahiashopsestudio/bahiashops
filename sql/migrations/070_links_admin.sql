-- ============================================================================
-- Bahía Shops · 070 · El link de la tienda desde el admin: «Está bien» en la
-- pestaña «Links» de Moderación, historial de links y revisión en vivo
-- (03/12/2026)
--
-- Correr entero en el SQL Editor de Supabase, después de la 069 y ANTES de
-- publicar el código de la Tanda 4 (el código nuevo llama a estas funciones;
-- el publicado hoy no las usa, así que correrla antes no cambia nada).
-- Antes: copia de seguridad de la base. Va en transacción: si algo falla, no
-- cambia nada. Se puede correr dos veces sin romper nada. Al final, fuera de
-- la transacción, una consulta de comprobación (solo lectura).
--
-- Qué deja hecho:
--   1. privado.links_revisados: el «Está bien» del admin a un link con una
--      palabra de la lista ofensiva adentro de otra («computadoras»). Una
--      fila por tienda y link: la marca vale para ESE link. Si la tienda
--      cambia a otro que también da aviso, vuelve a la lista. Sin clave
--      foránea a vendedores, a propósito: así borrar una tienda de prueba
--      (068/069) no necesita cambios; los id de tienda no se reusan. No se
--      edita ni se borra.
--   2. Funciones, solo para service_role (por las rpc de public; las llaman
--      rutas del admin con verificarAdmin()):
--        · marcar_link_revisado: el «Está bien». Solo si el link sigue siendo
--          el de la tienda. Queda en la bitácora de la 068 ('link_revisado':
--          quién, cuándo y qué link).
--        · lista_links_revisados: las marcas, para sacar esas tiendas de la lista.
--        · historial_links: el historial de links de una tienda
--          (privado.tienda_links, 069), para el bloque «Link» del admin.
--        · estado_link_admin: la revisión en vivo del campo del admin. Como
--          estado_link (069), pero separa lo que el admin sí puede asignar
--          ('reservado') de lo que no ('ruta', 'en_uso', 'no_disponible':
--          de otra tienda dentro de sus 30 días). Mismo orden que el
--          disparador vendedores_validar_link.
--
-- Cambiar el link desde el admin no necesita nada nuevo: ya está en la 069
-- (cambiar_link_tienda con p_por_admin, que anota 'cambiar_link' en la
-- bitácora).
--
-- El navegador no puede leer ni escribir nada de esto: la tabla está en
-- privado (PostgREST no lo expone) y las funciones no tienen permiso para
-- anon ni authenticated.
-- ============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Los links que el admin dio por buenos
-- ---------------------------------------------------------------------------
create table if not exists privado.links_revisados (
  vendedor_id integer not null,
  slug text not null,
  revisado_por uuid not null,
  revisado_en timestamptz not null default now(),
  primary key (vendedor_id, slug)
);
alter table privado.links_revisados enable row level security;

comment on table privado.links_revisados is
  'El «Está bien» del admin a un link de la pestaña «Links» de Moderación: vale para esa tienda con ese link. Quién y cuándo también quedan en privado.acciones_admin. No se edita ni se borra. Solo service_role.';

drop trigger if exists links_revisados_no_se_tocan on privado.links_revisados;
create trigger links_revisados_no_se_tocan before update or delete on privado.links_revisados
  for each row execute function privado.no_se_toca();

-- ---------------------------------------------------------------------------
-- 2. Funciones
-- ---------------------------------------------------------------------------

-- «Está bien». p_slug: el link que vio el admin; si la tienda ya lo cambió,
-- no se marca (motivo 'cambio'). Dos veces el mismo: ok, sin fila nueva ni
-- registro repetido.
create or replace function privado.marcar_link_revisado(p_vendedor_id integer, p_slug text, p_admin uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_slug text;
  v_filas integer;
begin
  if p_admin is null then
    return jsonb_build_object('ok', false, 'motivo', 'falta_admin');
  end if;

  select slug into v_slug from public.vendedores where id = p_vendedor_id and cerrada_en is null;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'no_existe');
  end if;
  if v_slug is distinct from p_slug then
    return jsonb_build_object('ok', false, 'motivo', 'cambio', 'link', v_slug);
  end if;

  insert into privado.links_revisados (vendedor_id, slug, revisado_por)
  values (p_vendedor_id, p_slug, p_admin)
  on conflict (vendedor_id, slug) do nothing;
  get diagnostics v_filas = row_count;

  if v_filas > 0 then
    perform privado.registrar_accion_admin(p_admin, 'link_revisado', 'vendedor', p_vendedor_id::text,
      jsonb_build_object('link', p_slug));
  end if;

  return jsonb_build_object('ok', true, 'link', p_slug);
end;
$$;

-- Las marcas: [{ vendedor_id, slug }].
create or replace function privado.lista_links_revisados()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('vendedor_id', vendedor_id, 'slug', slug)), '[]'::jsonb)
    from privado.links_revisados
$$;

-- El historial de una tienda, del más nuevo al más viejo.
create or replace function privado.historial_links(p_vendedor_id integer)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', slug, 'desde', desde, 'hasta', hasta,
           'motivo_inicio', motivo_inicio, 'motivo_fin', motivo_fin,
           'redirige', redirige, 'libre_desde', libre_desde)
         order by desde desc, id desc), '[]'::jsonb)
    from privado.tienda_links
   where vendedor_id = p_vendedor_id
$$;

-- Qué es un link para el admin que se lo quiere dar a la tienda p_vendedor_id:
--   invalido | actual | ruta | en_uso | no_disponible | reservado | disponible
create or replace function privado.estado_link_admin(p_slug text, p_vendedor_id integer)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when privado.estado_link(p_slug, null) = 'invalido' then 'invalido'
    when exists (select 1 from public.vendedores
                  where id = p_vendedor_id and slug = p_slug and cerrada_en is null) then 'actual'
    when exists (select 1 from privado.links_reservados where slug = p_slug and tipo = 'ruta') then 'ruta'
    when exists (select 1 from public.vendedores
                  where slug = p_slug and cerrada_en is null and id is distinct from p_vendedor_id) then 'en_uso'
    when exists (select 1 from privado.tienda_links
                  where slug = p_slug and (hasta is null or libre_desde > now())
                    and vendedor_id is distinct from p_vendedor_id) then 'no_disponible'
    when exists (select 1 from privado.links_reservados where slug = p_slug and tipo = 'reservado') then 'reservado'
    else 'disponible'
  end
$$;

-- ---------------------------------------------------------------------------
-- 3. rpc para el servidor (solo service_role)
-- ---------------------------------------------------------------------------
create or replace function public.rpc_marcar_link_revisado(p_vendedor_id integer, p_slug text, p_admin uuid)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.marcar_link_revisado(p_vendedor_id, p_slug, p_admin) $$;

create or replace function public.rpc_links_revisados()
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.lista_links_revisados() $$;

create or replace function public.rpc_historial_links(p_vendedor_id integer)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.historial_links(p_vendedor_id) $$;

create or replace function public.rpc_estado_link_admin(p_slug text, p_vendedor_id integer)
returns text language sql security definer set search_path = public, pg_temp
as $$ select privado.estado_link_admin(p_slug, p_vendedor_id) $$;

-- ---------------------------------------------------------------------------
-- Permisos: solo service_role
-- ---------------------------------------------------------------------------
revoke all on table privado.links_revisados from public, anon, authenticated;
grant select on table privado.links_revisados to service_role;

revoke all on function privado.marcar_link_revisado(integer, text, uuid) from public, anon, authenticated;
revoke all on function privado.lista_links_revisados() from public, anon, authenticated;
revoke all on function privado.historial_links(integer) from public, anon, authenticated;
revoke all on function privado.estado_link_admin(text, integer) from public, anon, authenticated;

revoke all on function public.rpc_marcar_link_revisado(integer, text, uuid) from public, anon, authenticated;
revoke all on function public.rpc_links_revisados() from public, anon, authenticated;
revoke all on function public.rpc_historial_links(integer) from public, anon, authenticated;
revoke all on function public.rpc_estado_link_admin(text, integer) from public, anon, authenticated;
grant execute on function public.rpc_marcar_link_revisado(integer, text, uuid), public.rpc_links_revisados(),
  public.rpc_historial_links(integer), public.rpc_estado_link_admin(text, integer) to service_role;

commit;

-- ============================================================================
-- Comprobación (solo lectura). Esperado:
--   tabla true, revisados 0 (la primera vez), no_se_toca true,
--   auth_lee false, anon_lee false, auth_marca false, anon_marca false,
--   auth_historial false, auth_estado false, auth_lista false,
--   estado_mapa 'ruta', estado_bahia_shops 'reservado',
--   estado_ludomestica_18 'en_uso', estado_formato 'invalido',
--   historial_18 >= 2 (alta o inicial, y el cambio de la Tanda 3).
-- ============================================================================
select
  to_regclass('privado.links_revisados') is not null as tabla,
  (select count(*) from privado.links_revisados) as revisados,
  exists (select 1 from pg_trigger where tgname = 'links_revisados_no_se_tocan') as no_se_toca,
  has_table_privilege('authenticated', 'privado.links_revisados', 'select') as auth_lee,
  has_table_privilege('anon', 'privado.links_revisados', 'select') as anon_lee,
  has_function_privilege('authenticated', 'public.rpc_marcar_link_revisado(integer, text, uuid)', 'execute') as auth_marca,
  has_function_privilege('anon', 'public.rpc_marcar_link_revisado(integer, text, uuid)', 'execute') as anon_marca,
  has_function_privilege('authenticated', 'public.rpc_historial_links(integer)', 'execute') as auth_historial,
  has_function_privilege('authenticated', 'public.rpc_estado_link_admin(text, integer)', 'execute') as auth_estado,
  has_function_privilege('authenticated', 'public.rpc_links_revisados()', 'execute') as auth_lista,
  privado.estado_link_admin('mapa', 18) as estado_mapa,
  privado.estado_link_admin('bahia-shops', 18) as estado_bahia_shops,
  privado.estado_link_admin('ludomestica', 18) as estado_ludomestica_18,
  privado.estado_link_admin('a-b', 18) as estado_formato,
  jsonb_array_length(privado.historial_links(18)) as historial_18;

-- ============================================================================
-- Deshacer (el código de la Tanda 4 deja de andar en Moderación y en el
-- bloque «Link» del admin; el resto no):
--   drop function if exists public.rpc_marcar_link_revisado(integer, text, uuid),
--     public.rpc_links_revisados(), public.rpc_historial_links(integer),
--     public.rpc_estado_link_admin(text, integer),
--     privado.marcar_link_revisado(integer, text, uuid), privado.lista_links_revisados(),
--     privado.historial_links(integer), privado.estado_link_admin(text, integer);
--   La tabla se puede dejar.
-- ============================================================================
