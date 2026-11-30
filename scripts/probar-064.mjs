// Prueba de la migración 064 (DNI y CUIT privados) contra una base local
// (PGlite), y de src/lib/identidad.js. No toca Supabase.
//
//   npm run probar:064
//
// Base: base-tiendas-prueba.mjs + 058 a 063 + 064 (dos veces). La base de
// prueba tiene vendedores.cuit vacía, como Supabase, para ver que se borra.

import { readFileSync } from "node:fs"
import { baseDeTiendas } from "./base-tiendas-prueba.mjs"
import { cuitValido, dniValido, cuitNoCoincideConDni, dniEnmascarado, cuitEnmascarado } from "../src/lib/identidad.js"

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
  grant select (id, direccion, latitud, longitud, direccion_visible) on public.vendedores to anon, authenticated;
`)
for (const m of ["058_conservar_datos.sql", "059_sin_borrados_en_cascada.sql", "060_pedido_se_cuenta_solo.sql",
                 "061_direccion_privada.sql", "062_cerrar_lectura_direccion.sql", "063_pedidos_privado.sql"]) await db.exec(leer(m))
await db.exec(leer("064_dni_y_cuit.sql"))
await db.exec(leer("064_dni_y_cuit.sql"))
console.log("058 a 063, y 064 dos veces, sin errores.\n")

let seq = 0
const uid = () => `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`
async function cuenta(email) {
  const id = uid()
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email])
  await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, $2, 'Ana', 'Pérez')`, [id, email])
  return id
}
const dniSql = async (u, d, v = false) => (await q(`select public.rpc_guardar_dni($1, $2, $3) as r`, [u, d, v]))[0].r
const cuitSql = async (t, c, u, v = false) => (await q(`select public.rpc_guardar_cuit($1, $2, $3, $4) as r`, [t, c, u, v]))[0].r

console.log("1. Formatos: la base y el navegador dicen lo mismo")
{
  const cuits = ["20123456786", "20-12345678-6", "20123456780", "27123456780", "30716000000", "99123456786", "2012345678", ""]
  for (const c of cuits) {
    const enBase = (await q(`select privado.cuit_valido($1) as v`, [c.replace(/\D/g, "")]))[0].v
    ok(enBase === cuitValido(c), `CUIT ${c || "(vacío)"}: ${enBase ? "válido" : "no válido"} en los dos`)
  }
  const dnis = ["12345678", "1234567", "0123456", "123456", "123456789"]
  for (const d of dnis) {
    const enBase = (await q(`select privado.dni_valido($1) as v`, [d]))[0].v
    ok(enBase === dniValido(d), `DNI ${d}: ${enBase ? "válido" : "no válido"} en los dos`)
  }
  ok(cuitNoCoincideConDni("20123456786", "87654321") && !cuitNoCoincideConDni("20123456786", "12345678")
     && !cuitNoCoincideConDni("30716000000", "12345678"), "aviso de CUIT que no coincide con el DNI (solo personas)")
  ok(dniEnmascarado("12345678") === "••.•••.678" && cuitEnmascarado("20123456786") === "20-•••••678-6", "enmascarados")
}

console.log("\n2. DNI")
{
  const a = await cuenta("a@mail.com")
  const b = await cuenta("b@mail.com")
  ok((await dniSql(a, "12.345.678")).ok, "se guarda (con puntos también)")
  ok((await q(`select dni from public.usuarios_privado where usuario_id = $1`, [a]))[0].dni === "12345678", "sin puntos")
  ok((await dniSql(a, "12345678")).ok, "el mismo otra vez: ok")
  ok((await dniSql(a, "23456789")).motivo === "ya_cargado", "otro distinto: ya_cargado (lo cambia el admin)")
  ok((await dniSql(b, "12345678")).motivo === "en_uso", "el mismo en otra cuenta abierta: en_uso")
  ok((await dniSql(b, "12345678", true)).motivo === "en_uso", "solo verificar también lo dice")
  ok((await dniSql(b, "123")).motivo === "invalido", "mal formato: invalido")
  ok(await n(`select count(*) n from public.usuarios_privado where usuario_id = $1`, [b]) === 0, "verificar no guarda nada")
  await q(`select public.rpc_cerrar_cuenta($1)`, [a])
  ok((await q(`select dni from public.usuarios_privado where usuario_id = $1`, [a]))[0].dni === "12345678", "la cuenta cerrada conserva su DNI")
  ok((await dniSql(b, "12345678")).ok, "y otra cuenta (quien vuelve) puede usar ese DNI")
  ok((await dniSql(a, "34567890")).motivo === "cuenta_cerrada", "una cuenta cerrada no carga nada")
  let error = null
  try { await db.query(`insert into public.usuarios_privado (usuario_id, dni) values ($1, '12')`, [await cuenta("c@mail.com")]) } catch (e) { error = e }
  ok(error && /check|violates/i.test(error.message), "la base rechaza un DNI mal formado aunque se escriba a mano")
}

