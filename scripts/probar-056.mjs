// Prueba de las migraciones 056 y 057 (confirmar el mail de contacto de la tienda con
// un código) contra una base local (PGlite: Postgres real en WebAssembly, sin
// instalar nada), más las reglas del código: a qué mail van los avisos
// (mailTienda.js), los mensajes (emailContacto.js) y el mail del código
// (mailsCodigo.js). No toca Supabase ni ninguna base real, ni manda mails.
//
//   npm run probar:056
//
// El esquema de auth y de public es una imitación mínima. El disparador de
// cuentas cerradas se toma de la 016 real. SÍ prueba RLS y los permisos por
// columna de vendedores: entra como authenticated (con auth.uid() de
// mentira) y como service_role.

import { register } from "node:module"
import { readFileSync } from "node:fs"

const raiz = new URL("../", import.meta.url)
// Node no conoce el alias "@/" de jsconfig.json: se resuelve a src/.
const alias = `
const src = ${JSON.stringify(new URL("src/", raiz).href)}
export function resolve(especificador, contexto, siguiente) {
  if (especificador.startsWith("@/")) {
    const ruta = src + especificador.slice(2)
    return siguiente(/\\.[a-z]+$/.test(ruta) ? ruta : ruta + ".js", contexto)
  }
  return siguiente(especificador, contexto)
}
`
register("data:text/javascript," + encodeURIComponent(alias))

