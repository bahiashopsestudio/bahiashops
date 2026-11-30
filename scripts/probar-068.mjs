// Prueba de la migración 068 (registro de acciones del admin, candado de
// «borrar tienda de prueba», cambiar DNI y CUIT desde el admin, interesados
// descartados y planes especiales guardados) contra una base local (PGlite).
// No toca Supabase.
//
//   npm run probar:068

import { readFileSync } from "node:fs"
import { baseDeTiendas } from "./base-tiendas-prueba.mjs"

const leer = (f) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), "utf8")

let fallas = 0
const ok = (cond, msg) => { if (!cond) { fallas++; console.log("  ✗ FALLA:", msg) } else console.log("  ✓", msg) }

const { db, q, n } = await baseDeTiendas()
await db.exec(`
  alter table public.productos add column descripcion text;
  alter table public.vendedores add column cuit text;
  create table public.vendedor_suscripciones (id serial primary key,
    vendedor_id integer references public.vendedores on delete set null, estado text, payer_email text);
  create table public.resenas (id bigserial primary key,
    pedido_id bigint not null references public.pedidos(id) on delete cascade,
    vendedor_id integer not null references public.vendedores(id) on delete cascade, texto text, eliminada_en timestamptz);
  create table public.respuestas_resena (resena_id bigint primary key references public.resenas(id) on delete cascade, texto text);
  create table public.denuncias_productos (id bigserial primary key,
    producto_id integer not null references public.productos(id) on delete cascade, motivo text);
  create table public.servicios_interesados (id bigserial primary key, email text unique, rubro text, creado_en timestamptz not null default now());
  create table public.vendedor_planes (vendedor_id integer primary key references public.vendedores(id) on delete cascade,
    plan_clave text, precio_mensual int);
  grant select (id, direccion, latitud, longitud, direccion_visible) on public.vendedores to anon, authenticated;
`)
for (const m of ["058_conservar_datos.sql", "059_sin_borrados_en_cascada.sql", "060_pedido_se_cuenta_solo.sql",
                 "061_direccion_privada.sql", "062_cerrar_lectura_direccion.sql", "063_pedidos_privado.sql",
                 "064_dni_y_cuit.sql", "065_borrar_cuit_viejo.sql", "067_titular_cuit_y_cuentas_mp.sql"]) await db.exec(leer(m))
await db.exec(leer("068_registro_y_candados_admin.sql"))
await db.exec(leer("068_registro_y_candados_admin.sql"))
console.log("058 a 067, y 068 dos veces, sin errores.\n")

let seq = 0
const uid = () => `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`
async function cuenta(email) {
  const id = uid()
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email])
  await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, $2, 'Ana', 'Pérez')`, [id, email])
  return id
}
const tienda = async (u, slug) => (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, $2, $2) returning id`, [u, slug]))[0].id
const rpc = async (sql, p) => (await q(`select ${sql} as r`, p))[0].r
const registro = async (accion, id) => q(`select * from privado.acciones_admin where accion = $1 and objeto_id = $2 order by id`, [accion, String(id)])

const admin = await cuenta("admin@mail.com")
const duena = await cuenta("duena@mail.com")
const compradora = await cuenta("compradora@mail.com")

