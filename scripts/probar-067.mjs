// Prueba de la migración 067 (a nombre de quién está el CUIT, e historial de
// cuentas de Mercado Pago) contra una base local (PGlite), y de
// src/lib/identidadMp.js (la comparación). No toca Supabase.
//
//   npm run probar:067

import { readFileSync } from "node:fs"
import { register } from "node:module"
import { baseDeTiendas } from "./base-tiendas-prueba.mjs"

const src = new URL("../src/", import.meta.url).href
register("data:text/javascript," + encodeURIComponent(`
const src = ${JSON.stringify(src)}
export function resolve(e, c, s) {
  if (e.startsWith('@/')) { const r = src + e.slice(2); return s(/\\.[a-z]+$/.test(r) ? r : r + '.js', c) }
  return s(e, c)
}`))
const { documentoDeMp, compararConCuit, filaDeCuentaMp } = await import("../src/lib/identidadMp.js")
const { cuitNoCoincideConDni } = await import("../src/lib/identidad.js")

const leer = (f) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), "utf8")

let fallas = 0
const ok = (cond, msg) => { if (!cond) { fallas++; console.log("  ✗ FALLA:", msg) } else console.log("  ✓", msg) }

console.log("1. La comparación (identidadMp.js)")
{
  // La forma real de /users/me en una cuenta personal (30/11): DNI completo,
  // company con textos vacíos.
  const personal = { identification: { type: "DNI", number: "12345678" }, company: { identification: "", corporate_name: "" } }
  const d = documentoDeMp(personal)
  ok(d.doc_tipo === "DNI" && d.doc_numero === "12345678" && d.empresa_cuit === null && d.empresa_razon_social === null, "lee el DNI y deja la empresa vacía en null")
  ok(compararConCuit(d, "20123456786") === "coincide", "DNI de MP = el del medio de un CUIT de persona: coincide")
  ok(compararConCuit(d, "27123456780") === "coincide", "también con prefijo 27")
  ok(compararConCuit(d, "20876543215") === "no_coincide", "otro DNI: no coincide")
  ok(compararConCuit(d, "30712345671") === "no_coincide", "un DNI contra un CUIT de empresa no coincide")
  const empresa = documentoDeMp({ identification: { type: "CUIT", number: "30-71234567-1" }, company: { identification: "30712345671", corporate_name: "Ludo SRL" } })
  ok(empresa.doc_numero === "30712345671" && empresa.empresa_razon_social === "Ludo SRL", "lee CUIT y razón social de una empresa (sin guiones)")
  ok(compararConCuit(empresa, "30712345671") === "coincide", "el mismo CUIT de empresa: coincide")
  ok(compararConCuit(empresa, "20123456786") === "no_coincide", "otra empresa u otra persona: no coincide")
  ok(compararConCuit(d, null) === "sin_cuit" && compararConCuit(d, "") === "sin_cuit", "tienda sin CUIT: sin_cuit")
  ok(compararConCuit(documentoDeMp({}), "20123456786") === "sin_datos", "MP sin documento: sin_datos")
  ok(filaDeCuentaMp({ datosUsersMe: null, mpUserId: 5, nickname: "x", cuitTienda: "20123456786" }).comparacion === "sin_datos",
     "si /users/me no respondió y hay CUIT: sin_datos")
  ok(filaDeCuentaMp({ datosUsersMe: null, mpUserId: 5, nickname: "x", cuitTienda: null }).comparacion === "sin_cuit",
     "si no respondió y no hay CUIT: sin_cuit")
  const fila = filaDeCuentaMp({ datosUsersMe: personal, mpUserId: 99, nickname: "Lu", cuitTienda: "20-12345678-6" })
  ok(fila.mp_user_id === "99" && fila.cuit_tienda === "20123456786" && fila.comparacion === "coincide", "arma la fila del historial")
  // DNI de 7 dígitos: en el CUIT va con un 0 adelante (20-01234567-5).
  const siete = documentoDeMp({ identification: { type: "DNI", number: "1234567" } })
  ok(compararConCuit(siete, "20012345675") === "coincide", "DNI de 7 dígitos en MP contra CUIT 20-01234567-5: coincide")
  ok(compararConCuit(documentoDeMp({ identification: { type: "DNI", number: "01234567" } }), "20012345675") === "coincide",
     "y también si MP lo informa con el 0 adelante")
  ok(compararConCuit(siete, "20123456786") === "no_coincide", "DNI de 7 dígitos contra otro CUIT: no coincide")
  ok(!cuitNoCoincideConDni("20012345675", "1234567") && cuitNoCoincideConDni("20123456786", "1234567"),
     "el chequeo del alta (navegador y ruta) también acepta el DNI de 7 dígitos")
}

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
  grant select (id, direccion, latitud, longitud, direccion_visible) on public.vendedores to anon, authenticated;
