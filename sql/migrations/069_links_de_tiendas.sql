-- ============================================================================
-- Bahía Shops · 069 · El link de cada tienda: reglas, reservados e historial
-- (02/12/2026)
--
-- Correr entero en el SQL Editor de Supabase, después de la 068 y DESPUÉS de
-- publicar la Tanda 0 (el alta que arma el link todo junto y entiende los
-- errores BS409 / BS410 / formato). Antes: copia de seguridad de la base.
-- Va en transacción: si algo falla, no cambia nada. Se puede correr dos veces
-- sin romper nada. Al final, fuera de la transacción, una consulta de
-- comprobación (solo lectura).
--
-- El link es vendedores.slug: bahiashops.com.ar/<link>. La base es la que
-- decide qué link puede tener una tienda, aunque lo proponga el navegador.
--
-- Qué deja hecho:
--   1. La tienda 18 (de prueba) pasa de bahia-shops a bahia-shops-prueba.
--   2. privado.links_reservados: los nombres que una tienda no puede elegir.
--        'ruta'      páginas y carpetas del sitio. No se asignan nunca, ni el
--                    admin: la carpeta le gana a la tienda.
--        'reservado' el resto (marca, contenido futuro, técnicos...). Solo
--                    los asigna el admin.
--      La misma lista está en src/lib/linkTienda.js
--      (npm run probar:link-tienda revisa que coincidan).
--   3. Antes de tocar nada: si una tienda abierta tiene un link reservado o
--      fuera de formato, la migración se frena y dice cuál.
--   4. vendedores_slug_formato: entre 3 y 60 caracteres (los 3 sin contar
--      guiones), ^[a-z0-9]+(-[a-z0-9]+)*$ y al menos una letra.
--   5. El link es único entre las tiendas ABIERTAS (vendedores_slug_abierta,
--      reemplaza a vendedores_slug_key). La cerrada conserva su link como
--      registro; lo que la bloquea 30 días es el historial. idx_vendedores_slug
--      queda: ahora es el índice para buscar por link sin el filtro de cerrada.
--   6. privado.tienda_links: qué tienda usó cada link, desde y hasta cuándo,
--      por qué empezó (alta, cambio, admin, inicial) y por qué terminó
--      (cambio, cierre, admin), si redirige y desde cuándo queda libre. Lleva
--      a la persona por vendedor_id → vendedores.usuario_id (DNI en
--      usuarios_privado, CUIT en vendedores_privado). Se carga con las
--      tiendas de hoy. No se edita ni se borra: lo único que se permite es
--      cerrar la fila vigente. La excepción es borrar una tienda de prueba.
--   7. Disparadores en vendedores:
--        · vendedores_validar_link (antes de crear la tienda o cambiar su
--          link): 'ruta' nunca; 'reservado' solo con la marca del admin;
--          BS409 si lo tiene otra tienda abierta; BS410 si es reservado o de
--          otra tienda dentro de sus 30 días. De a uno por link (candado).
--        · vendedores_historial_link (después): abre la fila al crear la
--          tienda, cierra y abre al cambiar el link, y al cerrar la tienda
--          deja su link bloqueado 30 días desde el cierre, sin redirigir.
--   8. privado.consultas_link: las consultas de disponibilidad, para el tope
--      (60 por hora y 300 por día por cuenta). El cron borra lo de más de 7
--      días (privado.limpiar_consultas_link, la llama la Tanda 2).
--   9. Funciones para las tandas siguientes, solo para service_role (por las
--      rpc de public):
--        · estado_link / consultar_link: disponible, en_uso, no_disponible,
--          invalido o actual (el de la propia tienda), y las sugerencias
--          libres entre las que mande el servidor.
--        · cambiar_link_tienda: la tienda (un cambio cada 30 días) o el admin
--          (puede asignar un reservado, no cuenta para los 30 días, queda en
--          la bitácora de la 068, puede no redirigir y reservar el viejo).
--        · link_de_tienda: para el bloque «Tu link» (link anterior, hasta
--          cuándo lleva a la tienda y cuándo puede volver a cambiar).
--        · resolver_link: a qué link nuevo lleva un link viejo.
--  10. privado.borrar_tienda_de_prueba (068) guarda el historial de links de
--      la tienda en la bitácora y lo borra antes de borrarla.
--
-- No cambia los permisos del navegador sobre vendedores: puede escribir el
-- link al crear la tienda y no puede cambiarlo después.
--
-- La marca del admin (bahiashops.link_admin) es un ajuste local de la
-- transacción que solo pone cambiar_link_tienda. El navegador no la puede
-- poner: PostgREST solo deja llamar funciones de public, y set_config no es
-- una.
--
-- Nota: si la tienda está «necesita_cambios», cambiar su link la devuelve a
-- «pendiente» (vendedores_vuelta_a_revision, 006), también cuando lo cambia
-- el admin: las funciones con security definer no corren como service_role.
-- ============================================================================

