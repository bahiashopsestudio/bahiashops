// Prueba de la migración 060 (el pedido se cuenta solo; productos y reseñas
// eliminados se archivan) contra una base local (PGlite). No toca Supabase.
//
//   npm run probar:060
//
// Base: base-tiendas-prueba.mjs (016, 007, 030, 031) + 058 + 059 + 060 (dos
// veces). Se suman las columnas y tablas que la 060 lee y la base de prueba
// no tiene (descripción del producto, reseñas, respuestas, denuncias).

import { readFileSync } from "node:fs"
import { baseDeTiendas } from "./base-tiendas-prueba.mjs"

const leer = (f) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), "utf8")

let fallas = 0
const ok = (cond, msg) => { if (!cond) { fallas++; console.log("  ✗ FALLA:", msg) } else console.log("  ✓", msg) }

const { db, q, n } = await baseDeTiendas()
await db.exec(`
  alter table public.productos add column descripcion text;
  alter table public.pedidos add column creado_en timestamptz default now();
  create table public.vendedor_suscripciones (id serial primary key,
    vendedor_id integer references public.vendedores on delete set null, estado text, payer_email text);
  create table public.resenas (id bigserial primary key,
    pedido_id bigint not null references public.pedidos(id) on delete cascade,
    vendedor_id integer not null references public.vendedores(id) on delete cascade,
    comprador_id uuid references public.usuarios(id) on delete set null,
    estrellas int, texto text, eliminada_en timestamptz);
  create table public.respuestas_resena (resena_id bigint primary key references public.resenas(id) on delete cascade, texto text);
  create table public.denuncias_productos (id bigserial primary key,
    producto_id integer not null references public.productos(id) on delete cascade, motivo text);
  create function privado.resenas_borrar_respuesta() returns trigger language plpgsql as $$ begin return null; end $$;
  create trigger resenas_borrar_respuesta after update of eliminada_en on public.resenas
    for each row execute function privado.resenas_borrar_respuesta();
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
const t = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug, email_contacto, telefono_contacto)
  values ($1, 'Ludo', 'ludo', 'ludo@mail.com', '2915551234') returning id`, [duena]))[0].id
const compradora = await cuenta("compradora@mail.com")
const prod = (await q(`insert into public.productos (vendedor_id, nombre, descripcion) values ($1, 'Taza', 'De cerámica') returning id`, [t]))[0].id

// Un pedido "de antes" de la 060, y una cuenta ya anónima (mail .invalid).
const viejo = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado) values ($1, $2, 'despachado') returning id`, [compradora, t]))[0].id
await db.query(`insert into public.pedido_items (pedido_id, producto_id, nombre) values ($1, $2, 'Taza')`, [viejo, prod])
const anonima = await cuenta("eliminada-x@cuenta-eliminada.invalid")
const deAnonima = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado) values ($1, $2, 'despachado') returning id`, [anonima, t]))[0].id

await db.exec(leer("058_conservar_datos.sql"))
await db.exec(leer("059_sin_borrados_en_cascada.sql"))
await db.exec(leer("060_pedido_se_cuenta_solo.sql"))
await db.exec(leer("060_pedido_se_cuenta_solo.sql"))
console.log("058, 059 y 060 (dos veces) sin errores.\n")

console.log("1. Los pedidos que ya existían")
{
  const p = (await q(`select * from public.pedidos where id = $1`, [viejo]))[0]
  ok(p.comprador_email === "compradora@mail.com", "comprador_email copiado de la cuenta")
  ok(p.vendedor_usuario_id === duena && p.vendedor_email_contacto === "ludo@mail.com" && p.vendedor_telefono === "2915551234",
     "dueña, mail y teléfono de la tienda copiados")
  ok((await q(`select comprador_email from public.pedidos where id = $1`, [deAnonima]))[0].comprador_email === null,
     "un mail .invalid no se copia")
  const item = (await q(`select * from public.pedido_items where pedido_id = $1`, [viejo]))[0]
  ok(Number(item.producto_id_original) === prod && item.descripcion === "De cerámica", "ítem: producto_id_original y descripción")
  ok(await n(`select count(*) n from privado.pedido_eventos where pedido_id = $1`, [viejo]) === 1,
     "una sola fila de evento por pedido viejo (aunque la migración corra dos veces)")
}

