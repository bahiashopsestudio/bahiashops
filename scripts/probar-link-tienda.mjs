// Prueba el link de la tienda (src/lib/linkTienda.js): cómo se arma desde el
// nombre, las reglas, los avisos de la base y que la lista de reservados sea
// la misma en el código, en las carpetas del sitio y en la migración 069.
// Desde la Tanda 1, además: la dirección bahiashops.com.ar/<link>, las
// redirecciones de /tienda y que robots.txt no tape tiendas. Desde la Tanda 3:
// cambiar el link desde el panel (las funciones de la 069 en una base local,
// PGlite), el 307 del link anterior y los textos del bloque y de Mis datos.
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
ok(iRedir > 0 && /permanentRedirect\(`\$\{rutaTienda\(corregido\)\}\$\{consultaDeLaPagina\(parametros\)\}`\)/.test(pagina), "la página redirige con permanentRedirect (308) y conserva la consulta")
ok(iRedir > 0 && iRedir < pagina.indexOf("await resolverLink(slug)", pagina.indexOf("export default")), "redirige antes de resolverLink (después decide como siempre)")

console.log("\n12. Moderación del link (revisarLink)")
const { revisarLink } = await import("../src/lib/moderacion.js")
for (const [link, nivel] of [
  ["pelotudo", "bloqueo"],          // el link entero
  ["pelotudos", "bloqueo"],         // en plural
  ["tienda-pelotudo", "bloqueo"],   // una parte entre guiones
  ["pelotudo-shop", "bloqueo"],
  ["pelo-tudo", "bloqueo"],         // el link entero, sin los guiones
  ["negro-de-mierda", "bloqueo"],   // frase de la lista, con guiones
  ["negrodemierda", "bloqueo"],     // y pegada
  ["computadoras", "aviso"],        // «puta» adentro de otra palabra
  ["lapijamera", "aviso"],          // «pija» adentro de «pijama»
  ["conchasdemar", "aviso"],
  ["pandelaabuela", "limpio"],
  ["lo-de-ana", "limpio"],
  ["ludomestica", "limpio"],
]) {
  const r = revisarLink(link)
  ok(r.nivel === nivel, `${link}: ${r.nivel}${r.palabra ? ` («${r.palabra}»)` : ""}`)
}

console.log("\n13. Sugerencias cuando el link está en uso")
const { candidatosDeLink, linkConGuiones } = await import("../src/lib/linkTienda.js")
ok(linkConGuiones("Lo de Ana") === "lo-de-ana", "el nombre con guiones: lo-de-ana")
ok(linkConGuiones("Mamá & Hijas ") === "mama-hijas", "sin símbolos ni guiones dobles: mama-hijas")
ok(JSON.stringify(candidatosDeLink("lodeana", "Lo de Ana")) === JSON.stringify(["lodeanabb", "lodeana2", "lodeana3", "lodeanabahia", "lo-de-ana"]),
  `en orden: ${candidatosDeLink("lodeana", "Lo de Ana").join(", ")}`)
ok(!candidatosDeLink("ludomestica", "Ludomestica").includes("ludomestica"), "sin el mismo link (el nombre sin espacios da igual)")
const largo60 = "a".repeat(60)
ok(candidatosDeLink(largo60, "").every((c) => c.length <= 60 && !problemaDeLink(c)), "con un link de 60, las sugerencias se recortan a 60 y son válidas")
ok(candidatosDeLink(largo60, "")[0] === "a".repeat(58) + "bb", "…cortando el link, no el agregado")
ok(candidatosDeLink("pan-", "")[0] === "panbb", "sin guion antes del agregado")