begin;

create schema if not exists privado;

-- ---------------------------------------------------------------------------
-- 1. La tienda 18, de prueba: deja libre bahia-shops (reservado)
-- ---------------------------------------------------------------------------
update public.vendedores set slug = 'bahia-shops-prueba'
 where id = 18 and slug = 'bahia-shops';

-- ---------------------------------------------------------------------------
-- 2. Nombres reservados
-- ---------------------------------------------------------------------------
create table if not exists privado.links_reservados (
  slug text primary key,
  tipo text not null,
  nota text,
  creado_en timestamptz not null default now(),
  constraint links_reservados_tipo check (tipo in ('ruta', 'reservado')),
  constraint links_reservados_formato check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

comment on table privado.links_reservados is
  'Links que una tienda no puede elegir. ruta: página o carpeta del sitio, no se asigna nunca. reservado: solo lo asigna el admin. La misma lista está en src/lib/linkTienda.js.';

insert into privado.links_reservados (slug, tipo) values
  -- carpetas de src/app
  ('actualizar-contrasena', 'ruta'), ('admin', 'ruta'), ('api', 'ruta'), ('auth', 'ruta'),
  ('bienvenida', 'ruta'), ('buscar', 'ruta'), ('carrito', 'ruta'), ('categoria', 'ruta'),
  ('categorias', 'ruta'), ('checkout', 'ruta'), ('coleccion', 'ruta'), ('compra', 'ruta'),
  ('entrar', 'ruta'), ('favoritos', 'ruta'), ('local-shops', 'ruta'), ('mapa', 'ruta'),
  ('mis-direcciones', 'ruta'), ('mis-pedidos', 'ruta'), ('perfil', 'ruta'), ('privacidad', 'ruta'),
  ('producto', 'ruta'), ('recuperar-contrasena', 'ruta'), ('resenas', 'ruta'), ('servicios', 'ruta'),
  ('sobre-nosotros', 'ruta'), ('terminos', 'ruta'), ('tesoros', 'ruta'), ('tienda', 'ruta'),
  ('valor', 'ruta'), ('vendedor', 'ruta'), ('vender', 'ruta'),
  -- redirecciones de next.config
  ('login', 'ruta'), ('registro', 'ruta'),
  -- carpetas de public/
  ('email', 'ruta'), ('fonts', 'ruta'), ('icons', 'ruta'), ('images', 'ruta'), ('mail', 'ruta'),

  -- existentes que no son carpeta
  ('valores', 'reservado'), ('colecciones', 'reservado'),
  -- contenido
  ('capsulas', 'reservado'), ('capsula', 'reservado'), ('blog', 'reservado'), ('notas', 'reservado'),
  ('revista', 'reservado'), ('novedades', 'reservado'), ('historias', 'reservado'), ('guias', 'reservado'),
  ('prensa', 'reservado'), ('eventos', 'reservado'), ('ferias', 'reservado'), ('agenda', 'reservado'),
  -- compras y promos
  ('ofertas', 'reservado'), ('promos', 'reservado'), ('promociones', 'reservado'), ('descuentos', 'reservado'),
  ('cupones', 'reservado'), ('rebajas', 'reservado'), ('regalos', 'reservado'), ('tarjeta-regalo', 'reservado'),
  ('envios', 'reservado'), ('retiro', 'reservado'), ('pagos', 'reservado'), ('compras', 'reservado'),
  ('ventas', 'reservado'), ('pedido', 'reservado'),
  -- directorios
  ('tiendas', 'reservado'), ('marcas', 'reservado'), ('emprendedores', 'reservado'),
  ('emprendimientos', 'reservado'), ('locales', 'reservado'), ('barrios', 'reservado'), ('barrio', 'reservado'),
  ('zonas', 'reservado'), ('ciudad', 'reservado'), ('ciudades', 'reservado'), ('vendedores', 'reservado'),
  ('productos', 'reservado'), ('resena', 'reservado'),
  -- servicios
  ('servicio', 'reservado'), ('oficios', 'reservado'), ('profesionales', 'reservado'), ('turnos', 'reservado'),
  ('presupuestos', 'reservado'),
  -- planes
  ('planes', 'reservado'), ('precios', 'reservado'), ('plan', 'reservado'), ('basico', 'reservado'),
  ('pro', 'reservado'), ('suscripcion', 'reservado'),
  -- ayuda
  ('ayuda', 'reservado'), ('preguntas-frecuentes', 'reservado'), ('faq', 'reservado'), ('contacto', 'reservado'),
  ('soporte', 'reservado'), ('como-funciona', 'reservado'), ('como-comprar', 'reservado'),
  ('como-vender', 'reservado'),
  -- institucional y legal
  ('nosotros', 'reservado'), ('quienes-somos', 'reservado'), ('equipo', 'reservado'), ('trabajo', 'reservado'),
  ('empleo', 'reservado'), ('legal', 'reservado'), ('cookies', 'reservado'), ('arrepentimiento', 'reservado'),
  ('defensa-del-consumidor', 'reservado'), ('reclamos', 'reservado'), ('denuncias', 'reservado'),
  ('seguridad', 'reservado'), ('moderacion', 'reservado'),
  -- cuenta
  ('cuenta', 'reservado'), ('mi-cuenta', 'reservado'), ('ingresar', 'reservado'), ('registrarse', 'reservado'),
  ('salir', 'reservado'), ('logout', 'reservado'), ('configuracion', 'reservado'), ('ajustes', 'reservado'),
  ('notificaciones', 'reservado'), ('mensajes', 'reservado'), ('chat', 'reservado'), ('pedidos', 'reservado'),
  ('seguidos', 'reservado'), ('siguiendo', 'reservado'), ('deseos', 'reservado'),
  -- inglés
  ('shop', 'reservado'), ('shops', 'reservado'), ('store', 'reservado'), ('about', 'reservado'),
  ('help', 'reservado'), ('account', 'reservado'), ('cart', 'reservado'), ('search', 'reservado'),
  ('home', 'reservado'), ('sell', 'reservado'),
  -- técnicos
  ('www', 'reservado'), ('app', 'reservado'), ('static', 'reservado'), ('assets', 'reservado'),
  ('img', 'reservado'), ('media', 'reservado'), ('cdn', 'reservado'), ('uploads', 'reservado'),
  ('public', 'reservado'), ('files', 'reservado'), ('docs', 'reservado'), ('status', 'reservado'),
  ('dev', 'reservado'), ('test', 'reservado'), ('staging', 'reservado'), ('webhook', 'reservado'),
  ('webhooks', 'reservado'), ('oauth', 'reservado'), ('callback', 'reservado'), ('sitemap', 'reservado'),
  ('rss', 'reservado'), ('feed', 'reservado'), ('robots', 'reservado'), ('favicon', 'reservado'),
  ('manifest', 'reservado'), ('null', 'reservado'), ('undefined', 'reservado'), ('root', 'reservado'),
  ('sistema', 'reservado'), ('correo', 'reservado'), ('icon', 'reservado'), ('opengraph-image', 'reservado'),
  ('apple-icon', 'reservado'), ('twitter-image', 'reservado'), ('well-known', 'reservado'),
  -- marca
  ('bahiashops', 'reservado'), ('bahia-shops', 'reservado'), ('bshops', 'reservado'), ('localshops', 'reservado'),
  ('bahia', 'reservado'), ('oficial', 'reservado'), ('staff', 'reservado'), ('administrador', 'reservado'),
  ('administracion', 'reservado')
on conflict (slug) do update set tipo = excluded.tipo;

-- ---------------------------------------------------------------------------
-- 3. Antes de seguir: ninguna tienda abierta con un link que no se pueda
-- ---------------------------------------------------------------------------
do $$
declare
  v_lista text;
begin
  select string_agg(format('%s (id %s)', v.slug, v.id), ', ' order by v.id) into v_lista
    from public.vendedores v
   where v.cerrada_en is null
     and (exists (select 1 from privado.links_reservados r where r.slug = v.slug)
          or not (char_length(v.slug) <= 60 and char_length(replace(v.slug, '-', '')) >= 3
                  and v.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and v.slug ~ '[a-z]'));
  if v_lista is not null then
    raise exception 'Hay tiendas abiertas con un link reservado o fuera de formato: %. Cambiarlas antes de correr la 069.', v_lista;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Formato del link
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'vendedores_slug_formato' and conrelid = 'public.vendedores'::regclass) then
    alter table public.vendedores add constraint vendedores_slug_formato check (
      char_length(slug) <= 60
      and char_length(replace(slug, '-', '')) >= 3
      and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      and slug ~ '[a-z]'
    );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Único entre las tiendas abiertas
