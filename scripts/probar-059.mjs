// Prueba de la migración 059 (ON DELETE RESTRICT en personas y compras)
// contra una base local (PGlite). No toca Supabase.
//
//   npm run probar:059
//
// Base: la de base-tiendas-prueba.mjs (016, 007, 030, 031), con la 058 y la
// 059 encima (la 059 dos veces). Se suman reseñas y caídas de plan con
// cascada, como en Supabase, para ver que la 059 las cambia.

import { readFileSync } from "node:fs"
import { baseDeTiendas } from "./base-tiendas-prueba.mjs"

const leer = (f) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), "utf8")

let fallas = 0
const ok = (cond, msg) => { if (!cond) { fallas++; console.log("  ✗ FALLA:", msg) } else console.log("  ✓", msg) }
const falla = async (sql, p) => { try { await db.query(sql, p); return null } catch (e) { return e.message } }

const { db, q, n } = await baseDeTiendas()
await db.exec(`
  create table public.vendedor_suscripciones (id serial primary key,
    vendedor_id integer references public.vendedores on delete set null, estado text, payer_email text);
  create table public.resenas (id bigserial primary key,
    pedido_id bigint not null references public.pedidos(id) on delete cascade,
    vendedor_id integer not null references public.vendedores(id) on delete cascade,
    comprador_id uuid references public.usuarios(id) on delete set null, estrellas int);
  create table public.respuestas_resena (resena_id bigint primary key references public.resenas(id) on delete cascade, texto text);
  create table public.plan_caidas (id bigserial primary key,
    vendedor_id integer not null references public.vendedores(id) on delete cascade);
  create table public.aceptaciones_condiciones (id bigserial primary key,
    usuario_id uuid not null references public.usuarios(id) on delete cascade);
`)
await db.exec(leer("058_conservar_datos.sql"))
await db.exec(leer("059_sin_borrados_en_cascada.sql"))
await db.exec(leer("059_sin_borrados_en_cascada.sql"))
console.log("058 y 059 (dos veces) sin errores.\n")