console.log("\n3. CUIT")
{
  const duena = await cuenta("duena@mail.com")
  const otra = await cuenta("otra@mail.com")
  const t1 = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, 'Uno', 'uno') returning id`, [duena]))[0].id
  ok((await cuitSql(null, "20123456786", duena, true)).ok, "en el alta (sin tienda): se verifica")
  ok(await n(`select count(*) n from public.vendedores_privado where cuit is not null`) === 0, "sin guardar nada")
  ok((await cuitSql(t1, "20-12345678-6", duena)).ok, "con la tienda: se guarda")
  ok((await cuitSql(t1, "20123456786", duena)).ok, "el mismo otra vez: ok")
  ok((await cuitSql(t1, "27123456780", duena)).motivo === "ya_cargado" || (await cuitSql(t1, "30716000000", duena)).motivo === "ya_cargado",
     "otro distinto: ya_cargado")
  ok((await cuitSql(null, "20123456786", otra, true)).motivo === "en_uso", "el mismo para otra tienda: en_uso")
  ok((await cuitSql(t1, "20123456786", otra)).motivo === "no_existe", "una tienda ajena: no_existe")
  ok((await cuitSql(null, "20123456780", otra, true)).motivo === "invalido", "dígito verificador malo: invalido")
  // Una tienda sin CUIT (como las de antes) no rompe nada.
  const t2 = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, 'Dos', 'dos') returning id`, [otra]))[0].id
  await db.query(`insert into public.vendedores_privado (vendedor_id, direccion) values ($1, 'Alsina 1')`, [t2])
  ok(await n(`select count(*) n from public.vendedores_privado where vendedor_id = $1 and cuit is null`, [t2]) === 1, "una tienda sin CUIT sigue funcionando (no es obligatorio)")
  await db.query(`update public.vendedores set cerrada_en = now() where id = $1`, [t1])
  ok((await cuitSql(t2, "20123456786", otra)).ok, "cerrada la tienda, otra puede usar ese CUIT")
}