-- ---------------------------------------------------------------------------
create unique index if not exists vendedores_slug_abierta on public.vendedores (slug) where cerrada_en is null;
alter table public.vendedores drop constraint if exists vendedores_slug_key;
create index if not exists idx_vendedores_slug on public.vendedores (slug);

-- ---------------------------------------------------------------------------
-- 6. Historial de links
-- ---------------------------------------------------------------------------
create table if not exists privado.tienda_links (
  id bigint generated always as identity primary key,
  vendedor_id integer not null references public.vendedores (id) on delete restrict,
  slug text not null,
  desde timestamptz not null default now(),
  hasta timestamptz,
  motivo_inicio text not null,
  motivo_fin text,
  redirige boolean not null default false,
  libre_desde timestamptz,
  hecho_por uuid,
  cerrado_por uuid,
  constraint tienda_links_motivo_inicio check (motivo_inicio in ('inicial', 'alta', 'cambio', 'admin')),
  constraint tienda_links_motivo_fin check (motivo_fin in ('cambio', 'cierre', 'admin')),
  constraint tienda_links_cierre check ((hasta is null) = (motivo_fin is null) and (hasta is null) = (libre_desde is null)),
  constraint tienda_links_redirige check (not redirige or hasta is not null)
);

create unique index if not exists tienda_links_vigente_slug on privado.tienda_links (slug) where hasta is null;
create unique index if not exists tienda_links_vigente_tienda on privado.tienda_links (vendedor_id) where hasta is null;
create index if not exists tienda_links_por_slug on privado.tienda_links (slug, libre_desde desc);
create index if not exists tienda_links_por_tienda on privado.tienda_links (vendedor_id, desde desc);