console.log("\n2. La historia de estados")
{
  const p = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado) values ($1, $2, 'pendiente') returning id`, [compradora, t]))[0].id
  await db.query(`update public.pedidos set estado = 'pagado', mp_payment_id = '999' where id = $1`, [p])
  await db.query(`update public.pedidos set comprador_telefono = '1' where id = $1`, [p])
  await db.query(`update public.pedidos set estado = 'cancelado', cancelado_motivo = 'prueba' where id = $1`, [p])
  const ev = await q(`select estado_anterior, estado_nuevo, mp_payment_id, cancelado_motivo, quien_rol from privado.pedido_eventos where pedido_id = $1 order by id`, [p])
  ok(ev.length === 3, "tres eventos: crear, pagar, cancelar (cambiar el teléfono no cuenta)")
  ok(ev[0].estado_anterior === null && ev[0].estado_nuevo === "pendiente", "crear: null -> pendiente")
  ok(ev[1].estado_anterior === "pendiente" && ev[1].estado_nuevo === "pagado" && ev[1].mp_payment_id === "999", "pagar: con el id del pago")
  ok(ev[2].estado_nuevo === "cancelado" && ev[2].cancelado_motivo === "prueba", "cancelar: con el motivo")
  ok(!!ev[0].quien_rol, "anota quién (el rol)")
  let error = null
  try { await db.query(`delete from privado.pedido_eventos where pedido_id = $1`, [p]) } catch (e) { error = e }
  ok(error && /no se edita/i.test(error.message), "un evento no se puede borrar")
  error = null
  try { await db.query(`update privado.pedido_eventos set estado_nuevo = 'x' where pedido_id = $1`, [p]) } catch (e) { error = e }
  ok(error && /no se edita/i.test(error.message), "ni editar")
}

console.log("\n3. Eliminar un producto lo archiva")
{
  const p2 = (await q(`insert into public.productos (vendedor_id, nombre, descripcion) values ($1, 'Mate', 'Calabaza') returning id`, [t]))[0].id
  await db.query(`insert into public.producto_media (producto_id, url) values ($1, 'productos/1/m.webp')`, [p2])
  await db.query(`insert into public.producto_variantes (producto_id, imagen_url) values ($1, 'productos/1/v.webp')`, [p2])
  await db.query(`insert into public.denuncias_productos (producto_id, motivo) values ($1, 'falso')`, [p2])
  const ped = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado) values ($1, $2, 'despachado') returning id`, [compradora, t]))[0].id
  await db.query(`insert into public.pedido_items (pedido_id, producto_id, producto_id_original, nombre, descripcion) values ($1, $2, $3, 'Mate', 'Calabaza')`, [ped, p2, p2])

  const borrados = (await q(`select privado.borrar_productos(array[$1]::integer[]) as n`, [p2]))[0].n
  ok(borrados === 1, "el producto se borra de la tienda")
  const a = (await q(`select * from privado.productos_eliminados where producto_id = $1`, [p2]))[0]
  ok(a && a.producto.nombre === "Mate" && a.producto.descripcion === "Calabaza", "la copia tiene la fila")
  ok(a && a.fotos.length === 1 && a.variantes.length === 1, "y sus fotos y variantes")
  ok(a && a.denuncias.length === 1 && a.denuncias[0].motivo === "falso", "y sus denuncias")
  const item = (await q(`select producto_id, producto_id_original, nombre, descripcion from public.pedido_items where pedido_id = $1`, [ped]))[0]
  ok(item.producto_id === null && Number(item.producto_id_original) === p2 && item.descripcion === "Calabaza",
     "el ítem del pedido: producto_id en null, pero conserva el original y la descripción")
}

console.log("\n4. Eliminar una reseña la archiva")
{
  const ped = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado) values ($1, $2, 'entregado') returning id`, [compradora, t]))[0].id
  const r = (await q(`insert into public.resenas (pedido_id, vendedor_id, comprador_id, estrellas, texto) values ($1, $2, $3, 1, 'Horrible') returning id`, [ped, t, compradora]))[0].id
  await db.query(`insert into public.respuestas_resena (resena_id, texto) values ($1, 'Lamentamos')`, [r])
  // Lo que hace resenas_no_se_editan en Supabase: al eliminar, el texto va a null.
  await db.query(`update public.resenas set eliminada_en = now(), texto = null where id = $1`, [r])
  const a = (await q(`select * from privado.resenas_eliminadas where resena_id = $1`, [r]))[0]
  ok(a && a.resena.texto === "Horrible", "la copia guarda el texto de antes")
  ok(a && a.respuesta?.texto === "Lamentamos", "y la respuesta de la tienda")
  ok(await n(`select count(*) n from public.respuestas_resena where resena_id = $1`, [r]) === 0, "lo público no cambia: la respuesta se saca")
  ok((await q(`select texto from public.resenas where id = $1`, [r]))[0].texto === null, "y la reseña queda sin texto")
}

console.log("\n5. Lo privado no lo lee el navegador")
for (const tabla of ["privado.pedido_eventos", "privado.productos_eliminados", "privado.resenas_eliminadas"]) {
  ok(!(await q(`select has_table_privilege('anon', $1, 'select') or has_table_privilege('authenticated', $1, 'select') as p`, [tabla]))[0].p, tabla)
}

console.log(fallas ? `\n✗ ${fallas} falla(s).` : "\n✓ Todo bien.")
process.exit(fallas ? 1 : 0)
