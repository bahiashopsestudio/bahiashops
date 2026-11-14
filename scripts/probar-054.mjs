// Prueba de las migraciones 054 y 055 contra una base local (PGlite: Postgres
// real en WebAssembly, sin instalar nada). No toca Supabase ni ninguna base
// real.
//
//   npm run probar:054
//
// El esquema de auth y de public es una imitación mínima: auth.users,
// usuarios (con la cascada desde auth.users, como en producción) y una
// vendedores con la policy de alta del navegador. El disparador de cuentas
// cerradas se toma de la 016 real. SÍ prueba RLS: entra como anon, como
// authenticated (con auth.uid() de mentira) y como service_role.

import { PGlite } from "@electric-sql/pglite"
import { readFileSync } from "node:fs"
import { VERSIONES, VERSION_VIGENTE, PRIMERA_VERSION, fechaDeVersion, esVersionConocida } from "../src/legal/versiones.js"

const leer = (f) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), "utf8")
const MIG = leer("054_aceptacion_condiciones.sql")
const MIG_055 = leer("055_condiciones_obligatorias.sql")
const MIG_016 = leer("016_eliminar_cuenta.sql")

let fallas = 0
const ok = (cond, msg) => { if (!cond) { fallas++; console.log("  ✗ FALLA:", msg) } else console.log("  ✓", msg) }

// La función de la 016, tal cual está en el archivo.
const inicio = MIG_016.indexOf("create or replace function privado.rechazar_cuenta_cerrada()")
const fin = MIG_016.indexOf("$$;", MIG_016.indexOf("as $$", inicio)) + 3
const RECHAZAR = MIG_016.slice(inicio, fin)

const db = new PGlite()
const q = async (sql, p) => (await db.query(sql, p)).rows

// Corre como un rol (y una persona, para auth.uid()). Devuelve { filas, error, codigo }.
async function como(rol, sql, uid = null, p = []) {
  try {
    await db.exec(`select set_config('test.uid', '${uid || ""}', false); set role ${rol}`)
    const r = await db.query(sql, p)
    return { filas: r.rows, error: null, codigo: null }
  } catch (e) {
    return { filas: [], error: e.message, codigo: e.code }
  } finally {
    await db.exec("reset role; select set_config('test.uid', '', false)")
  }
}

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema privado;
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;

  create table auth.users (id uuid primary key);
  create table public.usuarios (id uuid primary key references auth.users on delete cascade,
    email text, cerrada_en timestamptz);
  ${RECHAZAR}

  -- Como en producción: el navegador crea su tienda directo y RLS pide que
  -- sea a su nombre.
  create table public.vendedores (id serial primary key,
    usuario_id uuid references public.usuarios(id) on delete cascade, nombre_negocio text);
  alter table public.vendedores enable row level security;
  create policy "Lectura" on public.vendedores for select using (true);
  create policy "Vendedor crea su tienda" on public.vendedores for insert to authenticated
    with check (usuario_id = auth.uid());
  grant select, insert on public.vendedores to authenticated;
  grant all on public.vendedores to service_role;
  grant usage on all sequences in schema public to authenticated, service_role;
`)

const id = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`
const [A, B, C, D, E] = [1, 2, 3, 4, 5].map(id)
for (const u of [A, B, C, D, E]) {
  await db.query("insert into auth.users (id) values ($1)", [u])
  await db.query("insert into public.usuarios (id, email) values ($1, 'x@y.z')", [u])
}

const registrar = (usuario, version, origen = "bienvenida") =>
  como("service_role", "select public.rpc_registrar_aceptacion($1, $2, $3) as r", null, [usuario, version, origen])
const aceptaciones = (usuario) => q("select * from public.aceptaciones_condiciones where usuario_id = $1 order by id", [usuario])
const crearTienda = (usuario, uid = usuario) =>
  como("authenticated", "insert into public.vendedores (usuario_id, nombre_negocio) values ($1, 'T') returning id", uid, [usuario])

console.log("1. La 054 corre, y corre dos veces")
await db.exec(MIG)
await db.exec(MIG)
ok(true, "corrió dos veces sin error")
const rls = await q(`select relname, relrowsecurity from pg_class
  where oid in ('public.condiciones_versiones'::regclass, 'public.aceptaciones_condiciones'::regclass)`)
ok(rls.length === 2 && rls.every((r) => r.relrowsecurity), "RLS activado en las dos tablas")