const { PGlite } = await import("@electric-sql/pglite")
const { mailDeLaTienda, mailsDeSeguridad } = await import("../src/lib/mailTienda.js")
const { normalizarEmail, emailValido, mensajeDeCodigo } = await import("../src/lib/emailContacto.js")
const { armarMailCodigo } = await import("../src/lib/mailsCodigo.js")
const R = (f) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), "utf8")
const MIG = R("056_confirmar_email_contacto.sql") + "\n" + R("057_tope_global_codigos_20.sql"), M016 = R("016_eliminar_cuenta.sql")
const i = M016.indexOf("create or replace function privado.rechazar_cuenta_cerrada()")
const RECH = M016.slice(i, M016.indexOf("$$;", M016.indexOf("as $$", i)) + 3)
let fallas = 0
const ok = (c, m) => { if (!c) { fallas++; console.log("  ✗", m) } else console.log("  ✓", m) }
const db = new PGlite()
const q = async (s, p) => (await db.query(s, p)).rows
async function como(rol, sql, uid = null, p = []) {
  try { await db.exec(`select set_config('test.uid','${uid || ""}',false); set role ${rol}`); return { filas: (await db.query(sql, p)).rows } }
  catch (e) { return { error: e.message, codigo: e.code } }
  finally { await db.exec("reset role; select set_config('test.uid','',false)") }
}
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create schema privado;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
 grant usage on schema auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;
 create table auth.users (id uuid primary key);
 create table public.usuarios (id uuid primary key references auth.users on delete cascade, email text, cerrada_en timestamptz);
 ${RECH}
 create table public.vendedores (id serial primary key, usuario_id uuid references public.usuarios(id), nombre_negocio text, email_contacto text);
 alter table public.vendedores enable row level security;
 create policy l on public.vendedores for select using (true);
 create policy i on public.vendedores for insert to authenticated with check (usuario_id = auth.uid());
 create policy u on public.vendedores for update to authenticated using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());
 grant select, insert (usuario_id, nombre_negocio, email_contacto), update (nombre_negocio, email_contacto) on public.vendedores to authenticated;
 grant all on public.vendedores to service_role; grant usage on all sequences in schema public to authenticated, service_role;`)
const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b"
for (const u of [A, B]) { await q("insert into auth.users values ($1)", [u]); await q("insert into public.usuarios (id, email) values ($1,'x@y.z')", [u]) }
await db.exec(MIG); await db.exec(MIG); ok(true, "corre dos veces")

const pedir = async (u, e, c) => { const x = await como("service_role", "select public.rpc_crear_codigo_email($1,$2,$3) r", null, [u, e, c]); return x.error ? { error: x.error } : x.filas[0].r }
const confirmar = async (u, e, c) => { const x = await como("service_role", "select public.rpc_confirmar_codigo_email($1,$2,$3) r", null, [u, e, c]); return x.error ? { error: x.error } : x.filas[0].r }
const atras = (seg) => q(`update public.codigos_email_contacto set creado_en = creado_en - interval '${seg} seconds'`)

let r = await pedir(A, " Tienda@Shop.com ", "1234"); ok(r.ok, "pide un código")
ok((await pedir(A, "tienda@shop.com", "5678")).motivo === "espera", "otro antes del minuto: espera")
ok((await confirmar(A, "tienda@shop.com", "0000")).quedan === 4, "código incorrecto: quedan 4")
ok((await confirmar(A, "TIENDA@shop.com", "1234")).ok, "código correcto (mayúsculas no importan)")
ok((await confirmar(A, "tienda@shop.com", "1234")).motivo === "sin_codigo", "sirve una sola vez")
await atras(70); r = await pedir(A, "otra@shop.com", "1111"); ok(r.ok, "pasado el minuto, otro")
for (let n = 0; n < 4; n++) await confirmar(A, "otra@shop.com", "9999")
ok((await confirmar(A, "otra@shop.com", "9999")).motivo === "agotado", "5 errores: agotado")
ok((await confirmar(A, "otra@shop.com", "1111")).motivo === "sin_codigo", "agotado ya no sirve ni con el correcto")
await atras(70); await pedir(A, "x3@shop.com", "2222")
await atras(70); ok((await pedir(A, "x4@shop.com", "2222")).motivo === "tope_hora", "tope por hora (3)")
await atras(4000)
r = await pedir(A, "tercera@shop.com", "3333"); ok(r.ok, "después de la hora, otro")
await q("update public.codigos_email_contacto set vence_en = now() - interval '1 second' where email='tercera@shop.com'")
ok((await confirmar(A, "tercera@shop.com", "3333")).motivo === "vencido", "vencido a los 15 min")
await atras(70); await pedir(A, "cuarta@shop.com", "4444"); await atras(4000)
ok((await pedir(A, "quinta@shop.com", "5555")).motivo === "tope_dia", "tope por día (5)")
ok((await pedir(B, "no-es-mail", "1234")).motivo === "mail_invalido", "mail inválido")
for (let n = 0; n < 3; n++) await q("insert into public.codigos_email_contacto (usuario_id,email,codigo_hash,sal,creado_en) values ($1,'victima@x.com','h','s', now()-interval '2 hours')", [A])
ok((await pedir(B, "victima@x.com", "1234")).motivo === "tope_destino", "tope por destino (3 por día, sumando cuentas)")
const relleno = 19 - Number((await q("select count(*) n from public.codigos_email_contacto where creado_en > now() - interval '1 day'"))[0].n)
for (let n = 0; n < relleno; n++) await q("insert into public.codigos_email_contacto (usuario_id,email,codigo_hash,sal,creado_en) values ($1,'relleno' || $2 || '@x.com','h','s', now()-interval '2 hours')", [A, n])
ok((await pedir(B, "global1@x.com", "1234")).ok, "el código 20 del día sale")
await atras(70); ok((await pedir(B, "global2@x.com", "1234")).motivo === "tope_global", "tope total (20 por día, la 057)")
await q("delete from public.codigos_email_contacto where email like 'relleno%' or email = 'global1@x.com'")

const crear = (u, e) => como("authenticated", "insert into public.vendedores (usuario_id, nombre_negocio, email_contacto) values ($1,'T',$2) returning id, email_contacto, email_contacto_confirmado_en", u, [u, e])
let t = await crear(A, "Tienda@Shop.com ")
ok(!t.error && t.filas[0].email_contacto === "tienda@shop.com" && t.filas[0].email_contacto_confirmado_en, "alta con mail confirmado: confirmado y en minúsculas")
const idA = t.filas?.[0]?.id
t = await crear(B, "nadie@x.com"); ok(t.codigo === "BS422", "alta con mail sin confirmar: BS422")
t = await crear(B, null); ok(!t.error, "alta sin mail aparte: pasa")
const editar = (u, id, e) => como("authenticated", "update public.vendedores set email_contacto = $2, nombre_negocio = 'T2' where id = $1 returning email_contacto, email_contacto_confirmado_en", u, [id, e])
t = await editar(A, idA, "nadie@x.com"); ok(t.codigo === "BS422", "Mis datos con mail nuevo sin confirmar: BS422")
ok((await q("select email_contacto from public.vendedores where id=$1", [idA]))[0].email_contacto === "tienda@shop.com", "y el mail anterior sigue")
t = await editar(A, idA, "TIENDA@shop.com"); ok(!t.error && t.filas[0].email_contacto_confirmado_en, "guardar el mismo mail: sigue confirmado")
t = await editar(A, idA, null); ok(!t.error && t.filas[0].email_contacto_confirmado_en === null, "sacar el mail: siempre se puede")
ok((await como("authenticated", "update public.vendedores set email_contacto_confirmado_en = now() where id = $1", A, [idA])).error, "el navegador no escribe la fecha de confirmación")
await q("update public.vendedores set email_contacto = 'admin@x.com' where id = $1", [idA])
ok((await q("select email_contacto_confirmado_en c from public.vendedores where id=$1", [idA]))[0].c === null, "sin sesión se guarda, sin confirmar")
await q("update public.codigos_email_contacto set confirmado_en = now() - interval '25 hours' where confirmado_en is not null")
ok((await crear(A, "tienda@shop.com")).codigo === "BS422", "una confirmación de hace más de 24 h ya no alcanza")

ok((await como("authenticated", "select * from public.codigos_email_contacto", A)).error, "el navegador no lee los códigos")
ok((await como("authenticated", "select public.rpc_crear_codigo_email($1,'a@b.co','1234')", A, [A])).error, "ni pide códigos directo")
ok((await q("select codigo_hash from public.codigos_email_contacto where codigo_hash <> 'h'")).every((f) => f.codigo_hash.length === 64), "el código se guarda como hash, no en claro")
await q("update public.usuarios set cerrada_en = now() where id = $1", [B])
ok((await q("select 1 from public.codigos_email_contacto where usuario_id=$1", [B])).length === 0, "cuenta anonimizada: se borran sus códigos")
ok((await pedir(B, "z@z.com", "1234")).error?.includes("cuenta_cerrada"), "una cuenta eliminada no pide códigos")
await q("delete from public.vendedores where usuario_id=$1", [A]); await q("delete from auth.users where id=$1", [A])
ok((await q("select 1 from public.codigos_email_contacto where usuario_id=$1", [A])).length === 0, "cuenta borrada: cascada")

// Un mail que ya estaba guardado sin confirmar (las tiendas de antes de la
// 056): guardarlo igual no pide nada, y si se confirma con el código, queda
// confirmado.
const C = "00000000-0000-0000-0000-00000000000c"
await q("insert into auth.users values ($1)", [C]); await q("insert into public.usuarios (id, email) values ($1,'c@y.z')", [C])
const idC = (await q("insert into public.vendedores (usuario_id, nombre_negocio, email_contacto) values ($1,'T','Viejo@X.com') returning id", [C]))[0].id
ok((await q("select email_contacto_confirmado_en c from public.vendedores where id=$1", [idC]))[0].c === null, "un mail de antes queda sin confirmar")
t = await editar(C, idC, "viejo@x.com")
ok(!t.error && t.filas[0].email_contacto_confirmado_en === null, "guardar Mis datos sin tocarlo: pasa, sigue sin confirmar")
await pedir(C, "viejo@x.com", "4321"); await confirmar(C, "viejo@x.com", "4321")
t = await editar(C, idC, "viejo@x.com")
ok(!t.error && t.filas[0].email_contacto_confirmado_en, "confirmado con el código y guardado: queda confirmado")

console.log("\nLas reglas del código")
const cuenta = { email: "personal@gmail.com", cerrada_en: null }
ok(mailDeLaTienda({ emailContacto: "tienda@shop.com", confirmado: "2026-11-15", cuenta }) === "tienda@shop.com", "aviso: al mail de contacto confirmado")
ok(mailDeLaTienda({ emailContacto: "tienda@shop.com", confirmado: null, cuenta }) === "personal@gmail.com", "aviso: sin confirmar, al de la cuenta")
ok(mailDeLaTienda({ emailContacto: null, confirmado: null, cuenta }) === "personal@gmail.com", "aviso: sin mail aparte, al de la cuenta")
ok(mailDeLaTienda({ emailContacto: "tienda@shop.com", confirmado: "x", cuenta: { ...cuenta, cerrada_en: "x" } }) === null, "aviso: cuenta eliminada, a nadie")
ok(JSON.stringify(mailsDeSeguridad({ emailContacto: "tienda@shop.com", confirmado: "x", emailCuenta: "personal@gmail.com" })) === JSON.stringify(["personal@gmail.com", "tienda@shop.com"]), "Mercado Pago: a los dos si está confirmado")
ok(JSON.stringify(mailsDeSeguridad({ emailContacto: "tienda@shop.com", confirmado: null, emailCuenta: "personal@gmail.com" })) === JSON.stringify(["personal@gmail.com"]), "Mercado Pago: sin confirmar, solo al de la cuenta")
ok(normalizarEmail("  Tienda@Shop.COM ") === "tienda@shop.com" && emailValido("a@b.co") && !emailValido("roto"), "el mail se limpia y se valida como en la base")
ok(mensajeDeCodigo("incorrecto", { quedan: 3 }) === "Código incorrecto. Te quedan 3 intentos.", "mensaje: te quedan 3 intentos")
ok(mensajeDeCodigo("incorrecto", { quedan: 1 }) === "Código incorrecto. Te queda 1 intento.", "mensaje: te queda 1 intento")
ok(mensajeDeCodigo("espera", { espera_segundos: 42 }).includes("42 segundos"), "mensaje: la espera con los segundos")
const m = armarMailCodigo({ codigo: "0738" })
ok(m.asunto === "Tu código de Bahía Shops: 0738", "el asunto lleva el código")
ok(m.html.includes("titulo-confirmar-email.png") && m.html.includes("Confirmá este mail"), "el título es la imagen nueva, con el texto de respaldo")
ok(m.html.includes(">0738<") && m.html.includes("Vence en 15 minutos.") && m.html.includes("no te va a llegar nada más"), "el código grande, el vencimiento y el aviso")
ok(m.texto.includes("0738") && !/tienda@|Ludom/.test(m.html), "la versión en texto lleva el código; el mail no muestra datos de ninguna tienda")
ok(armarMailCodigo({ codigo: "<b>12</b>34" }).asunto === "Tu código de Bahía Shops: 1234", "un código con basura queda en 4 números")

await db.close(); console.log(fallas ? `✗ ${fallas} fallas` : "✓ Todo bien")
