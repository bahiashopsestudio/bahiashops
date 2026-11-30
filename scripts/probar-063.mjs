// Prueba de la migración 063 (lo congelado privado del pedido, en su propia
// tabla) contra una base local (PGlite). No toca Supabase.
//
//   npm run probar:063
//
// Base: base-tiendas-prueba.mjs + 058 a 062 + 063 (dos veces). Como en
// Supabase, authenticated tiene SELECT sobre toda la tabla pedidos (la base
// de prueba ya lo da): justo el problema que arregla la 063.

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
`)

let seq = 0
const uid = () => `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`
async function cuenta(email) {
  const id = uid()
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email])
  await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, $2, 'Ana', 'Pérez')`, [id, email])
  return id
}
const duena = await cuenta("duena@mail.com")
const t = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug, email_contacto, telefono_contacto, direccion, direccion_visible)
  values ($1, 'Local', 'local', 'local@mail.com', '2915550000', 'Alsina 235', true) returning id`, [duena]))[0].id
const compradora = await cuenta("compradora@mail.com")
const viejo = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado) values ($1, $2, 'despachado') returning id`, [compradora, t]))[0].id

for (const m of ["058_conservar_datos.sql", "059_sin_borrados_en_cascada.sql", "060_pedido_se_cuenta_solo.sql",
                 "061_direccion_privada.sql", "062_cerrar_lectura_direccion.sql"]) await db.exec(leer(m))
await db.exec(leer("063_pedidos_privado.sql"))
await db.exec(leer("063_pedidos_privado.sql"))
console.log("058 a 062, y 063 dos veces, sin errores.\n")

console.log("1. Lo congelado pasó a pedidos_privado")
{
  const p = (await q(`select * from public.pedidos_privado where pedido_id = $1`, [viejo]))[0]
  ok(p && p.comprador_email === "compradora@mail.com" && p.vendedor_usuario_id === duena
     && p.vendedor_email_contacto === "local@mail.com" && p.vendedor_telefono === "2915550000"
     && p.vendedor_direccion === "Alsina 235", "mail, dueña, contacto y dirección copiados")
  ok(await n(`select count(*) n from information_schema.columns where table_schema = 'public' and table_name = 'pedidos'
    and column_name in ('comprador_email', 'vendedor_usuario_id', 'vendedor_email_contacto', 'vendedor_telefono', 'vendedor_direccion')`) === 0,
     "y ya no están en pedidos")
}

console.log("\n2. Quien compró no lo puede leer")
{
  ok((await q(`select has_table_privilege('authenticated', 'public.pedidos', 'select') as p`))[0].p,
     "authenticated sigue leyendo pedidos (Mis pedidos)")
  ok(!(await q(`select has_table_privilege('authenticated', 'public.pedidos_privado', 'select') as p`))[0].p, "pero no pedidos_privado")
  ok(!(await q(`select has_table_privilege('anon', 'public.pedidos_privado', 'select') as p`))[0].p, "ni anon")
  ok((await q(`select relrowsecurity as r from pg_class where oid = 'public.pedidos_privado'::regclass`))[0].r, "RLS activo")
}

console.log("\n3. Borrados")
{
  let error = null
  try { await db.query(`delete from public.pedidos where id = $1`, [viejo]) } catch (e) { error = e }
  ok(error && /foreign key|violates/i.test(error.message), "borrar el pedido a mano falla (RESTRICT)")
  const r = (await q(`select public.rpc_borrar_tienda_de_prueba($1) as r`, [t]))[0].r
  ok(r.ok && r.pedidos_borrados === 1, "borrar tienda de prueba sigue funcionando")
  ok(await n(`select count(*) n from public.pedidos_privado where pedido_id = $1`, [viejo]) === 0, "y se lleva la fila privada de su pedido")
}

console.log(fallas ? `\n✗ ${fallas} falla(s).` : "\n✓ Todo bien.")
process.exit(fallas ? 1 : 0)
