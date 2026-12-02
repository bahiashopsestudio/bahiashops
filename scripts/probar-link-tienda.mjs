// Prueba el link de la tienda (src/lib/linkTienda.js): cómo se arma desde el
// nombre, las reglas, los avisos de la base y que la lista de reservados sea
// la misma en el código, en las carpetas del sitio y en la migración 069.
//
//   npm run probar:link-tienda
//
// No toca Supabase.

import { readdirSync, readFileSync } from "node:fs"

const {
  normalizarLink, limpiarFinal, linkDesdeNombre, problemaDeLink, tipoReservado,
  problemaDelLinkEnLaBase, RUTAS_DEL_SITIO, RESERVADOS,
} = await import("../src/lib/linkTienda.js")

let fallas = 0
function ok(condicion, texto) {
  if (condicion) console.log(`  ✓ ${texto}`)
  else { fallas++; console.log(`  ✗ ${texto}`) }
}

console.log("\n1. El link desde el nombre: todo junto")
const casos = [
  ["Pan de la Abuela", "pandelaabuela"],
  ["Lo de Ana", "lodeana"],
  ["Ñandú Café", "nanducafe"],
  ["  CERÁMICA   del Puerto ", "ceramicadelpuerto"],
  ["Lo-de-Ana", "lo-de-ana"],
  ["--Pan -- casero--", "pan-casero"],
  ["Mamá & Hijas 2", "mamahijas2"],
  ["☕✨", ""],
  ["x".repeat(70), "x".repeat(60)],
  ["a".repeat(59) + "-b", "a".repeat(59)],
]
for (const [nombre, esperado] of casos) {
  const link = linkDesdeNombre(nombre)
  ok(link === esperado, `«${nombre.length > 30 ? nombre.slice(0, 27) + "…" : nombre}» → ${link || "(vacío)"}`)
}

console.log("\n2. Mientras se escribe, el guion del final queda (se saca al salir)")
ok(normalizarLink("pan-") === "pan-", "pan- sigue siendo pan- mientras escribe")
ok(limpiarFinal("pan-") === "pan", "al salir del campo, pan")
ok(normalizarLink("-pan") === "pan", "el guion del principio se saca enseguida")
ok(normalizarLink("pan--de") === "pan-de", "sin guiones dobles")

console.log("\n3. Reglas")
const reglas = [
  ["pandelaabuela", null],
  ["ab", "corto"],
  ["a-b", "corto"],
  ["a-b-c", null],
  ["123", "numeros"],
  ["12-34", "numeros"],
  ["1a2", null],
  ["x".repeat(61), "largo"],
  ["x".repeat(60), null],
  ["pan-", "formato"],
  ["Pan", "formato"],
  ["pan_de", "formato"],
]
for (const [link, esperado] of reglas) {
  const problema = problemaDeLink(link)
  ok(problema === esperado, `${link.length > 20 ? link.slice(0, 17) + "…" : link}: ${problema ?? "válido"}`)
}

console.log("\n4. Reservados")
ok(tipoReservado("mapa") === "ruta", "mapa es una ruta del sitio")
ok(tipoReservado("local-shops") === "ruta", "local-shops es una ruta del sitio")
ok(tipoReservado("oficial") === "reservado", "oficial es reservado")
ok(tipoReservado("bahia-shops") === "reservado", "bahia-shops es reservado")
ok(tipoReservado("pandelaabuela") === null, "pandelaabuela no es reservado")
const todos = [...RUTAS_DEL_SITIO, ...RESERVADOS]
ok(new Set(todos).size === todos.length, "ningún nombre está dos veces")
const invalidos = todos.filter((s) => problemaDeLink(s))
ok(invalidos.length === 0, `todos cumplen las reglas${invalidos.length ? `: ${invalidos.join(", ")}` : ""}`)
for (const s of ["bahiashops", "bahia-shops", "bshops", "localshops", "local-shops", "oficial"]) {
  ok(tipoReservado(s) !== null, `protegido: ${s}`)
}

console.log("\n5. Cada carpeta del sitio está en RUTAS_DEL_SITIO")
const carpetas = (dir) => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true })
  .filter((d) => d.isDirectory() && !/^[([_.@]/.test(d.name)).map((d) => d.name)
const app = carpetas("../src/app/")
const publicas = carpetas("../public/")
const faltan = [...app, ...publicas].filter((c) => tipoReservado(c) !== "ruta")
ok(faltan.length === 0, `src/app (${app.length}) y public/ (${publicas.length})${faltan.length ? `; faltan: ${faltan.join(", ")}` : ""}`)
const config = readFileSync(new URL("../next.config.mjs", import.meta.url), "utf8")
const origenes = [...config.matchAll(/source:\s*'\/([a-z0-9-]+)'/g)].map((m) => m[1])
const faltanOrigenes = origenes.filter((o) => tipoReservado(o) !== "ruta")
ok(faltanOrigenes.length === 0, `redirecciones de next.config (${origenes.join(", ")})${faltanOrigenes.length ? `; faltan: ${faltanOrigenes.join(", ")}` : ""}`)

console.log("\n6. La migración 069 tiene la misma lista")
const sql = readFileSync(new URL("../sql/migrations/069_links_de_tiendas.sql", import.meta.url), "utf8")
// Solo la carga de la lista: del insert al on conflict.
const carga = sql.slice(sql.indexOf("insert into privado.links_reservados"), sql.indexOf("on conflict (slug) do update"))
const enSql = new Map([...carga.matchAll(/\('([a-z0-9-]+)',\s*'(ruta|reservado)'\)/g)].map((m) => [m[1], m[2]]))
const distintos = todos.filter((s) => enSql.get(s) !== tipoReservado(s))
const sobranEnSql = [...enSql.keys()].filter((s) => tipoReservado(s) === null)
ok(distintos.length === 0, `cada nombre del código está en la 069 con el mismo tipo${distintos.length ? `; distintos: ${distintos.join(", ")}` : ""}`)
ok(sobranEnSql.length === 0, `la 069 no tiene nombres de más${sobranEnSql.length ? `: ${sobranEnSql.join(", ")}` : ""}`)

console.log("\n7. Errores de la base al crear la tienda")
const errores = [
  [{ code: "BS409", message: "link_en_uso" }, "en_uso"],
  [{ code: "BS410", message: "link_no_disponible" }, "no_disponible"],
  [{ code: "23505", message: 'duplicate key value violates unique constraint "vendedores_slug_key"' }, "en_uso"],
  [{ code: "23505", message: 'duplicate key value violates unique constraint "vendedores_slug_abierta"', details: "Key (slug)=(x) already exists." }, "en_uso"],
  [{ code: "23505", message: 'duplicate key value violates unique constraint "vendedores_usuario_id_key"' }, null],
  [{ code: "23514", message: 'new row for relation "vendedores" violates check constraint "vendedores_slug_formato"' }, "formato"],
  [{ code: "BS412", message: "condiciones_sin_aceptar" }, null],
  [null, null],
]
for (const [error, esperado] of errores) {
  ok(problemaDelLinkEnLaBase(error) === esperado, `${error ? `${error.code} ${error.message.slice(0, 50)}` : "sin error"} → ${esperado ?? "no es del link"}`)
}

console.log(fallas ? `\n${fallas} prueba(s) fallaron.\n` : "\nTodo bien.\n")
process.exit(fallas ? 1 : 0)