alter table privado.tienda_links enable row level security;

comment on table privado.tienda_links is
  'Qué tienda usó cada link, desde y hasta cuándo, por qué empezó y terminó, si redirige y desde cuándo queda libre (30 días). Se conserva para siempre: no se edita ni se borra (salvo cerrar la fila vigente y borrar una tienda de prueba). Solo service_role.';

-- Lo único que se permite: cerrar la fila vigente, una vez. Borrar, solo
-- desde borrar_tienda_de_prueba (que pone la marca local).
create or replace function privado.tienda_links_no_se_tocan()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('bahiashops.borrando_tienda_prueba', true), '') = 'on' then
      return old;
    end if;
    raise exception 'El historial de links no se borra.' using errcode = '42501';
  end if;

  if old.hasta is null and new.hasta is not null
     and new.id = old.id and new.vendedor_id = old.vendedor_id and new.slug = old.slug
     and new.desde = old.desde and new.motivo_inicio = old.motivo_inicio
     and new.hecho_por is not distinct from old.hecho_por then
    return new;
  end if;
  raise exception 'El historial de links no se edita.' using errcode = '42501';
end;
$$;

drop trigger if exists tienda_links_no_se_tocan on privado.tienda_links;
create trigger tienda_links_no_se_tocan before update or delete on privado.tienda_links
  for each row execute function privado.tienda_links_no_se_tocan();

-- Las tiendas de hoy. Las abiertas, con su link vigente; las cerradas, con su
-- link bloqueado 30 días desde el cierre. Solo las que todavía no tienen fila.
insert into privado.tienda_links (vendedor_id, slug, desde, motivo_inicio)
select v.id, v.slug, coalesce(v.creado_en, now()), 'inicial'
  from public.vendedores v
 where v.cerrada_en is null
   and not exists (select 1 from privado.tienda_links l where l.vendedor_id = v.id);

insert into privado.tienda_links (vendedor_id, slug, desde, hasta, motivo_inicio, motivo_fin, redirige, libre_desde)
select v.id, v.slug, least(coalesce(v.creado_en, v.cerrada_en), v.cerrada_en), v.cerrada_en,
       'inicial', 'cierre', false, v.cerrada_en + interval '30 days'
  from public.vendedores v
 where v.cerrada_en is not null
   and not exists (select 1 from privado.tienda_links l where l.vendedor_id = v.id);

-- ---------------------------------------------------------------------------
-- 7. Consultas de disponibilidad (para el tope)
-- ---------------------------------------------------------------------------
create table if not exists privado.consultas_link (
  id bigint generated always as identity primary key,
  usuario_id uuid not null,
  ocurrio_en timestamptz not null default now()
);
create index if not exists consultas_link_usuario on privado.consultas_link (usuario_id, ocurrio_en desc);
alter table privado.consultas_link enable row level security;

comment on table privado.consultas_link is
  'Cada consulta de disponibilidad de un link, para el tope por cuenta. Dato técnico: el cron borra lo de más de 7 días.';

-- ---------------------------------------------------------------------------
-- 8. Funciones
-- ---------------------------------------------------------------------------

-- Qué es un link para una tienda (p_vendedor_id: la que pregunta, o null):
--   invalido | actual | no_disponible | en_uso | disponible
create or replace function privado.estado_link(p_slug text, p_vendedor_id integer default null)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when not (char_length(coalesce(p_slug, '')) <= 60
              and char_length(replace(coalesce(p_slug, ''), '-', '')) >= 3
              and coalesce(p_slug, '') ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
              and coalesce(p_slug, '') ~ '[a-z]') then 'invalido'
    when p_vendedor_id is not null
         and exists (select 1 from public.vendedores
                      where id = p_vendedor_id and slug = p_slug and cerrada_en is null) then 'actual'
    when exists (select 1 from privado.links_reservados where slug = p_slug) then 'no_disponible'
    when exists (select 1 from public.vendedores where slug = p_slug and cerrada_en is null) then 'en_uso'
    when exists (select 1 from privado.tienda_links
                  where slug = p_slug and (hasta is null or libre_desde > now())
                    and vendedor_id is distinct from p_vendedor_id) then 'no_disponible'
    else 'disponible'
  end
