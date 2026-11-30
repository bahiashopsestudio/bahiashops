// Prueba de la migración 058 (cerrar cuentas y tiendas sin borrar nada)
// contra una base local (PGlite: Postgres real en WebAssembly). No toca
// Supabase ni ninguna base real.
//
//   npm run probar:058
//
// La base es la de base-tiendas-prueba.mjs (016, 007, 030 y 031 reales), con
// la 058 corrida dos veces encima.

import { readFileSync } from "node:fs"
import { baseDeTiendas } from "./base-tiendas-prueba.mjs"

const M058 = readFileSync(new URL("../sql/migrations/058_conservar_datos.sql", import.meta.url), "utf8")

let fallas = 0
const ok = (cond, msg) => { if (!cond) { fallas++; console.log("  ✗ FALLA:", msg) } else console.log("  ✓", msg) }

const { db, q, n } = await baseDeTiendas()

// Lo que la 058 toca y la base de prueba no tiene: la tabla de suscripciones
// (048) y los disparadores que se sacan, de mentira, para ver que se van.
await db.exec(`
  create table public.vendedor_suscripciones (id serial primary key,
    vendedor_id integer references public.vendedores on delete set null, estado text, payer_email text);
  create function privado.denuncias_sin_duena_al_cerrar_cuenta() returns trigger language plpgsql as $$ begin return null; end $$;
  create trigger denuncias_sin_duena_al_cerrar_cuenta after update on public.usuarios
    for each row execute function privado.denuncias_sin_duena_al_cerrar_cuenta();
  create function privado.codigos_email_borrar_al_cerrar_cuenta() returns trigger language plpgsql as $$ begin return null; end $$;
  create trigger codigos_email_borrar_al_cerrar_cuenta after update on public.usuarios
    for each row execute function privado.codigos_email_borrar_al_cerrar_cuenta();
`)

await db.exec(M058)
await db.exec(M058)
console.log("Migración corrida dos veces sin errores.\n")

await db.exec(`
  create trigger vendedores_sin_suscripcion_viva before update or delete on public.vendedores
    for each row execute function privado.vendedores_sin_suscripcion_viva();
`)