console.log("\n2. Permisos")
const puede = async (rol, tabla, permiso) =>
  (await q(`select has_table_privilege('${rol}', 'public.${tabla}', '${permiso}') as p`))[0].p
for (const permiso of ["select", "insert", "update", "delete"]) {
  ok(!(await puede("anon", "aceptaciones_condiciones", permiso)), `anon no tiene ${permiso} en aceptaciones`)
  ok(!(await puede("anon", "condiciones_versiones", permiso)), `anon no tiene ${permiso} en versiones`)
  ok(!(await puede("authenticated", "condiciones_versiones", permiso)), `authenticated no tiene ${permiso} en versiones`)
}
ok(await puede("authenticated", "aceptaciones_condiciones", "select"), "authenticated lee aceptaciones (RLS decide cuáles)")
for (const permiso of ["insert", "update", "delete"]) {
  ok(!(await puede("authenticated", "aceptaciones_condiciones", permiso)), `authenticated no tiene ${permiso} en aceptaciones`)
  ok(!(await puede("service_role", "aceptaciones_condiciones", permiso)), `service_role tampoco escribe directo (${permiso})`)
}
const ejecuta = async (rol, fn) => (await q(`select has_function_privilege('${rol}', '${fn}', 'execute') as p`))[0].p
ok(await ejecuta("service_role", "public.rpc_registrar_aceptacion(uuid, text, text)"), "service_role registra por la puerta")
ok(!(await ejecuta("authenticated", "public.rpc_registrar_aceptacion(uuid, text, text)")), "authenticated no registra")
ok(!(await ejecuta("anon", "public.rpc_registrar_aceptacion(uuid, text, text)")), "anon no registra")
ok(!(await ejecuta("authenticated", "privado.acepto_condiciones_vigentes(uuid)")), "authenticated no ejecuta las funciones privadas")
const directo = await como("service_role", "insert into public.aceptaciones_condiciones (usuario_id, version, origen, aceptado_en) values ($1, '2026-11-14', 'checkout', '2020-01-01')", null, [A])
ok(directo.error, "ni service_role puede insertar una aceptación con la hora que quiera")

console.log("\n3. Registrar una aceptación")
const r1 = await registrar(A, "2026-11-14")
ok(!r1.error && r1.filas[0].r.ok && r1.filas[0].r.nueva === true, "la primera aceptación es nueva")
ok((await q("select 1 from public.condiciones_versiones where version = '2026-11-14'")).length === 1, "la versión se registra sola")
const r2 = await registrar(A, "2026-11-14", "checkout")
ok(!r2.error && r2.filas[0].r.nueva === false, "aceptar de nuevo la misma versión no es nueva")
const filasA = await aceptaciones(A)
ok(filasA.length === 1 && filasA[0].origen === "bienvenida", "queda una sola fila, la primera (origen bienvenida)")
ok(Math.abs(filasA[0].aceptado_en.getTime() - Date.now()) < 60_000, "la hora la puso la base")
ok((await registrar(B, "14/11/2026")).error, "una versión mal escrita: rechazada")
ok((await registrar(B, "2026-11-14", "otro")).error, "un origen desconocido: rechazado")
ok(!(await registrar(B, "2026-11-14", "alta_tienda")).error, "alta_tienda es un origen válido")

console.log("\n4. RLS: cada cuenta lee solo las suyas")
const leeA = await como("authenticated", "select usuario_id from public.aceptaciones_condiciones", A)
ok(!leeA.error && leeA.filas.length === 1 && leeA.filas[0].usuario_id === A, "A ve solo la suya")
const leeC = await como("authenticated", "select usuario_id from public.aceptaciones_condiciones", C)
ok(!leeC.error && leeC.filas.length === 0, "C (sin aceptaciones) no ve ninguna")
ok((await como("anon", "select * from public.aceptaciones_condiciones")).error, "anon no puede leer")
ok((await como("authenticated", "insert into public.aceptaciones_condiciones (usuario_id, version, origen) values ($1, '2026-11-14', 'checkout')", C, [C])).error,
  "el navegador no puede insertar")
ok((await como("authenticated", "update public.aceptaciones_condiciones set aceptado_en = '2020-01-01'", A)).error, "el navegador no puede editar")
ok((await como("authenticated", "delete from public.aceptaciones_condiciones", A)).error, "el navegador no puede borrar")