console.log("\n14. El alta: el campo del link reemplaza a los avisos de la Tanda 0")
const { AVISOS_LINK } = await import("../src/lib/linkTienda.js")
const form = readFileSync(new URL("../src/app/vendedor/nuevo/FormularioVendedor.jsx", import.meta.url), "utf8")
const campo = readFileSync(new URL("../src/app/vendedor/nuevo/CampoLink.jsx", import.meta.url), "utf8")
ok(!/AVISOS_NOMBRE|avisoDelNombre|errorNombre/.test(form), "no quedan los avisos provisorios debajo del nombre")
ok(/slug = limpiarFinal\(link\)/.test(form) && !/slug = linkDesdeNombre/.test(form), "la tienda se crea con el link del campo")
ok(/linkTocado/.test(form) && /link, linkTocado,/.test(form), "el borrador guarda el link y si se tocó")
ok(/problemaDelLinkEnLaBase\(errorInsert\)[\s\S]{0,400}setPaso\(1\)/.test(form), "si la base rechaza el link, vuelve al paso 1")
ok(/aria-disabled=\{\(paso === 1 && \(faltaConfirmarMail \|\| !linkListo\)\)/.test(form), "«Siguiente» apagado pero tocable hasta tener el link disponible")
ok(/onBlur=\{\(\) => revisar\(limpiarFinal\(link\)/.test(form) && /e\.key !== 'Enter'/.test(form), "el link se revisa al salir del nombre y con Enter")
for (const texto of [
  "¿Cómo querés que sea tu web? *", "bahiashops.com.ar/", "Te recomendamos que pongas el nombre de tu proyecto y que no lo cambies.",
  "Revisando…", "Tu tienda va a estar en", "Probá con:",
]) ok(campo.includes(texto), `el campo dice «${texto}»`)
ok(/const DEMORA_MS = 400/.test(campo), "pregunta 400 ms después de la última tecla")
for (const [clave, texto] of [
  ["disponible", "Disponible"], ["en_uso", "Ya lo usa otra tienda"], ["no_disponible", "Este nombre no está disponible. Probá con otro."],
  ["corto", "Tiene que tener al menos 3 letras o números."], ["numeros", "Tiene que tener al menos una letra."],
  ["sin_conexion", "No pudimos revisar el link. Probá de nuevo."],
]) ok(AVISOS_LINK[clave] === texto, `aviso ${clave}: «${texto}»`)

console.log("\n15. La tarea diaria limpia las consultas")
const tarea = readFileSync(new URL("../src/lib/tareaDiaria.js", import.meta.url), "utf8")
ok(/\['consultas_link', \(\) => tareaConsultasLink/.test(tarea) && /rpc\('rpc_limpiar_consultas_link'\)/.test(tarea), "consultas_link llama a rpc_limpiar_consultas_link")

console.log("\n16. Cambiar el link desde el panel, en la base (069 en PGlite, sin Supabase)")
{
  const { baseDeTiendas } = await import("./base-tiendas-prueba.mjs")
  const leer = (f) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), "utf8")
  const { db, q } = await baseDeTiendas()
  // Lo mínimo que piden 058 a 068 (como probar-068).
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
                   "064_dni_y_cuit.sql", "065_borrar_cuit_viejo.sql", "067_titular_cuit_y_cuentas_mp.sql",
                   "068_registro_y_candados_admin.sql", "069_links_de_tiendas.sql"]) await db.exec(leer(m))

  let seq = 0
  const cuenta = async () => {
    const id = `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `c${seq}@mail.com`])
    await db.query(`insert into public.usuarios (id, email, nombre, apellido) values ($1, $2, 'Ana', 'Pérez')`, [id, `c${seq}@mail.com`])
    return id
  }
  const tienda = async (u, slug, extra = "") =>
    (await q(`insert into public.vendedores (usuario_id, nombre_negocio, slug${extra ? ", estado_validacion" : ""}) values ($1, $2, $2${extra ? ", $3" : ""}) returning id`,
      extra ? [u, slug, extra] : [u, slug]))[0].id
  const r = async (sql, p) => (await q(`select ${sql} as r`, p))[0].r
  const cambiar = (id, slug, actor) => r(`public.rpc_cambiar_link_tienda($1, $2, $3)`, [id, slug, actor])
  const dias = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000)
  // Mover fechas: solo en la prueba (el historial no se edita).
  const atrasar = async (id, diasAtras) => {
    await db.exec(`alter table privado.tienda_links disable trigger user`)
    await db.query(`update privado.tienda_links set desde = desde - ($2 || ' days')::interval,
                      hasta = hasta - ($2 || ' days')::interval, libre_desde = libre_desde - ($2 || ' days')::interval
                     where vendedor_id = $1`, [id, String(diasAtras)])
    await db.exec(`alter table privado.tienda_links enable trigger user`)
  }

  const duena = await cuenta()
  const t = await tienda(duena, "ludomestica")

  const primero = await cambiar(t, "ludocasa", duena)
  ok(primero.ok === true && primero.link === "ludocasa" && primero.anterior === "ludomestica",
    "un cambio de la tienda pasa: ludomestica → ludocasa (el alta no cuenta para los 30 días)")
  ok(dias(primero.anterior_hasta, new Date()) === 30 && primero.proximo_cambio && Math.abs(Date.parse(primero.proximo_cambio) - Date.parse(primero.anterior_hasta)) < 1000,
    "el anterior lleva 30 días, y puede volver a cambiar el mismo día (las dos fechas iguales)")
  ok((await q(`select slug from public.vendedores where id = $1`, [t]))[0].slug === "ludocasa", "la tienda queda con el link nuevo")
  const historial = await q(`select slug, motivo_inicio, motivo_fin, redirige from privado.tienda_links where vendedor_id = $1 order by id`, [t])
  ok(historial.length === 2 && historial[0].motivo_fin === "cambio" && historial[0].redirige === true && historial[1].motivo_inicio === "cambio",
    "el historial cierra el anterior (cambio, redirige) y abre el nuevo")

  const propio = await r(`public.rpc_link_de_tienda($1)`, [t])
  ok(propio.link === "ludocasa" && propio.anterior === "ludomestica" && dias(propio.anterior_hasta, new Date()) === 30 && propio.proximo_cambio,
    "link_de_tienda (el bloque «Tu link»): anterior, hasta cuándo y cuándo puede volver a cambiar")

  const segundo = await cambiar(t, "ludocasa-bb", duena)
  ok(segundo.ok === false && segundo.motivo === "espera" && Math.abs(Date.parse(segundo.proximo_cambio) - Date.parse(primero.proximo_cambio)) < 1000,
    "un segundo cambio antes de los 30 días: rechazado, con la fecha del primero + 30 días")
  ok((await cambiar(t, "ludocasa", duena)).motivo === "mismo", "el mismo link: «mismo»")

  ok((await r(`public.rpc_resolver_link($1)`, ["ludomestica"])).destino === "ludocasa", "el link anterior lleva al nuevo (resolver_link)")
  ok((await r(`public.rpc_resolver_link($1)`, ["ludocasa"])).destino === null, "el link vigente no se resuelve como viejo")
  ok((await r(`public.rpc_resolver_link($1)`, ["noexiste"])).destino === null, "un link que nunca existió: sin destino (404)")

  const otra = await cuenta()
  const t2 = await tienda(otra, "otra-tienda")
  ok((await cambiar(t2, "ludomestica", otra)).motivo === "no_disponible", "otra tienda no puede tomar el anterior dentro de los 30 días")
  ok((await cambiar(t2, "ludocasa", otra)).motivo === "en_uso", "ni el de una tienda abierta: «en_uso»")
  ok((await cambiar(t2, "blog", otra)).motivo === "no_disponible" && tipoReservado("blog") === "reservado", "un reservado desde la tienda: rechazado (no_disponible)")
  ok((await cambiar(t2, "mapa", otra)).motivo === "no_disponible" && tipoReservado("mapa") === "ruta", "una ruta del sitio: rechazada")
  ok((await q(`select slug from public.vendedores where id = $1`, [t2]))[0].slug === "otra-tienda", "los rechazos no tocan el link")

  const bloqueadaU = await cuenta()
  const tb = await tienda(bloqueadaU, "tienda-bloqueada")
  await db.query(`update public.vendedores set bloqueado = true where id = $1`, [tb])
  ok((await cambiar(tb, "tienda-libre", bloqueadaU)).motivo === "bloqueada", "una tienda bloqueada no puede cambiarlo")

  const pendienteU = await cuenta()
  const tp = await tienda(pendienteU, "tienda-pendiente", "pendiente")
  const cambioPendiente = await cambiar(tp, "tienda-pendiente-2", pendienteU)
  ok(cambioPendiente.ok === true, "una tienda pendiente sí puede")
  ok((await r(`public.rpc_resolver_link($1)`, ["tienda-pendiente"])).destino === null, "…pero su anterior no redirige: la tienda no se ve en público")

  // El admin no cuenta para los 30 días.
  const admin = await cuenta()
  const tadm = await tienda(await cuenta(), "tienda-admin")
  ok((await r(`public.rpc_cambiar_link_tienda($1, $2, $3, true)`, [tadm, "tienda-admin-2", admin])).ok, "el admin cambia un link")
  ok((await r(`public.rpc_link_de_tienda($1)`, [tadm])).proximo_cambio === null, "…y la tienda puede cambiarlo igual (el admin no cuenta)")

  // Pasados los 30 días (fechas movidas solo acá).
  await atrasar(t, 31)
  ok((await r(`public.rpc_resolver_link($1)`, ["ludomestica"])).destino === null, "pasados los 30 días, el anterior ya no lleva a ningún lado (404)")
  const despues = await r(`public.rpc_link_de_tienda($1)`, [t])
  ok(despues.anterior === null && despues.proximo_cambio === null, "el bloque ya no muestra el aviso ni la espera")
  ok((await cambiar(t2, "ludomestica", otra)).ok === true, "y otra tienda lo puede usar")
  ok((await cambiar(t, "ludocasa-bb", duena)).ok === true, "la tienda puede volver a cambiar el suyo")
}

console.log("\n17. El link anterior en la página: 307 al nuevo, con la consulta")
{
  const { consultaDeLaPagina } = await import("../src/lib/linkTienda.js")
  ok(consultaDeLaPagina({ de: "tienda" }) === "?de=tienda", "?de=tienda viaja al link nuevo (allá se anota la marca de 48 horas)")
  ok(consultaDeLaPagina({ preview: "1", de: "tienda" }) === "?preview=1&de=tienda", "?preview=1 también")
  ok(consultaDeLaPagina({ a: ["1", "2"] }) === "?a=1&a=2" && consultaDeLaPagina({}) === "", "valores repetidos y sin consulta")
  const pagina = readFileSync(new URL("../src/app/[slug]/page.jsx", import.meta.url), "utf8")
  const resolver = readFileSync(new URL("../src/lib/resolverLink.js", import.meta.url), "utf8")
  ok(/import \{[^}]*\bredirect\b[^}]*\} from 'next\/navigation'/.test(pagina) && /if \(destino\) redirect\(`\$\{rutaTienda\(destino\)\}\$\{consultaDeLaPagina\(parametros\)\}`\)/.test(pagina),
    "la página redirige con redirect (307, temporal) y la misma consulta")
  ok(pagina.indexOf("if (!consultada) notFound()") < pagina.indexOf("if (destino) redirect("), "…después de descartar los links que no pueden ser de una tienda")
  ok(/rpc\('rpc_resolver_link', \{ p_slug: link \}\)/.test(resolver) && /if \(data \|\| error\) return/.test(resolver),
    "resolverLink busca el link anterior solo si ninguna tienda tiene ese link hoy")
  const sitemap = readFileSync(new URL("../src/app/sitemap.js", import.meta.url), "utf8")
  ok(!/tienda_links|resolver_link/.test(sitemap) && /rutaTienda\(/.test(sitemap), "el sitemap lista solo el link vigente")
  ok(/canonical: rutaTienda\(tienda\.slug\)/.test(pagina), "la canónica es el link vigente")
}

console.log("\n18. Las rutas y el panel")
{
  const post = readFileSync(new URL("../src/app/api/vendedor/link/route.js", import.meta.url), "utf8")
  const propia = readFileSync(new URL("../src/app/api/vendedor/link-propio/route.js", import.meta.url), "utf8")
  const consultaLink = readFileSync(new URL("../src/app/api/tiendas/link/route.js", import.meta.url), "utf8")
  ok(/tiendaDeLaSesion\('vendedor\/link'\)/.test(post) && /p_vendedor_id: vendedor\.id/.test(post) && !/cuerpo\?\.vendedor|cuerpo\.id/.test(post),
    "POST /api/vendedor/link: la tienda sale de la sesión")
  ok(/revisarLink\(link\)\.nivel === 'bloqueo'/.test(post) && /tipoReservado\(link\)/.test(post), "pasa por la moderación y los reservados antes de la base")
  ok(/rpc\('rpc_cambiar_link_tienda'/.test(post) && !/p_por_admin/.test(post), "llama a rpc_cambiar_link_tienda como la tienda (sin p_por_admin)")
  for (const estado of ["espera", "en_uso", "no_disponible", "mismo", "invalido", "bloqueada", "cerrada"]) {
    ok(new RegExp(`case '${estado}'`).test(post), `responde «${estado}»`)
  }
  ok(/estado: 'espera', proximoCambio: data\.proximo_cambio/.test(post) && /estado: 'en_uso', sugerencias:/.test(post), "espera con la fecha; en uso con sugerencias")
  ok(/rpc\('rpc_link_de_tienda'/.test(propia) && /anterior:/.test(propia) && /anteriorHasta:/.test(propia) && /proximoCambio:/.test(propia),
    "GET link-propio suma anterior, anteriorHasta y proximoCambio")
  ok(/get\('propio'\) === '1'/.test(consultaLink) && /estado: propio \? 'actual' : 'disponible'/.test(consultaLink), "la revisión en vivo del panel ve «es tu link actual»")

  const bloque = readFileSync(new URL("../src/components/LinkPropio.jsx", import.meta.url), "utf8")
  ok(bloque.includes("const TITULO = 'Que te compren por tu link te cuesta la mitad'"), "el título, sin coma")
  for (const texto of [
    "Cambiar tu link", "Cambiar mi link", "Cancelar",
    "va a seguir llevando a tu tienda durante 30 días. Actualizalo en tu Instagram, tus QR y donde lo hayas compartido.",
    "Pasados los 30 días, otra tienda puede usarlo.", "Vas a poder volver a cambiar tu link dentro de 30 días.",
    "Tu link anterior, <b style={{ fontWeight: 600 }}>bahiashops.com.ar/{datos.anterior}</b>, lleva a tu tienda hasta el",
    "Acordate de cambiarlo donde lo hayas compartido.", "Vas a poder cambiar tu link de nuevo el",
  ]) ok(bloque.includes(texto), `el bloque dice «${texto.replace(/<[^>]+>|\{[^}]+\}/g, "")}»`)
  ok(/disabled=\{!listo \|\| enviando\}/.test(bloque) && /revision\.estado === 'disponible' && revision\.link === elegido/.test(bloque),
    "«Cambiar mi link» apagado hasta «✓ Disponible»")
  ok(/function Minimizado[\s\S]*?\n}\n/.test(bloque.replace(/\r/g, "")) && !/function Minimizado[\s\S]*?\n}\n/.exec(bloque.replace(/\r/g, ""))[0].includes("Cambio"),
    "minimizado no ofrece el cambio")
  const campo = readFileSync(new URL("../src/app/vendedor/nuevo/CampoLink.jsx", import.meta.url), "utf8")
  ok(campo.includes("Es tu link actual") && /esPropio && valor === suyo/.test(campo), "el campo muestra «Es tu link actual» sin preguntar")

  const { fechaLarga } = await import("../src/lib/fechas.js")
  ok(fechaLarga("2027-01-01T02:30:00Z") === "31 de diciembre" && fechaLarga("2026-12-31T12:00:00-03:00") === "31 de diciembre",
    "las fechas, en hora de Argentina y sin año: «31 de diciembre»")

  const tarjeta = readFileSync(new URL("../src/app/vendedor/datos/TarjetaLinkNuevo.jsx", import.meta.url), "utf8")
  const datos = readFileSync(new URL("../src/app/vendedor/datos/page.jsx", import.meta.url), "utf8")
  ok(tarjeta.includes("Cambiaste el nombre de tu tienda.") && tarjeta.includes("¿Querés que tu link también pase a ser bahiashops.com.ar/{sugerido}?")
    && tarjeta.includes("Dejar el que tengo") && tarjeta.includes("Cambiar mi link"), "la tarjeta de Mis datos, con sus textos")
  ok(/linkDesdeNombre\(nombre\)/.test(tarjeta) && /tienda\.actual === sugerido\) return null/.test(tarjeta) && /proximoCambio\) > Date\.now\(\)\) return null/.test(tarjeta),
    "sugiere con el normalizado del alta; no sale si es el mismo link ni dentro de los 30 días")
  ok(/nombreNuevo && !bloqueada \? await proponerLinkNuevo/.test(datos), "solo al guardar otro nombre, y no si la tienda está bloqueada")
  ok(/\/vendedor\/perfil\?nuevo-link=/.test(datos), "«Cambiar mi link» lleva al bloque del panel con el link cargado")
}

console.log(fallas ? `\n${fallas} prueba(s) fallaron.\n` : "\nTodo bien.\n")
process.exit(fallas ? 1 : 0)