`)
for (const m of ["058_conservar_datos.sql", "059_sin_borrados_en_cascada.sql", "060_pedido_se_cuenta_solo.sql",
                 "061_direccion_privada.sql", "062_cerrar_lectura_direccion.sql", "063_pedidos_privado.sql",
                 "064_dni_y_cuit.sql", "065_borrar_cuit_viejo.sql"]) await db.exec(leer(m))
await db.exec(leer("067_titular_cuit_y_cuentas_mp.sql"))
await db.exec(leer("067_titular_cuit_y_cuentas_mp.sql"))
console.log("\n058 a 065, y 067 dos veces, sin errores.\n")

let seq = 0
const uid = () => `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`
async function cuenta(email) {
  const id = uid()
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email])
  await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, $2, 'Ana', 'Pérez')`, [id, email])
  return id
}
const tienda = async (u, slug) => (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, $2, $2) returning id`, [u, slug]))[0].id
const cuit6 = async (t, c, u, v, tit, nom) => (await q(`select public.rpc_guardar_cuit($1, $2, $3, $4, $5, $6) as r`, [t, c, u, v, tit, nom]))[0].r
const cuit4 = async (t, c, u, v) => (await q(`select public.rpc_guardar_cuit($1, $2, $3, $4) as r`, [t, c, u, v]))[0].r

console.log("2. A nombre de quién está el CUIT")
{
  const u = await cuenta("u@mail.com")
  await q(`select public.rpc_guardar_dni($1, '12345678')`, [u])
  const t = await tienda(u, "uno")
  ok((await cuit6(null, "20876543215", u, true, "propio", null)).motivo === "no_coincide_dni", "«a mi nombre» con un CUIT que no es de su DNI: no_coincide_dni")
  ok((await cuit6(null, "30712345671", u, true, "propio", null)).motivo === "titular_empresa", "«a mi nombre» con un CUIT de empresa: titular_empresa")
  ok((await cuit6(null, "20123456786", u, true, null, null)).motivo === "falta_titular", "sin elegir titular: falta_titular")
  ok((await cuit6(null, "20876543215", u, true, "tercero", "")).motivo === "falta_titular", "«de otra persona» sin nombre: falta_titular")
  ok((await cuit6(null, "20876543215", u, true, "tercero", "Juan Gómez")).ok, "«de otra persona» con nombre: ok")
  ok((await cuit6(t, "20123456786", u, false, "propio", "lo que sea")).ok, "«a mi nombre» que coincide: se guarda")
  const fila = (await q(`select cuit, cuit_titular, cuit_titular_nombre from public.vendedores_privado where vendedor_id = $1`, [t]))[0]
  ok(fila.cuit === "20123456786" && fila.cuit_titular === "propio" && fila.cuit_titular_nombre === null, "guarda titular propio, sin nombre")
  ok((await cuit6(t, "20876543215", u, false, "tercero", "Otro")).motivo === "ya_cargado", "otro CUIT distinto: ya_cargado")

  // Lo que guardó el código de antes (cuatro parámetros) sigue andando, y se
  // le puede completar el titular con el mismo CUIT.
  const v = await cuenta("v@mail.com")
  const t2 = await tienda(v, "dos")
  ok((await cuit4(t2, "27123456780", v, false)).ok, "la versión de cuatro parámetros sigue andando (código publicado)")
  ok((await q(`select cuit_titular from public.vendedores_privado where vendedor_id = $1`, [t2]))[0].cuit_titular === null, "y deja el titular en null")
  ok((await cuit6(t2, "27123456780", v, false, "tercero", "Ludo SRL")).ok, "con el mismo CUIT se completa el titular")
  const f2 = (await q(`select cuit_titular, cuit_titular_nombre from public.vendedores_privado where vendedor_id = $1`, [t2]))[0]
  ok(f2.cuit_titular === "tercero" && f2.cuit_titular_nombre === "Ludo SRL", "titular tercero con su nombre")
}

console.log("\n2b. DNI de 7 dígitos y una tienda como «Prueba 1»")
{
  const s = await cuenta("siete@mail.com")
  await q(`select public.rpc_guardar_dni($1, '1234567')`, [s])
  ok((await cuit6(null, "20012345675", s, true, "propio", null)).ok, "«a mi nombre» con DNI 1234567 y CUIT 20-01234567-5: ok")
  ok((await cuit6(null, "20123456786", s, true, "propio", null)).motivo === "no_coincide_dni", "y con otro CUIT: no_coincide_dni")

  // Como «Prueba 1»: guardada con el código de antes (sin titular), con un
  // CUIT que no es el de su DNI, y la tienda cerrada. La 067 otra vez encima.
  const pr = await cuenta("prueba1@mail.com")
  await q(`select public.rpc_guardar_dni($1, '1000002')`, [pr])
  const tpr = await tienda(pr, "prueba-1")
  ok((await cuit4(tpr, "20876543215", pr, false)).ok, "se guarda con la versión vieja aunque no coincida con el DNI (como pasó)")
  await db.query(`update public.vendedores set cerrada_en = now() where id = $1`, [tpr])
  let error = null
  try { await db.exec(leer("067_titular_cuit_y_cuentas_mp.sql")) } catch (e) { error = e }
  ok(!error, "la 067 corre encima sin fallar")
  const fpr = (await q(`select cuit, cuit_titular from public.vendedores_privado where vendedor_id = $1`, [tpr]))[0]
  ok(fpr.cuit === "20876543215" && fpr.cuit_titular === null, "y la deja como estaba: mismo CUIT, titular sin dato")
  ok(await n(`select count(*) n from public.vendedores_cuentas_mp where vendedor_id = $1`, [tpr]) === 0, "sin ninguna fila en el historial ni en «Revisar titular»")
}

console.log("\n3. Historial de cuentas de Mercado Pago")
{
  const u = await cuenta("h@mail.com")
  const t = await tienda(u, "tres")
  await db.query(`insert into public.mercadopago_cuentas (vendedor_id, access_token, mp_user_id) values ($1, 'T', '1')`, [t])
  await db.query(`insert into public.vendedores_cuentas_mp (vendedor_id, mp_user_id, comparacion) values ($1, '1', 'no_coincide')`, [t])
  await db.query(`insert into public.vendedores_cuentas_mp (vendedor_id, mp_user_id, comparacion, desconectada_en) values ($1, '0', 'coincide', now())`, [t])
  let error = null
  try { await db.query(`insert into public.vendedores_cuentas_mp (vendedor_id, comparacion) values ($1, 'cualquiera')`, [t]) } catch (e) { error = e }
  ok(error && /check|violates/i.test(error.message), "comparación inválida: rechazada")
  error = null
  try { await db.query(`delete from public.vendedores where id = $1`, [t]) } catch (e) { error = e }
  ok(error && /foreign key|violates/i.test(error.message), "borrar la tienda a mano no se lleva el historial (RESTRICT)")
  await q(`select privado.cerrar_tienda($1)`, [t])
  ok(await n(`select count(*) n from public.vendedores_cuentas_mp where vendedor_id = $1 and desconectada_en is null`, [t]) === 0,
     "cerrar la tienda anota la desconexión en el historial")
  ok(await n(`select count(*) n from public.vendedores_cuentas_mp where vendedor_id = $1`, [t]) === 2, "y no borra ninguna fila")

  const p = await cuenta("p@mail.com")
  const tp = await tienda(p, "prueba")
  await db.query(`insert into public.vendedores_cuentas_mp (vendedor_id, comparacion) values ($1, 'sin_cuit')`, [tp])
  const r = (await q(`select public.rpc_borrar_tienda_de_prueba($1) as r`, [tp]))[0].r
  ok(r.ok && await n(`select count(*) n from public.vendedores_cuentas_mp where vendedor_id = $1`, [tp]) === 0, "borrar tienda de prueba sí se lo lleva")
}

console.log("\n4. Permisos")
{
  for (const [rol, permiso] of [["anon", "select"], ["authenticated", "select"], ["authenticated", "insert"], ["authenticated", "update"]]) {
    ok(!(await q(`select has_table_privilege($1, 'public.vendedores_cuentas_mp', $2) as p`, [rol, permiso]))[0].p, `${rol} no puede ${permiso} en vendedores_cuentas_mp`)
  }
  ok((await q(`select relrowsecurity as r from pg_class where oid = 'public.vendedores_cuentas_mp'::regclass`))[0].r, "RLS activo")
  ok(!(await q(`select has_function_privilege('authenticated', 'public.rpc_guardar_cuit(integer, text, uuid, boolean, text, text)', 'execute') as p`))[0].p,
     "authenticated no ejecuta el rpc nuevo")
  ok((await q(`select has_function_privilege('service_role', 'public.rpc_guardar_cuit(integer, text, uuid, boolean, text, text)', 'execute') as p`))[0].p,
     "service_role sí")
}

console.log(fallas ? `\n✗ ${fallas} falla(s).` : "\n✓ Todo bien.")
process.exit(fallas ? 1 : 0)