$$;

-- Antes de crear la tienda o de cambiar su link.
create or replace function privado.vendedores_validar_link()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tipo text;
begin
  if tg_op = 'UPDATE' and new.slug is not distinct from old.slug then
    return new;
  end if;

  -- Dos altas o cambios a la vez con el mismo link: de a uno.
  perform pg_advisory_xact_lock(hashtextextended('link-tienda:' || coalesce(new.slug, ''), 0));

  select tipo into v_tipo from privado.links_reservados where slug = new.slug;
  if v_tipo = 'ruta'
     or (v_tipo = 'reservado' and coalesce(current_setting('bahiashops.link_admin', true), '') <> 'on') then
    raise exception 'link_no_disponible'
      using errcode = 'BS410', detail = 'Ese link no está disponible.';
  end if;

  if exists (select 1 from public.vendedores v
              where v.slug = new.slug and v.cerrada_en is null and v.id <> new.id) then
    raise exception 'link_en_uso'
      using errcode = 'BS409', detail = 'Ese link ya lo usa otra tienda.';
  end if;

  if exists (select 1 from privado.tienda_links l
              where l.slug = new.slug and l.vendedor_id <> new.id
                and (l.hasta is null or l.libre_desde > now())) then
    raise exception 'link_no_disponible'
      using errcode = 'BS410', detail = 'Ese link no está disponible.';
  end if;

  return new;
end;
$$;

-- Después: el historial. El motivo, quién y si redirige los pasa
-- cambiar_link_tienda con ajustes locales; sin ellos, crear la tienda es
-- 'alta' y cambiar el link (SQL Editor) es 'admin'.
create or replace function privado.vendedores_historial_link()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_motivo text := nullif(current_setting('bahiashops.link_motivo', true), '');
  v_actor uuid := coalesce(nullif(current_setting('bahiashops.link_actor', true), '')::uuid, auth.uid());
  v_redirige boolean := coalesce(nullif(current_setting('bahiashops.link_redirige', true), '')::boolean, true);
begin
  if tg_op = 'INSERT' then
    insert into privado.tienda_links (vendedor_id, slug, motivo_inicio, hecho_por)
    values (new.id, new.slug, case when v_motivo = 'admin' then 'admin' else 'alta' end,
            coalesce(v_actor, new.usuario_id));
    return null;
  end if;

  -- Cierre: el link queda bloqueado 30 días desde el cierre, sin redirigir.
  if old.cerrada_en is null and new.cerrada_en is not null then
    update privado.tienda_links
       set hasta = new.cerrada_en, motivo_fin = 'cierre', redirige = false,
           libre_desde = new.cerrada_en + interval '30 days', cerrado_por = v_actor
     where vendedor_id = new.id and hasta is null;
    return null;
  end if;

  -- Reapertura (hoy no hay cómo): vuelve a tener un link vigente. Si otra
  -- tienda lo tomó, el índice único lo frena.
  if old.cerrada_en is not null and new.cerrada_en is null then
    insert into privado.tienda_links (vendedor_id, slug, motivo_inicio, hecho_por)
    values (new.id, new.slug, 'admin', v_actor);
    return null;
  end if;

  if new.slug is distinct from old.slug and new.cerrada_en is null then
    v_motivo := case when v_motivo = 'cambio' then 'cambio' else 'admin' end;
    update privado.tienda_links
       set hasta = now(), motivo_fin = v_motivo, redirige = v_redirige,
           libre_desde = now() + interval '30 days', cerrado_por = v_actor
     where vendedor_id = new.id and hasta is null;
    insert into privado.tienda_links (vendedor_id, slug, motivo_inicio, hecho_por)
    values (new.id, new.slug, v_motivo, v_actor);
  end if;

  return null;
end;
$$;

-- Disponibilidad en vivo, con tope por cuenta. p_candidatos: las sugerencias
-- que arma el servidor (ya moderadas); devuelve hasta tres libres, en orden,
-- solo si el link está en uso.
create or replace function privado.consultar_link(p_usuario uuid, p_slug text, p_vendedor_id integer default null,
                                                  p_candidatos text[] default '{}')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado text;
  v_libres text[] := '{}';
begin
  if p_usuario is null then
    return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('consultas-link:' || p_usuario::text, 0));
  if (select count(*) from privado.consultas_link
       where usuario_id = p_usuario and ocurrio_en > now() - interval '1 hour') >= 60
     or (select count(*) from privado.consultas_link
          where usuario_id = p_usuario and ocurrio_en > now() - interval '1 day') >= 300 then
    return jsonb_build_object('ok', false, 'motivo', 'limite');
  end if;
  insert into privado.consultas_link (usuario_id) values (p_usuario);

  v_estado := privado.estado_link(p_slug, p_vendedor_id);
  if v_estado = 'en_uso' then
    select coalesce(array_agg(c order by o), '{}') into v_libres
      from (select c, o
              from unnest(coalesce(p_candidatos, '{}')) with ordinality as t(c, o)
             where privado.estado_link(c, null) = 'disponible'
             order by o
             limit 3) libres;
  end if;

  return jsonb_build_object('ok', true, 'estado', v_estado, 'libres', to_jsonb(v_libres));