console.log("\n5. Disparador de vendedores, modo tolerante (054)")
ok(!(await crearTienda(C)).error, "C crea su tienda sin haber aceptado: pasa (con WARNING)")
ok(!(await crearTienda(A)).error, "A, que aceptó, crea su tienda")
ok(!(await como("service_role", "insert into public.vendedores (usuario_id, nombre_negocio) values ($1, 'S')", null, [D])).error,
  "el servidor (sin auth.uid()) crea una tienda a nombre de quien no aceptó")
await q("delete from public.vendedores")

console.log("\n6. Disparador de vendedores, modo obligatorio (055)")
await db.exec(MIG_055)
await db.exec(MIG_055)
ok(true, "la 055 corre dos veces sin error")
const sinAceptar = await crearTienda(C)
ok(sinAceptar.codigo === "BS412", `C sin aceptar: rechazada con BS412 (llegó ${sinAceptar.codigo})`)
ok(!(await crearTienda(A)).error, "A, que aceptó la vigente, crea su tienda")
ok(!(await como("service_role", "insert into public.vendedores (usuario_id, nombre_negocio) values ($1, 'S')", null, [D])).error,
  "el servidor sigue pasando siempre")
ok((await q("insert into public.vendedores (usuario_id, nombre_negocio) values ($1, 'S') returning id", [E])).length === 1,
  "el SQL Editor y los scripts (sin auth.uid()) también")
await q("delete from public.vendedores")

console.log("\n7. Una versión nueva")
ok(!(await registrar(D, "2027-03-01", "checkout")).error, "D acepta una versión nueva: la base se entera sola")
const viejaDeA = await crearTienda(A)
ok(viejaDeA.codigo === "BS412", "A, con solo la versión anterior, ya no puede crear su tienda")
ok((await registrar(C, "2026-11-14")).error?.includes("version_vieja"), "no se puede aceptar una versión más vieja que la vigente")
ok(!(await registrar(A, "2027-03-01", "panel")).error, "A acepta la nueva (desde el panel)")
ok((await aceptaciones(A)).length === 2, "A conserva las dos aceptaciones")
ok(!(await crearTienda(A)).error, "y ahora sí crea su tienda")

console.log("\n8. Borrado")
// Tienda borrada o cerrada: la cuenta queda, y sus aceptaciones también.
await q("delete from public.vendedores where usuario_id = $1", [A])
ok((await aceptaciones(A)).length === 2, "borrar la tienda no toca las aceptaciones de la cuenta")
// Camino 2 de cerrar_cuenta: la cuenta se anonimiza (queda la fila).
await q("update public.usuarios set cerrada_en = now(), email = 'eliminada@x.invalid' where id = $1", [A])
ok((await aceptaciones(A)).length === 2, "cuenta anonimizada: las aceptaciones se conservan")
ok((await registrar(A, "2027-03-01", "checkout")).error?.includes("cuenta_cerrada"), "una cuenta eliminada no acepta nada nuevo")
// Camino 1 de cerrar_cuenta: borra auth.users y la cascada borra usuarios.
ok((await aceptaciones(D)).length === 1, "D tiene su aceptación")
await q("delete from auth.users where id = $1", [D])
ok((await q("select 1 from public.usuarios where id = $1", [D])).length === 0, "borrado completo: la cuenta no está")
ok((await aceptaciones(D)).length === 0, "y sus aceptaciones tampoco")

console.log("\n9. Las versiones en el código (src/legal/versiones.js)")
const formato = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
ok(VERSIONES.every((v) => formato.test(v)), "todas tienen la forma que acepta la base")
ok(VERSIONES.every((v, i) => i === 0 || VERSIONES[i - 1] < v), "van de la más vieja a la más nueva, sin repetir")
ok(VERSION_VIGENTE === VERSIONES[VERSIONES.length - 1] && VERSIONES[0] === PRIMERA_VERSION, "la vigente es la última; la primera es PRIMERA_VERSION")
ok(fechaDeVersion("2026-11-14") === "14 de noviembre de 2026", "fecha: 14 de noviembre de 2026")
ok(fechaDeVersion("2027-01-01") === "1 de enero de 2027", "fecha: 1 de enero de 2027 (sin correrse un día)")
ok(esVersionConocida(VERSION_VIGENTE) && !esVersionConocida("2020-01-01"), "conoce sus versiones y no otras")

await db.close()
console.log(fallas ? `\n✗ ${fallas} fallas` : "\n✓ Todo bien")
process.exitCode = fallas ? 1 : 0