console.log("\n4. Permisos y lo demás")
{
  for (const [rol, tabla, permiso] of [["anon", "public.usuarios_privado", "select"], ["authenticated", "public.usuarios_privado", "select"],
                                       ["authenticated", "public.usuarios_privado", "insert"], ["authenticated", "public.vendedores_privado", "select"],
                                       ["authenticated", "public.pedidos_privado", "select"]]) {
    ok(!(await q(`select has_table_privilege($1, $2, $3) as p`, [rol, tabla, permiso]))[0].p, `${rol} no puede ${permiso} en ${tabla}`)
  }
  ok(!(await q(`select has_function_privilege('authenticated', 'public.rpc_guardar_dni(uuid, text, boolean)', 'execute') as p`))[0].p, "authenticated no ejecuta rpc_guardar_dni")
  ok(!(await q(`select has_function_privilege('anon', 'public.rpc_guardar_cuit(integer, text, uuid, boolean)', 'execute') as p`))[0].p, "anon no ejecuta rpc_guardar_cuit")
  ok((await q(`select has_function_privilege('service_role', 'privado.cuit_valido(text)', 'execute') as p`))[0].p, "service_role sí ejecuta cuit_valido (lo usan los check)")
  ok((await q(`select relrowsecurity as r from pg_class where oid = 'public.usuarios_privado'::regclass`))[0].r, "RLS activo en usuarios_privado")
  // Lo que hace la ruta de ubicación: service_role escribe vendedores_privado
  // (los check llaman a privado.cuit_valido).
  const t3 = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, 'Tres', 'tres') returning id`, [await cuenta("tres@mail.com")]))[0].id
  let errorRol = null
  try {
    await db.exec(`set role service_role`)
    await db.query(`insert into public.vendedores_privado (vendedor_id, direccion) values ($1, 'Mitre 5')
      on conflict (vendedor_id) do update set direccion = excluded.direccion`, [t3])
    await db.query(`update public.vendedores_privado set cuit = '20123456786' where vendedor_id = $1`, [t3]).catch((e) => { if (!/en_uso|unique/i.test(e.message)) throw e })
  } catch (e) { errorRol = e } finally { await db.exec(`reset role`) }
  ok(!errorRol, `service_role escribe vendedores_privado con los check activos${errorRol ? ` (${errorRol.message})` : ""}`)
  ok(await n(`select count(*) n from information_schema.columns where table_schema = 'public' and table_name = 'vendedores' and column_name = 'cuit'`) === 1,
     "la 064 no toca la columna vieja vendedores.cuit (el admin publicado la lee)")
  await db.exec(leer("065_borrar_cuit_viejo.sql"))
  await db.exec(leer("065_borrar_cuit_viejo.sql"))
  ok(await n(`select count(*) n from information_schema.columns where table_schema = 'public' and table_name = 'vendedores' and column_name = 'cuit'`) === 0,
     "la 065 la borra (y se puede correr dos veces)")
  ok(await n(`select count(*) n from information_schema.columns where table_schema = 'public' and table_name = 'pedidos_privado'
    and column_name in ('comprador_dni', 'vendedor_cuit')`) === 2, "pedidos_privado tiene comprador_dni y vendedor_cuit")
}

console.log("\n5. Únicos en la base, aunque se escriba a mano")
{
  const x = await cuenta("x@mail.com")
  const y = await cuenta("y@mail.com")
  await db.query(`insert into public.usuarios_privado (usuario_id, dni) values ($1, '30000001')`, [x])
  let error = null
  try { await db.query(`insert into public.usuarios_privado (usuario_id, dni) values ($1, '30000001')`, [y]) } catch (e) { error = e }
  ok(error && /dni_en_uso/.test(error.message), "un DNI de una cuenta abierta no se repite, ni a mano")
  const tx = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, 'X', 'x') returning id`, [x]))[0].id
  const ty = (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug) values ($1, 'Y', 'y') returning id`, [y]))[0].id
  await db.query(`insert into public.vendedores_privado (vendedor_id, cuit) values ($1, '27123456780')`, [tx])
  error = null
  try { await db.query(`insert into public.vendedores_privado (vendedor_id, cuit) values ($1, '27123456780')`, [ty]) } catch (e) { error = e }
  ok(error && /cuit_en_uso/.test(error.message), "un CUIT de una tienda abierta no se repite, ni a mano")
  await db.query(`insert into public.vendedores_privado (vendedor_id, direccion) values ($1, 'Mitre 9')`, [ty])
  error = null
  try { await db.query(`update public.vendedores_privado set cuit = '27123456780' where vendedor_id = $1`, [ty]) } catch (e) { error = e }
  ok(error && /cuit_en_uso/.test(error.message), "ni con un update")
  await db.query(`update public.vendedores set cerrada_en = now() where id = $1`, [tx])
  error = null
  try { await db.query(`update public.vendedores_privado set cuit = '27123456780' where vendedor_id = $1`, [ty]) } catch (e) { error = e }
  ok(!error, "cerrada la primera, la otra tienda puede tenerlo")
}

console.log(fallas ? `\n✗ ${fallas} falla(s).` : "\n✓ Todo bien.")
process.exit(fallas ? 1 : 0)
