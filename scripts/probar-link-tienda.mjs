// Prueba el link de la tienda (src/lib/linkTienda.js): cómo se arma desde el
// nombre, las reglas, los avisos de la base y que la lista de reservados sea
// la misma en el código, en las carpetas del sitio y en la migración 069.
// Desde la Tanda 1, además: la dirección bahiashops.com.ar/<link>, las
// redirecciones de /tienda y que robots.txt no tape tiendas.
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

console.log("\n8. La dirección de la tienda: bahiashops.com.ar/<link>")
const { rutaTienda, urlTienda, puedeSerTienda } = await import("../src/lib/linkTienda.js")
ok(rutaTienda("ludomestica") === "/ludomestica", "rutaTienda: /ludomestica")
ok(urlTienda("ludomestica") === "https://bahiashops.com.ar/ludomestica", "urlTienda: https://bahiashops.com.ar/ludomestica")
ok(urlTienda("x", "http://localhost:3000") === "http://localhost:3000/x", "urlTienda con otra base (mails de validación)")
ok(rutaTienda('pepa"><script>') === "/pepa%22%3E%3Cscript%3E", "el link va codificado")
for (const [link, esperado] of [
  ["ludomestica", true], ["bahia-shops-prueba", true], ["oficial", true],
  ["mapa", false], ["tienda", false], ["vendedor", false], ["xx", false], ["favicon.ico", false],
  ["Ludomestica", false], ["123", false], [undefined, false],
]) {
  ok(puedeSerTienda(link) === esperado, `${link}: ${esperado ? "se busca en la base" : "404 sin consultar"}`)
}

console.log("\n9. Ningún link a /tienda/ en el código, y las redirecciones")
const conTienda = []
for (const d of readdirSync(new URL("../src/", import.meta.url), { recursive: true })) {
  if (!/\.(js|jsx|mjs)$/.test(d)) continue
  const texto = readFileSync(new URL(`../src/${d.replace(/\\/g, "/")}`, import.meta.url), "utf8")
  if (/[`'"]\/tienda\/|\/tienda\/\$\{/.test(texto)) conTienda.push(d)
}
ok(conTienda.length === 0, `src/ no arma links a /tienda/${conTienda.length ? `: ${conTienda.join(", ")}` : ""}`)
ok(!readdirSync(new URL("../src/app/", import.meta.url)).includes("tienda"), "la carpeta src/app/tienda ya no existe")
ok(readdirSync(new URL("../src/app/", import.meta.url)).includes("[slug]"), "src/app/[slug] existe")
ok(/source:\s*'\/tienda\/:slug',\s*destination:\s*'\/:slug',\s*permanent:\s*true/.test(config), "/tienda/:slug → /:slug, permanente (308)")
ok(/source:\s*'\/tienda',\s*destination:\s*'\/mapa',\s*permanent:\s*false/.test(config), "/tienda → /mapa, temporal (307)")
// Ningún loading.jsx por encima de [slug]: solo el layout raíz.
const raiz = readdirSync(new URL("../src/app/", import.meta.url))
ok(!raiz.some((n) => /^loading\.(js|jsx|tsx?)$/.test(n)), "no hay loading en la raíz de src/app (404 real)")
ok(!/Suspense/.test(readFileSync(new URL("../src/app/layout.js", import.meta.url), "utf8")), "el layout raíz no tiene Suspense")

console.log("\n10. robots.txt: las pantallas privadas no tapan tiendas")
const robots = readFileSync(new URL("../src/app/robots.js", import.meta.url), "utf8")
const pantallas = [...robots.slice(robots.indexOf("PANTALLAS_PRIVADAS = ["), robots.indexOf("]", robots.indexOf("PANTALLAS_PRIVADAS = ["))).matchAll(/'(\/[a-z-]+)'/g)].map((m) => m[1])
ok(/flatMap\(\(ruta\) => \[`\$\{ruta\}\$`, `\$\{ruta\}\?`, `\$\{ruta\}\/`\]\)/.test(robots), "cada pantalla va como ruta$, ruta? y ruta/")
const reglas2 = [...pantallas.flatMap((r) => [`${r}$`, `${r}?`, `${r}/`]), "/api/", "/auth/", "/buscar?"]
// Como Google: prefijo, y $ = fin de la dirección.
const tapa = (ruta) => reglas2.some((r) => r.endsWith("$") ? ruta === r.slice(0, -1) : ruta.startsWith(r))
for (const ruta of ["/compra", "/compra/123", "/checkout?vendedor=15", "/bienvenida?next=/", "/vendedor", "/vendedor/panel", "/perfil", "/admin/vendedores", "/api/x", "/buscar?q=a"]) {
  ok(tapa(ruta), `tapa ${ruta}`)
}
for (const ruta of ["/comprasdelbarrio", "/vendedora-de-flores", "/perfiles-de-aluminio", "/administracion-de-consorcios", "/carritos-de-mate", "/ludomestica"]) {
  ok(!tapa(ruta), `no tapa ${ruta}`)
}
ok(pantallas.length >= 11 && pantallas.every((p) => tipoReservado(p.slice(1)) === "ruta"), `cada pantalla privada es una ruta del sitio (${pantallas.length})`)

console.log("\n11. Links escritos a mano: mayúsculas, tildes o ñ → 308 al link normalizado")
const { linkCorregido } = await import("../src/lib/linkTienda.js")
for (const [escrito, esperado] of [
  ["Ludomestica", "ludomestica"],
  ["ludoméstica", "ludomestica"],
  [decodeURIComponent("ludom%C3%A9stica"), "ludomestica"],
  ["LUDOMÉSTICA", "ludomestica"],
  ["OFICIAL", "oficial"],
  ["Ñandú-Café", "nandu-cafe"],
  ["Bahia-Shops-Prueba", "bahia-shops-prueba"],
  ["ludomestica", null],
  ["pan_de", null],
  ["pan--de", null],
  ["Ab", null],
  ["123", null],
  ["ÁÉ", null],
  ["☕", null],
  ["favicon.ico", null],
  ["Favicon.ico", "faviconico"],
]) {
  ok(linkCorregido(escrito) === esperado, `${escrito} → ${esperado ?? "sin redirección"}`)
}
const pagina = readFileSync(new URL("../src/app/[slug]/page.jsx", import.meta.url), "utf8")
const iRedir = pagina.indexOf("permanentRedirect(`")
ok(iRedir > 0 && /permanentRedirect\(`\$\{rutaTienda\(corregido\)\}\$\{consulta\(parametros\)\}`\)/.test(pagina), "la página redirige con permanentRedirect (308) y conserva la consulta")
ok(iRedir > 0 && iRedir < pagina.indexOf("await resolverLink(slug)", pagina.indexOf("export default")), "redirige antes de resolverLink (después decide como siempre)")

console.log(fallas ? `\n${fallas} prueba(s) fallaron.\n` : "\nTodo bien.\n")
process.exit(fallas ? 1 : 0)