let seq = 0
const uid = () => `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`
async function cuenta(email) {
  const id = uid()
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email])
  await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, $2, 'Ana', 'Pérez')`, [id, email])
  return id
}
async function tienda(usuario) {
  return (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, $2, $3) returning id`,
    [usuario, `Tienda ${seq}`, `tienda-${seq}`]))[0].id
}
async function pedido(comprador, vendedor) {
  const id = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado) values ($1, $2, 'despachado') returning id`,
    [comprador, vendedor]))[0].id
  await db.query(`insert into public.pedido_items (pedido_id, nombre) values ($1, 'Taza')`, [id])
  return id
}

const al = async (conname) => (await q(`select confdeltype from pg_constraint where conname = $1`, [conname]))[0]?.confdeltype

console.log("1. Las claves quedaron en RESTRICT")
for (const c of ["usuarios_id_fkey", "vendedores_usuario_id_fkey", "direcciones_usuario_id_fkey", "pedido_items_pedido_id_fkey",
                 "pagos_dobles_pedido_id_fkey", "productos_vendedor_id_fkey", "resenas_pedido_id_fkey", "resenas_vendedor_id_fkey",
                 "resenas_comprador_id_fkey", "plan_caidas_vendedor_id_fkey", "aceptaciones_condiciones_usuario_id_fkey"]) {
  ok(await al(c) === "r", c)
}
ok(await al("respuestas_resena_resena_id_fkey") === "c", "respuestas_resena_resena_id_fkey sigue en cascada (va con su reseña)")
ok(await al("vendedor_suscripciones_vendedor_id_fkey") === "n", "las suscripciones siguen en SET NULL")

console.log("\n2. Un borrado a mano ya no se lleva nada")
{
  const duena = await cuenta("duena@mail.com")
  const t = await tienda(duena)
  const compradora = await cuenta("compradora@mail.com")
  await db.query(`insert into public.direcciones (usuario_id, calle) values ($1, 'Alsina')`, [compradora])
  await db.query(`insert into public.aceptaciones_condiciones (usuario_id) values ($1)`, [compradora])
  const p = await pedido(compradora, t)
  await db.query(`insert into public.resenas (pedido_id, vendedor_id, comprador_id, estrellas) values ($1, $2, $3, 5)`, [p, t, compradora])

  ok(/foreign key|violates/i.test(await falla(`delete from auth.users where id = $1`, [compradora]) || ""), "borrar el usuario de auth falla")
  ok(/foreign key|violates/i.test(await falla(`delete from public.usuarios where id = $1`, [compradora]) || ""), "borrar la fila de usuarios falla")
  ok(/foreign key|violates/i.test(await falla(`delete from public.pedidos where id = $1`, [p]) || ""), "borrar un pedido con ítems falla")
  ok(/foreign key|violates/i.test(await falla(`delete from public.vendedores where id = $1`, [t]) || ""), "borrar una tienda con pedidos o reseñas falla")
  ok(await n(`select count(*) n from public.resenas where comprador_id = $1`, [compradora]) === 1, "la reseña sigue con su autora")
}

console.log("\n3. «Borrar tienda de prueba» sigue funcionando")
{
  const duena = await cuenta("prueba@mail.com")
  const t = await tienda(duena)
  const c = await cuenta("cliente@mail.com")
  const p = await pedido(c, t)
  await db.query(`insert into public.pagos_dobles (pedido_id, pago_id) values ($1, 'x')`, [p])
  const r = (await q(`insert into public.resenas (pedido_id, vendedor_id, comprador_id, estrellas) values ($1, $2, $3, 4) returning id`, [p, t, c]))[0].id
  await db.query(`insert into public.respuestas_resena (resena_id, texto) values ($1, 'Gracias')`, [r])
  await db.query(`insert into public.plan_caidas (vendedor_id) values ($1)`, [t])
  await db.query(`insert into public.productos (vendedor_id, nombre) values ($1, 'Mate')`, [t])
  await db.query(`insert into public.vendedor_suscripciones (vendedor_id, estado) values ($1, 'cancelled')`, [t])
  const res = (await q(`select public.rpc_borrar_tienda_de_prueba($1) as r`, [t]))[0].r
  ok(res.ok && res.pedidos_borrados === 1, "borra la tienda con su pedido")
  ok(await n(`select count(*) n from public.vendedores where id = $1`, [t]) === 0, "la tienda ya no está")
  ok(await n(`select count(*) n from public.resenas where vendedor_id = $1`, [t]) === 0, "ni sus reseñas")
  ok(await n(`select count(*) n from public.respuestas_resena where resena_id = $1`, [r]) === 0, "ni sus respuestas")
  ok(await n(`select count(*) n from public.plan_caidas where vendedor_id = $1`, [t]) === 0, "ni sus caídas de plan")
  ok(await n(`select count(*) n from public.vendedor_suscripciones where vendedor_id is null`) === 1, "la suscripción queda, sin tienda")
  ok(await n(`select count(*) n from public.usuarios where id = $1`, [duena]) === 1, "la cuenta de la dueña no se toca")
}

console.log("\n4. Cerrar una cuenta (058) sigue funcionando con RESTRICT")
{
  const u = await cuenta("cierra@mail.com")
  await db.query(`insert into public.direcciones (usuario_id, calle) values ($1, 'Alsina')`, [u])
  await db.query(`insert into public.aceptaciones_condiciones (usuario_id) values ($1)`, [u])
  const r = (await q(`select public.rpc_cerrar_cuenta($1) as r`, [u]))[0].r
  ok(r.ok && r.resultado === "cerrada", "se cierra")
  ok(await n(`select count(*) n from public.aceptaciones_condiciones where usuario_id = $1`, [u]) === 1, "y conserva sus aceptaciones")
}

console.log(fallas ? `\n✗ ${fallas} falla(s).` : "\n✓ Todo bien.")
process.exit(fallas ? 1 : 0)