let seq = 0
const uid = () => `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`
async function cuenta(email) {
  const id = uid()
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{"full_name": "Ana Pérez"}')`, [id, email])
  await db.query(`insert into auth.identities (user_id) values ($1)`, [id])
  await db.query(`insert into auth.sessions (user_id) values ($1)`, [id])
  await db.query(`insert into public.usuarios (id, email, nombre, apellido, nombre_usuario, telefono)
    values ($1, $2, 'Ana', 'Pérez', $3, '2915551234')`, [id, email, `apodo${seq}`])
  await db.query(`insert into public.direcciones (usuario_id, calle) values ($1, 'Alsina')`, [id])
  await db.query(`insert into public.votos_funciones (usuario_id) values ($1)`, [id])
  await db.query(`insert into public.mensajes_contacto (email, usuario_id) values ($1, $2)`, [email, id])
  await db.query(`insert into public.leads_gastronomia (email) values ($1)`, [email])
  return id
}
async function tienda(usuario, { pausada = true } = {}) {
  const id = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug, descripcion_corta, instagram,
      telefono_contacto, email_contacto, logo_url, direccion, latitud, longitud, direccion_visible, mercadopago_conectado)
    values ($1, $2, $3, 'Juegos', '@ludo', '2915551234', 'ludo@mail.com', 'logos/x.webp', 'Alsina 235', -38.7, -62.2, true, true)
    returning id`, [usuario, `Tienda ${seq}`, `tienda-${seq}`]))[0].id
  if (pausada) await db.query(`update public.vendedores set pausada_en = now(), mensaje_pausa = 'Vacaciones' where id = $1`, [id])
  await db.query(`insert into public.mercadopago_cuentas (vendedor_id, access_token, mp_user_id) values ($1, 'TOKEN', '123')`, [id])
  await db.query(`insert into public.vendedor_sellos (vendedor_id) values ($1)`, [id])
  return id
}
async function producto(vendedor) {
  const id = (await q(`insert into public.productos (vendedor_id, nombre) values ($1, 'Taza') returning id`, [vendedor]))[0].id
  await db.query(`insert into public.producto_media (producto_id, url) values ($1, 'productos/1/a.webp')`, [id])
  await db.query(`insert into public.favoritos (usuario_id, producto_id) values ((select usuario_id from public.vendedores where id = $1), $2)`, [vendedor, id])
  return id
}
async function pedido(comprador, vendedor, estado) {
  const id = (await q(`insert into public.pedidos (comprador_id, vendedor_id, estado, comprador_nombre, comprador_apellido,
      comprador_telefono, direccion_id, direccion_copia)
    values ($1, $2, $3, 'Ana', 'Pérez', '2915551234', (select id from public.direcciones where usuario_id = $1 limit 1), '{"calle": "Alsina"}')
    returning id`, [comprador, vendedor, estado]))[0].id
  await db.query(`insert into public.pedido_items (pedido_id, nombre) values ($1, 'Taza')`, [id])
  return id
}
const cerrar = async (id) => (await q(`select public.rpc_cerrar_cuenta($1) as r`, [id]))[0].r
const usuario = async (id) => (await q(`select * from public.usuarios where id = $1`, [id]))[0]
const authUser = async (id) => (await q(`select * from auth.users where id = $1`, [id]))[0]

const duena = await cuenta("duena@mail.com")
const otra = await tienda(duena, { pausada: false })

console.log("1. Cuenta sin pedidos ni tienda: se cierra, no se borra")
{
  const u = await cuenta("sola@mail.com")
  const r = await cerrar(u)
  ok(r.ok && r.resultado === "cerrada", "resultado 'cerrada'")
  const fila = await usuario(u)
  ok(fila && fila.cerrada_en, "la fila de usuarios sigue, con cerrada_en")
  ok(fila.email === "sola@mail.com" && fila.nombre === "Ana" && fila.apellido === "Pérez"
     && fila.nombre_usuario && fila.telefono === "2915551234", "conserva mail, nombre, apellido, apodo y teléfono")
  const a = await authUser(u)
  ok(a && a.email.endsWith("@cuenta-eliminada.invalid") && a.banned_until, "auth.users sigue: mail .invalid y baneada")
  ok(await n(`select count(*) n from auth.identities where user_id = $1`, [u]) === 0, "identidades borradas (Google no vuelve a entrar)")
  ok(await n(`select count(*) n from auth.sessions where user_id = $1`, [u]) === 0, "sesiones borradas")
  const copia = (await q(`select * from privado.cuentas_cerradas where usuario_id = $1`, [u]))[0]
  ok(copia && copia.auth_usuario.email === "sola@mail.com" && copia.auth_usuario.raw_user_meta_data.full_name === "Ana Pérez",
     "privado.cuentas_cerradas guarda el mail y los metadatos de auth")
  ok(copia && jsonbLargo(copia.auth_identidades) === 1, "y las identidades")
  ok(copia && !("encrypted_password" in copia.auth_usuario), "sin la contraseña")
  ok(await n(`select count(*) n from public.direcciones where usuario_id = $1`, [u]) === 1, "conserva las direcciones")
  ok(await n(`select count(*) n from public.votos_funciones where usuario_id = $1`, [u]) === 1, "conserva los votos")
  ok(await n(`select count(*) n from public.mensajes_contacto where usuario_id = $1`, [u]) === 1, "conserva los mensajes de contacto")
  ok(await n(`select count(*) n from public.leads_gastronomia where email = 'sola@mail.com'`) === 1, "conserva los contactos de gastronomía")
  const r2 = await cerrar(u)
  ok(r2.ok && r2.resultado === "ya_cerrada", "cerrarla otra vez: ya_cerrada")
}

console.log("\n2. El mismo mail puede volver a registrarse")
{
  const nueva = uid()
  await db.query(`insert into auth.users (id, email) values ($1, 'sola@mail.com')`, [nueva])
  let error = null
  try { await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, 'sola@mail.com', 'Ana', 'Pérez')`, [nueva]) }
  catch (e) { error = e }
  ok(!error, "una cuenta nueva con el mail de una cerrada entra")
  const otraMas = uid()
  await db.query(`insert into auth.users (id, email) values ($1, 'sola2@mail.com')`, [otraMas])
  let duplicado = null
  try { await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, 'sola@mail.com', 'X', 'Y')`, [otraMas]) }
  catch (e) { duplicado = e }
  ok(duplicado && /unique|duplicate/i.test(duplicado.message), "dos cuentas abiertas con el mismo mail, no")
}

console.log("\n3. Cuenta con compras: los pedidos conservan los datos")
{
  const u = await cuenta("compradora@mail.com")
  // 'despachado': la evaluación de la 031 (la de la base de prueba) cuenta
  // 'entregado' como activo; la de la 036, en Supabase, ya no.
  const p = await pedido(u, otra, "despachado")
  const pend = await pedido(u, otra, "pendiente")
  const r = await cerrar(u)
  ok(r.ok && r.resultado === "cerrada", "resultado 'cerrada'")
  const fila = (await q(`select * from public.pedidos where id = $1`, [p]))[0]
  ok(fila.comprador_nombre === "Ana" && fila.comprador_apellido === "Pérez" && fila.comprador_telefono === "2915551234"
     && fila.direccion_copia?.calle === "Alsina" && fila.direccion_id, "nombre, apellido, teléfono, dirección y direccion_id intactos")
  const filaPend = (await q(`select estado, cancelado_motivo from public.pedidos where id = $1`, [pend]))[0]
  ok(filaPend.estado === "cancelado" && filaPend.cancelado_motivo === "cuenta_eliminada", "el pendiente se cancela (no se borra)")
}

console.log("\n4. Tienda pausada SIN pedidos: se cierra (antes se borraba)")
{
  const u = await cuenta("vendedora@mail.com")
  const t = await tienda(u)
  const prod = await producto(t)
  await db.query(`insert into public.vendedor_suscripciones (vendedor_id, estado, payer_email) values ($1, 'cancelled', 'paga@mail.com')`, [t])
  const r = await cerrar(u)
  ok(r.ok && r.tienda?.accion === "cerrada" && r.tienda?.id === t, "tienda.accion 'cerrada'")
  const v = (await q(`select * from public.vendedores where id = $1`, [t]))[0]
  ok(v && v.cerrada_en && !v.pausada_en, "la tienda sigue, cerrada y sin pausa")
  ok(v.nombre_negocio.startsWith("Tienda") && v.telefono_contacto === "2915551234" && v.email_contacto === "ludo@mail.com"
     && v.direccion === "Alsina 235" && Number(v.latitud) === -38.7 && v.logo_url === "logos/x.webp", "conserva nombre, contacto, dirección, punto y logo")
  ok(v.mercadopago_conectado === false, "mercadopago_conectado en false")
  ok(await n(`select count(*) n from public.mercadopago_cuentas where vendedor_id = $1`, [t]) === 0, "los tokens de MP se borran")
  ok(await n(`select count(*) n from public.vendedor_sellos where vendedor_id = $1`, [t]) === 1, "conserva los sellos")
  ok(await n(`select count(*) n from public.productos where id = $1`, [prod]) === 1, "conserva el producto sin vender")
  ok(await n(`select count(*) n from public.producto_media where producto_id = $1`, [prod]) === 1, "y sus fotos")
  ok(await n(`select count(*) n from public.favoritos where producto_id = $1`, [prod]) === 1, "y los favoritos")
  ok((await q(`select payer_email from public.vendedor_suscripciones where vendedor_id = $1`, [t]))[0].payer_email === "paga@mail.com",
     "la suscripción conserva payer_email")
}

console.log("\n5. Lo que frena sigue frenando")
{
  const u = await cuenta("activa@mail.com")
  await tienda(u, { pausada: false })
  const r = await cerrar(u)
  ok(r.ok === false && r.motivos.includes("TIENDA_ACTIVA"), "tienda activa: no se cierra nada")
  ok(!(await usuario(u)).cerrada_en, "la cuenta sigue abierta")

  const u2 = await cuenta("suscripta@mail.com")
  const t2 = await tienda(u2)
  await db.query(`insert into public.vendedor_suscripciones (vendedor_id, estado, payer_email) values ($1, 'authorized', 'x@mail.com')`, [t2])
  let error = null
  try { await cerrar(u2) } catch (e) { error = e }
  ok(error && /suscripci/i.test(error.message), "suscripción viva: BS423 frena todo")
  ok(!(await usuario(u2)).cerrada_en, "y la cuenta sigue abierta (todo o nada)")
}

console.log("\n6. Lo que se fue")
{
  ok(await n(`select count(*) n from pg_trigger where tgrelid = 'public.usuarios'::regclass
    and tgname in ('denuncias_sin_duena_al_cerrar_cuenta', 'codigos_email_borrar_al_cerrar_cuenta')`) === 0, "los disparadores de cuenta cerrada")
  ok(await n(`select count(*) n from pg_proc where proname = 'columnas_a_limpiar_tienda'`) === 0, "columnas_a_limpiar_tienda")
  ok(await n(`select count(*) n from pg_constraint where conname = 'usuarios_email_key'`) === 0, "el mail único global")
  ok(!(await q(`select has_table_privilege('anon', 'privado.cuentas_cerradas', 'select') as p`))[0].p, "anon no lee la copia de auth")
  ok(!(await q(`select has_table_privilege('authenticated', 'privado.cuentas_cerradas', 'select') as p`))[0].p, "authenticated tampoco")
}

function jsonbLargo(v) { return Array.isArray(v) ? v.length : 0 }

console.log(fallas ? `\n✗ ${fallas} falla(s).` : "\n✓ Todo bien.")
process.exit(fallas ? 1 : 0)