end;
$$;

create or replace function privado.limpiar_consultas_link()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_borradas integer;
begin
  delete from privado.consultas_link where ocurrio_en < now() - interval '7 days';
  get diagnostics v_borradas = row_count;
  return v_borradas;
end;
$$;

-- Cambiar el link. La tienda: un cambio cada 30 días, nunca a un reservado,
-- y no si está bloqueada. El admin (p_por_admin, con p_actor): sin los 30
-- días, puede asignar un 'reservado' (nunca una 'ruta'), puede no redirigir
-- el viejo (p_redirigir) y reservarlo (p_reservar_anterior); queda en la
-- bitácora de la 068. Devuelve { ok, ... } o { ok: false, motivo }.
create or replace function privado.cambiar_link_tienda(p_vendedor_id integer, p_slug text, p_actor uuid,
                                                       p_por_admin boolean default false,
                                                       p_redirigir boolean default true,
                                                       p_motivo text default null,
                                                       p_reservar_anterior boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tienda public.vendedores%rowtype;
  v_ultimo timestamptz;
  v_redirigir boolean := case when p_por_admin then coalesce(p_redirigir, true) else true end;
begin
  if p_por_admin and p_actor is null then
    return jsonb_build_object('ok', false, 'motivo', 'falta_admin');
  end if;

  select * into v_tienda from public.vendedores where id = p_vendedor_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'no_existe');
  end if;
  if v_tienda.cerrada_en is not null then
    return jsonb_build_object('ok', false, 'motivo', 'cerrada');
  end if;
  if not p_por_admin and v_tienda.bloqueado then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueada');
  end if;
  if p_slug is not distinct from v_tienda.slug then
    return jsonb_build_object('ok', false, 'motivo', 'mismo');
  end if;

  if not p_por_admin then
    select max(desde) into v_ultimo from privado.tienda_links
     where vendedor_id = p_vendedor_id and motivo_inicio = 'cambio';
    if v_ultimo > now() - interval '30 days' then
      return jsonb_build_object('ok', false, 'motivo', 'espera', 'proximo_cambio', v_ultimo + interval '30 days');
    end if;
  end if;

  perform set_config('bahiashops.link_motivo', case when p_por_admin then 'admin' else 'cambio' end, true);
  perform set_config('bahiashops.link_actor', coalesce(p_actor::text, ''), true);
  perform set_config('bahiashops.link_redirige', case when v_redirigir then 'true' else 'false' end, true);
  perform set_config('bahiashops.link_admin', case when p_por_admin then 'on' else 'off' end, true);

  begin
    update public.vendedores set slug = p_slug where id = p_vendedor_id;
  exception
    when sqlstate 'BS409' or unique_violation then
      perform set_config('bahiashops.link_admin', 'off', true);
      return jsonb_build_object('ok', false, 'motivo', 'en_uso');
    when sqlstate 'BS410' then
      perform set_config('bahiashops.link_admin', 'off', true);
      return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
    when check_violation then
      perform set_config('bahiashops.link_admin', 'off', true);
      return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end;

  perform set_config('bahiashops.link_admin', 'off', true);
  perform set_config('bahiashops.link_motivo', '', true);
  perform set_config('bahiashops.link_actor', '', true);
  perform set_config('bahiashops.link_redirige', '', true);

  if p_por_admin then
    if p_reservar_anterior then
      insert into privado.links_reservados (slug, tipo, nota)
      values (v_tienda.slug, 'reservado', coalesce(p_motivo, 'Reservado por el admin al cambiar el link'))
      on conflict (slug) do nothing;
    end if;
    perform privado.registrar_accion_admin(p_actor, 'cambiar_link', 'vendedor', p_vendedor_id::text,
      jsonb_build_object('antes', v_tienda.slug, 'despues', p_slug, 'motivo', p_motivo,
                         'redirige', v_redirigir, 'reservar_anterior', coalesce(p_reservar_anterior, false)));
  end if;

  return jsonb_build_object(
    'ok', true,
    'link', p_slug,
    'anterior', v_tienda.slug,
    'anterior_redirige', v_redirigir,
    'anterior_hasta', now() + interval '30 days',
    'proximo_cambio', case when p_por_admin then null else now() + interval '30 days' end
  );
end;
$$;