console.log("1. Borrar tienda de prueba, con candado")
{
  const t = await tienda(duena, "ludo")
  // Una venta pagada (como Ludoméstica).
  const p = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado, mp_payment_id) values ($1, $2, 'entregado', '999') returning id`, [compradora, t]))[0].id
  await db.query(`insert into public.pedido_items (pedido_id, nombre) values ($1, 'Taza')`, [p])
  await db.query(`insert into public.pedidos_privado (pedido_id, comprador_email) values ($1, 'compradora@mail.com')`, [p])
  await db.query(`insert into public.productos (vendedor_id, nombre) values ($1, 'Taza')`, [t])

  ok((await rpc(`public.rpc_borrar_tienda_de_prueba($1)`, [t])).motivo === "falta_admin", "la versión vieja (código publicado) ya no borra nada")
  ok((await rpc(`public.rpc_borrar_tienda_de_prueba($1, $2)`, [t, admin])).motivo === "no_marcada", "sin marcar como de prueba: no se borra")
  ok(await n(`select count(*) n from public.vendedores where id = $1`, [t]) === 1, "la tienda sigue")

  ok((await rpc(`public.rpc_marcar_tienda_prueba($1, $2, true)`, [t, admin])).ok, "el admin la marca como de prueba")
  ok((await registro("marcar_tienda_prueba", t)).length === 1, "y queda en el registro")

  await db.exec(`update privado.ajustes set valor = false where clave = 'borrar_tiendas_de_prueba'`)
  ok((await rpc(`public.rpc_borrar_tienda_de_prueba($1, $2)`, [t, admin])).motivo === "apagado", "con el interruptor apagado: no se borra")
  ok(!(await rpc(`public.rpc_borrar_tiendas_de_prueba_activo()`)), "rpc_borrar_tiendas_de_prueba_activo dice false")
  await db.exec(`update privado.ajustes set valor = true where clave = 'borrar_tiendas_de_prueba'`)

  const r = await rpc(`public.rpc_borrar_tienda_de_prueba($1, $2)`, [t, admin])
  ok(r.ok && r.pedidos_borrados === 1, "marcada y encendido: se borra, aunque tenga una venta pagada")
  const reg = await registro("borrar_tienda_prueba", t)
  ok(reg.length === 1 && reg[0].admin_id === admin, "el borrado queda en el registro, con quién lo hizo")
  ok(reg[0]?.detalle?.tienda?.nombre_negocio === "ludo" && reg[0]?.detalle?.pedidos_con_pago === 1 && reg[0]?.detalle?.productos === 1,
     "con la fila de la tienda y cuántos pedidos (y con pago) y productos tenía")
  ok(await n(`select count(*) n from privado.productos_eliminados where vendedor_id = $1`, [t]) === 1, "sus productos quedan archivados (060)")

  const t2 = await tienda(duena, "otra")
  await rpc(`public.rpc_marcar_tienda_prueba($1, $2, true)`, [t2, admin])
  ok((await rpc(`public.rpc_marcar_tienda_prueba($1, $2, false)`, [t2, admin])).ok, "se puede desmarcar")
  ok((await rpc(`public.rpc_borrar_tienda_de_prueba($1, $2)`, [t2, admin])).motivo === "no_marcada", "y desmarcada ya no se borra")
  ok((await registro("desmarcar_tienda_prueba", t2)).length === 1, "desmarcar también queda en el registro")
}

console.log("\n2. Cambiar DNI y CUIT desde el admin")
{
  const u = await cuenta("dni@mail.com")
  await rpc(`public.rpc_guardar_dni($1, '12345678')`, [u])
  ok((await rpc(`public.rpc_admin_cambiar_dni($1, '23456789', $2, '')`, [u, admin])).motivo === "falta_motivo", "sin motivo: no cambia")
  ok((await rpc(`public.rpc_admin_cambiar_dni($1, '123', $2, 'error de tipeo')`, [u, admin])).motivo === "invalido", "DNI inválido: no cambia")
  ok((await rpc(`public.rpc_admin_cambiar_dni($1, '23456789', $2, 'error de tipeo')`, [u, admin])).ok, "con motivo: cambia")
  const reg = await registro("cambiar_dni", u)
  ok(reg.length === 1 && reg[0].detalle.antes === "12345678" && reg[0].detalle.despues === "23456789" && reg[0].detalle.motivo === "error de tipeo",
     "el registro guarda el DNI de antes, el nuevo y el motivo")
  const otro = await cuenta("otro@mail.com")
  await rpc(`public.rpc_guardar_dni($1, '34567890')`, [otro])
  ok((await rpc(`public.rpc_admin_cambiar_dni($1, '34567890', $2, 'prueba')`, [u, admin])).motivo === "en_uso", "un DNI de otra cuenta abierta: en_uso")

  const t = await tienda(u, "cuit")
  ok((await rpc(`public.rpc_admin_cambiar_cuit($1, '27123456780', 'tercero', 'Ludo SRL', $2, 'lo pidió por mail')`, [t, admin])).ok,
     "carga un CUIT a una tienda que no tenía (las de antes)")
  ok((await rpc(`public.rpc_admin_cambiar_cuit($1, '20234567897', 'propio', null, $2, 'corrección')`, [t, admin])).ok,
     "lo cambia por otro, a nombre de la dueña (coincide con su DNI nuevo)")
  const regC = await registro("cambiar_cuit", t)
  ok(regC.length >= 1 && regC[0].detalle.antes.cuit === null && regC[0].detalle.despues.cuit === "27123456780", "el registro guarda el CUIT de antes y el nuevo")
  ok((await rpc(`public.rpc_admin_cambiar_cuit($1, '27123456780', 'propio', null, $2, 'x')`, [t, admin])).motivo === "falta_motivo", "motivo muy corto: no cambia")
}

console.log("\n3. Interesados de Servicios y planes especiales")
{
  const i = (await q(`insert into public.servicios_interesados (email, rubro) values ('a@b.com', 'plomería') returning id`))[0].id
  await db.query(`update public.servicios_interesados set descartado_en = now(), descartado_por = $2 where id = $1`, [i, admin])
  ok(await n(`select count(*) n from public.servicios_interesados where id = $1 and descartado_en is not null`, [i]) === 1, "descartar deja la fila guardada")

  // Se vuelve a anotar con el mismo mail (y otro rubro).
  ok((await rpc(`privado.registrar_interes_servicios('A@b.com ', 'electricidad')`)).ok, "se vuelve a anotar")
  const re = (await q(`select * from public.servicios_interesados where id = $1`, [i]))[0]
  ok(re.descartado_en === null && re.reanotado_en && re.descartado_antes_en, "vuelve a la lista, con reanotado_en y la marca de cuándo se la descartó")
  ok(re.rubro === "electricidad" && re.rubro_anterior === "plomería", "el rubro nuevo, y el anterior guardado")
  ok(await n(`select count(*) n from public.servicios_interesados where email = 'a@b.com'`) === 1, "sigue siendo una sola fila (no se duplica)")
  const antes = re.reanotado_en
  await rpc(`privado.registrar_interes_servicios('a@b.com', 'gas')`)
  const sigue = (await q(`select * from public.servicios_interesados where id = $1`, [i]))[0]
  ok(sigue.rubro === "electricidad" && String(sigue.reanotado_en) === String(antes), "si no estaba descartada, anotarse otra vez no cambia nada (como antes)")

  const t = await tienda(duena, "plan")
  await db.query(`insert into public.vendedor_planes (vendedor_id, plan_clave, precio_mensual) values ($1, 'especial', 5000)`, [t])
  await db.query(`delete from public.vendedor_planes where vendedor_id = $1`, [t])
  const h = await q(`select * from privado.vendedor_planes_historial where vendedor_id = $1`, [t])
  ok(h.length === 1 && h[0].plan.precio_mensual === 5000, "quitar un plan especial deja una copia en el historial")
}

console.log("\n4. El registro no se toca y nada lo lee el navegador")
{
  let error = null
  try { await db.exec(`delete from privado.acciones_admin`) } catch (e) { error = e }
  ok(error && /no se edita/i.test(error.message), "el registro no se puede borrar")
  error = null
  try { await db.exec(`update privado.acciones_admin set accion = 'x'`) } catch (e) { error = e }
  ok(error && /no se edita/i.test(error.message), "ni editar")
  for (const [rol, obj, tipo] of [["anon", "privado.acciones_admin", "t"], ["authenticated", "privado.acciones_admin", "t"],
    ["authenticated", "privado.ajustes", "t"], ["authenticated", "privado.vendedor_planes_historial", "t"]]) {
    ok(!(await q(`select has_table_privilege($1, $2, 'select') as p`, [rol, obj]))[0].p, `${rol} no lee ${obj}`)
  }
  ok(!(await q(`select has_column_privilege('anon', 'public.vendedores', 'prueba_marcada_en', 'select') as p`))[0].p, "anon no ve qué tiendas son de prueba")
  for (const f of ["public.rpc_borrar_tienda_de_prueba(integer, uuid)", "public.rpc_borrar_tienda_de_prueba(integer)",
                   "public.rpc_marcar_tienda_prueba(integer, uuid, boolean)", "public.rpc_admin_cambiar_dni(uuid, text, uuid, text)",
                   "public.rpc_admin_cambiar_cuit(integer, text, text, text, uuid, text)", "public.rpc_registrar_accion_admin(uuid, text, text, text, jsonb)"]) {
    ok(!(await q(`select has_function_privilege('authenticated', $1, 'execute') as p`, [f]))[0].p, `authenticated no ejecuta ${f.split("(")[0]}`)
  }
}

console.log(fallas ? `\n✗ ${fallas} falla(s).` : "\n✓ Todo bien.")
process.exit(fallas ? 1 : 0)
