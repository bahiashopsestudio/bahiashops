// Prueba de las migraciones 061 y 062 (la dirección de la tienda, siempre
// guardada y privada) contra una base local (PGlite). No toca Supabase.
//
//   npm run probar:061
//
// Base: base-tiendas-prueba.mjs + 058, 059, 060 y 061 (dos veces) + 062. Se
// suman los permisos por columna de vendedores como en Supabase (el
// navegador lee direccion, latitud y longitud) para ver que la 062 cierra
// solo direccion.

import { readFileSync } from "node:fs"
import { baseDeTiendas } from "./base-tiendas-prueba.mjs"

const leer = (f) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), "utf8")

let fallas = 0
const ok = (cond, msg) => { if (!cond) { fallas++; console.log("  ✗ FALLA:", msg) } else console.log("  ✓", msg) }

const { db, q, n } = await baseDeTiendas()
await db.exec(`
  alter table public.productos add column descripcion text;
  create table public.vendedor_suscripciones (id serial primary key,
    vendedor_id integer references public.vendedores on delete set null, estado text, payer_email text);
  create table public.resenas (id bigserial primary key,
    pedido_id bigint not null references public.pedidos(id) on delete cascade,
    vendedor_id integer not null references public.vendedores(id) on delete cascade, texto text, eliminada_en timestamptz);
  create table public.respuestas_resena (resena_id bigint primary key references public.resenas(id) on delete cascade, texto text);
  grant select (id, direccion, latitud, longitud, direccion_visible) on public.vendedores to anon, authenticated;
  -- Como en Supabase: pedidos no tiene permiso de tabla para el navegador,
  -- solo por columna (la base de prueba da el de tabla).
  revoke select on public.pedidos from authenticated;
  grant select (id, estado, vendedor_id, comprador_id) on public.pedidos to authenticated;
`)

let seq = 0
const uid = () => `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`
async function cuenta(email) {
  const id = uid()
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email])
  await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, $2, 'Ana', 'Pérez')`, [id, email])
  return id
}
// Antes de la 061: una tienda que muestra su dirección y una «solo zona».
const visible = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug, direccion, latitud, longitud, direccion_visible)
  values ($1, 'Local', 'local', 'Alsina 235', -38.7181, -62.2655, true) returning id`, [await cuenta("local@mail.com")]))[0].id
const zona = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug, latitud, longitud, direccion_visible)
  values ($1, 'Casa', 'casa', -38.7190, -62.2668, false) returning id`, [await cuenta("casa@mail.com")]))[0].id
const compradora = await cuenta("compradora@mail.com")
const pedidoVisible = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado) values ($1, $2, 'despachado') returning id`, [compradora, visible]))[0].id

for (const m of ["058_conservar_datos.sql", "059_sin_borrados_en_cascada.sql", "060_pedido_se_cuenta_solo.sql"]) await db.exec(leer(m))
await db.exec(leer("061_direccion_privada.sql"))
await db.exec(leer("061_direccion_privada.sql"))
console.log("058 a 060, y 061 dos veces, sin errores.\n")

console.log("1. Lo que ya había")
{
  const v = (await q(`select * from public.vendedores_privado where vendedor_id = $1`, [visible]))[0]
  ok(v && v.direccion === "Alsina 235" && Number(v.latitud) === -38.7181, "la tienda que muestra su dirección la pasa a la tabla privada, con su punto")
  ok(await n(`select count(*) n from public.vendedores_privado where vendedor_id = $1`, [zona]) === 0, "la «solo zona» no tenía dirección: queda sin fila (Mi ubicación se la pide)")
  ok((await q(`select vendedor_direccion from public.pedidos where id = $1`, [pedidoVisible]))[0].vendedor_direccion === "Alsina 235",
     "el pedido viejo copia la dirección de la tienda")
}

console.log("\n2. Lo privado no lo lee el navegador")
{
  ok(!(await q(`select has_table_privilege('anon', 'public.vendedores_privado', 'select') as p`))[0].p, "anon no lee vendedores_privado")
  ok(!(await q(`select has_table_privilege('authenticated', 'public.vendedores_privado', 'select') as p`))[0].p, "authenticated tampoco")
  ok((await q(`select relrowsecurity as r from pg_class where oid = 'public.vendedores_privado'::regclass`))[0].r, "RLS activo")
  ok(!(await q(`select has_column_privilege('authenticated', 'public.pedidos', 'vendedor_direccion', 'select') as p`))[0].p,
     "pedidos.vendedor_direccion no la lee el navegador")
  ok((await q(`select has_column_privilege('anon', 'public.vendedores', 'direccion', 'select') as p`))[0].p,
     "antes de la 062, vendedores.direccion se sigue leyendo (Mi ubicación y Envíos viejos)")
  await db.exec(leer("062_cerrar_lectura_direccion.sql"))
  ok(!(await q(`select has_column_privilege('anon', 'public.vendedores', 'direccion', 'select') as p`))[0].p, "con la 062: anon ya no lee direccion")
  ok(!(await q(`select has_column_privilege('authenticated', 'public.vendedores', 'direccion', 'select') as p`))[0].p, "authenticated tampoco")
  ok((await q(`select has_column_privilege('anon', 'public.vendedores', 'latitud', 'select') as p`))[0].p, "latitud sigue abierta (el mapa)")
}

console.log("\n3. Un borrado a mano no se lleva la dirección")
{
  await db.query(`insert into public.vendedores_privado (vendedor_id, direccion) values ($1, 'Mitre 100')`, [zona])
  let error = null
  try { await db.query(`delete from public.vendedores where id = $1`, [zona]) } catch (e) { error = e }
  ok(error && /foreign key|violates/i.test(error.message), "borrar la tienda a mano falla (RESTRICT)")
}

console.log("\n4. Borrar tienda de prueba también borra su fila privada")
{
  const prueba = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, 'Prueba', 'prueba') returning id`, [await cuenta("prueba@mail.com")]))[0].id
  await db.query(`insert into public.vendedores_privado (vendedor_id, direccion) values ($1, 'Zelarrayán 10')`, [prueba])
  const r = (await q(`select public.rpc_borrar_tienda_de_prueba($1) as r`, [prueba]))[0].r
  ok(r.ok, "se borra")
  ok(await n(`select count(*) n from public.vendedores_privado where vendedor_id = $1`, [prueba]) === 0, "sin dejar su fila privada")
}

console.log(fallas ? `\n✗ ${fallas} falla(s).` : "\n✓ Todo bien.")
process.exit(fallas ? 1 : 0)