-- Para el bloque «Tu link»: el link, el anterior que todavía lleva a la
-- tienda (y hasta cuándo) y desde cuándo puede volver a cambiarlo.
create or replace function privado.link_de_tienda(p_vendedor_id integer)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'link', (select slug from public.vendedores where id = p_vendedor_id),
    'anterior', a.slug,
    'anterior_hasta', a.libre_desde,
    'proximo_cambio', (select max(desde) + interval '30 days' from privado.tienda_links
                        where vendedor_id = p_vendedor_id and motivo_inicio = 'cambio'
                       having max(desde) + interval '30 days' > now())
  )
  from (select 1) x
  left join lateral (
    select slug, libre_desde from privado.tienda_links
     where vendedor_id = p_vendedor_id and redirige and libre_desde > now()
     order by hasta desc limit 1
  ) a on true
$$;

-- A qué link lleva un link viejo: solo si redirige, está dentro de sus 30
-- días y la tienda se ve en público hoy. { destino } o { destino: null }.
create or replace function privado.resolver_link(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object('destino', (
    select v.slug
      from privado.tienda_links l
      join public.vendedores v on v.id = l.vendedor_id
     where l.slug = p_slug and l.redirige and l.libre_desde > now()
       and v.slug <> p_slug and v.cerrada_en is null and not v.bloqueado
       and v.estado_validacion = 'aprobado'
     order by l.hasta desc
     limit 1))
$$;

-- Borrar una tienda de prueba (068): igual que antes, y además guarda su
-- historial de links en la bitácora y lo borra (si no, la tienda no se
-- puede borrar: el historial la referencia).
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
    'resenas', (select count(*) from public.resenas where vendedor_id = p_vendedor_id),
    'links', (select coalesce(jsonb_agg(to_jsonb(l) order by l.desde), '[]'::jsonb)
                from privado.tienda_links l where l.vendedor_id = p_vendedor_id)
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

  perform set_config('bahiashops.borrando_tienda_prueba', 'on', true);
  delete from privado.tienda_links where vendedor_id = p_vendedor_id;
  perform set_config('bahiashops.borrando_tienda_prueba', 'off', true);

  perform privado.borrar_tienda(p_vendedor_id);

  return jsonb_build_object('ok', true, 'id', p_vendedor_id, 'nombre', v_tienda.nombre_negocio, 'pedidos_borrados', v_pedidos);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Disparadores en vendedores
-- ---------------------------------------------------------------------------
drop trigger if exists vendedores_validar_link on public.vendedores;
create trigger vendedores_validar_link before insert or update of slug on public.vendedores
  for each row execute function privado.vendedores_validar_link();

drop trigger if exists vendedores_historial_link on public.vendedores;
create trigger vendedores_historial_link after insert or update of slug, cerrada_en on public.vendedores
  for each row execute function privado.vendedores_historial_link();

-- ---------------------------------------------------------------------------
-- 10. rpc para el servidor (solo service_role)
-- ---------------------------------------------------------------------------
create or replace function public.rpc_consultar_link(p_usuario uuid, p_slug text, p_vendedor_id integer default null,
                                                     p_candidatos text[] default '{}')
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.consultar_link(p_usuario, p_slug, p_vendedor_id, p_candidatos) $$;

create or replace function public.rpc_cambiar_link_tienda(p_vendedor_id integer, p_slug text, p_actor uuid,
                                                          p_por_admin boolean default false,
                                                          p_redirigir boolean default true,
                                                          p_motivo text default null,
                                                          p_reservar_anterior boolean default false)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.cambiar_link_tienda(p_vendedor_id, p_slug, p_actor, p_por_admin, p_redirigir, p_motivo, p_reservar_anterior) $$;

create or replace function public.rpc_link_de_tienda(p_vendedor_id integer)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.link_de_tienda(p_vendedor_id) $$;

create or replace function public.rpc_resolver_link(p_slug text)
returns jsonb language sql security definer set search_path = public, pg_temp
as $$ select privado.resolver_link(p_slug) $$;

create or replace function public.rpc_limpiar_consultas_link()
returns integer language sql security definer set search_path = public, pg_temp
as $$ select privado.limpiar_consultas_link() $$;

-- ---------------------------------------------------------------------------
-- Permisos: tablas y funciones nuevas, solo service_role
-- ---------------------------------------------------------------------------
revoke all on table privado.links_reservados, privado.tienda_links, privado.consultas_link from public, anon, authenticated;
grant select on table privado.links_reservados, privado.tienda_links, privado.consultas_link to service_role;
alter table privado.links_reservados enable row level security;

revoke all on function privado.estado_link(text, integer) from public, anon, authenticated;
revoke all on function privado.vendedores_validar_link() from public, anon, authenticated;
revoke all on function privado.vendedores_historial_link() from public, anon, authenticated;
revoke all on function privado.tienda_links_no_se_tocan() from public, anon, authenticated;
revoke all on function privado.consultar_link(uuid, text, integer, text[]) from public, anon, authenticated;
revoke all on function privado.limpiar_consultas_link() from public, anon, authenticated;
revoke all on function privado.cambiar_link_tienda(integer, text, uuid, boolean, boolean, text, boolean) from public, anon, authenticated;
revoke all on function privado.link_de_tienda(integer) from public, anon, authenticated;
revoke all on function privado.resolver_link(text) from public, anon, authenticated;
revoke all on function privado.borrar_tienda_de_prueba(integer, uuid) from public, anon, authenticated;

revoke all on function public.rpc_consultar_link(uuid, text, integer, text[]) from public, anon, authenticated;
revoke all on function public.rpc_cambiar_link_tienda(integer, text, uuid, boolean, boolean, text, boolean) from public, anon, authenticated;
revoke all on function public.rpc_link_de_tienda(integer) from public, anon, authenticated;
revoke all on function public.rpc_resolver_link(text) from public, anon, authenticated;
revoke all on function public.rpc_limpiar_consultas_link() from public, anon, authenticated;
grant execute on function public.rpc_consultar_link(uuid, text, integer, text[]),
  public.rpc_cambiar_link_tienda(integer, text, uuid, boolean, boolean, text, boolean),
  public.rpc_link_de_tienda(integer), public.rpc_resolver_link(text),
  public.rpc_limpiar_consultas_link() to service_role;

commit;

-- ============================================================================
-- Comprobación (solo lectura). Esperado:
--   tienda_18 'bahia-shops-prueba' (o null si ya se borró), invalidas 0,
--   reservadas_abiertas 0, rutas 38, reservados 142, sin_historial 0,
--   vigentes = abiertas, slug_abierta true, slug_key false, formato true,
--   disparadores 2, auth_lee_historial false, auth_crea_con_link true,
--   auth_cambia_link false, auth_llama_cambio false, y los estado_*:
--   no_disponible, no_disponible, en_uso, disponible, invalido, invalido,
--   invalido.
-- ============================================================================
select
  (select slug from public.vendedores where id = 18) as tienda_18,
  (select count(*) from public.vendedores
    where not (char_length(slug) <= 60 and char_length(replace(slug, '-', '')) >= 3
               and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and slug ~ '[a-z]')) as invalidas,
  (select count(*) from public.vendedores v join privado.links_reservados r on r.slug = v.slug
    where v.cerrada_en is null) as reservadas_abiertas,
  (select count(*) from privado.links_reservados where tipo = 'ruta') as rutas,
  (select count(*) from privado.links_reservados where tipo = 'reservado') as reservados,
  (select count(*) from public.vendedores v
    where not exists (select 1 from privado.tienda_links l where l.vendedor_id = v.id)) as sin_historial,
  (select count(*) from privado.tienda_links where hasta is null) as vigentes,
  (select count(*) from public.vendedores where cerrada_en is null) as abiertas,
  to_regclass('public.vendedores_slug_abierta') is not null as slug_abierta,
  exists (select 1 from pg_constraint where conname = 'vendedores_slug_key') as slug_key,
  exists (select 1 from pg_constraint where conname = 'vendedores_slug_formato') as formato,
  (select count(*) from pg_trigger where tgrelid = 'public.vendedores'::regclass
    and tgname in ('vendedores_validar_link', 'vendedores_historial_link')) as disparadores,
  has_table_privilege('authenticated', 'privado.tienda_links', 'select') as auth_lee_historial,
  has_column_privilege('authenticated', 'public.vendedores', 'slug', 'insert') as auth_crea_con_link,
  has_column_privilege('authenticated', 'public.vendedores', 'slug', 'update') as auth_cambia_link,
  has_function_privilege('authenticated',
    'public.rpc_cambiar_link_tienda(integer, text, uuid, boolean, boolean, text, boolean)', 'execute') as auth_llama_cambio,
  privado.estado_link('mapa') as estado_mapa,
  privado.estado_link('oficial') as estado_oficial,
  privado.estado_link('ludomestica') as estado_ludomestica,
  privado.estado_link('pandelaabuela') as estado_pandelaabuela,
  privado.estado_link('12-34') as estado_12_34,
  privado.estado_link('a-b') as estado_a_b,
  privado.estado_link('pan--de') as estado_pan_de;

-- ============================================================================
-- Deshacer (no hace falta para volver atrás el código: la Tanda 0 funciona
-- con y sin la 069):
--   drop trigger if exists vendedores_validar_link on public.vendedores;
--   drop trigger if exists vendedores_historial_link on public.vendedores;
--   alter table public.vendedores drop constraint if exists vendedores_slug_formato;
--   alter table public.vendedores add constraint vendedores_slug_key unique (slug);
--     (solo si no hay dos tiendas con el mismo link, una cerrada)
--   drop index if exists public.vendedores_slug_abierta;
--   volver a correr borrar_tienda_de_prueba de la 068;
--   drop de las rpc y funciones nuevas. Las tablas se pueden dejar.
-- ============================================================================
