// Una sola vez, al publicar la tanda 5a (067): anota en el historial de
// cuentas de Mercado Pago (vendedores_cuentas_mp) la cuenta que ya tiene
// conectada cada tienda, con el documento que informa Mercado Pago y su
// comparación con el CUIT. Las tiendas sin CUIT quedan «sin_cuit», sin avisos.
//
//   node --env-file=.env.local scripts/comparar-mp-existentes.mjs            lo que HARÍA, sin escribir nada
//   node --env-file=.env.local scripts/comparar-mp-existentes.mjs --guardar  anota las filas
//
// A Mercado Pago solo le hace GET /users/me con el token guardado: no renueva
// tokens ni cambia nada allá. Una tienda que ya tiene una fila en el
// historial se saltea (se puede correr dos veces). No imprime documentos,
// mails ni tokens: solo la tienda y el resultado.

import { register } from 'node:module'
import { createClient } from '@supabase/supabase-js'

// Node no conoce el alias '@/' de jsconfig.json: se resuelve a src/.
const src = new URL('../src/', import.meta.url).href
register('data:text/javascript,' + encodeURIComponent(`
const src = ${JSON.stringify(src)}
export function resolve(e, c, s) {
  if (e.startsWith('@/')) { const r = src + e.slice(2); return s(/\\.[a-z]+$/.test(r) ? r : r + '.js', c) }
  return s(e, c)
}`))
const { filaDeCuentaMp } = await import('../src/lib/identidadMp.js')

const guardar = process.argv.includes('--guardar')
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const { data: cuentas, error } = await admin
  .from('mercadopago_cuentas')
  .select('vendedor_id, mp_user_id, mp_nickname, access_token, conectado_en, vendedor:vendedores ( nombre_negocio, cerrada_en )')
  .order('vendedor_id')
if (error) { console.error('No se pudieron leer las cuentas:', error.message); process.exit(1) }

console.log(guardar ? 'Guardando.\n' : 'Prueba: no se escribe nada (usá --guardar).\n')
let anotadas = 0
for (const c of cuentas || []) {
  const nombre = `${c.vendedor?.nombre_negocio ?? '?'} (tienda ${c.vendedor_id})`
  const { count, error: errorHist } = await admin
    .from('vendedores_cuentas_mp').select('id', { count: 'exact', head: true }).eq('vendedor_id', c.vendedor_id)
  if (errorHist) { console.log(`✗ ${nombre}: no se pudo leer el historial (${errorHist.message})`); continue }
  if (count > 0) { console.log(`· ${nombre}: ya tiene historial, se saltea`); continue }

  const { data: privado } = await admin.from('vendedores_privado').select('cuit').eq('vendedor_id', c.vendedor_id).maybeSingle()

  let titular = null
  try {
    const res = await fetch('https://api.mercadopago.com/users/me', {
      headers: { Authorization: `Bearer ${c.access_token}` }, signal: AbortSignal.timeout(8000),
    })
    if (res.ok) {
      const d = await res.json()
      titular = { identification: d.identification ?? null, company: d.company ?? null }
    } else console.log(`  (Mercado Pago respondió ${res.status} para ${nombre}: queda sin datos)`)
  } catch (err) {
    console.log(`  (no se pudo consultar Mercado Pago para ${nombre}: ${err?.message || err})`)
  }

  const fila = filaDeCuentaMp({ datosUsersMe: titular, mpUserId: c.mp_user_id, nickname: c.mp_nickname, cuitTienda: privado?.cuit })
  console.log(`${guardar ? '→' : '?'} ${nombre}: ${fila.comparacion}${fila.doc_tipo ? ` · Mercado Pago informa ${fila.doc_tipo}` : ''}${fila.empresa_cuit ? ' y CUIT de empresa' : ''}`)

  if (guardar) {
    const { error: errorAnotar } = await admin.from('vendedores_cuentas_mp').insert({
      vendedor_id: c.vendedor_id, origen: 'migracion_067', conectada_en: c.conectado_en || new Date().toISOString(), ...fila,
    })
    if (errorAnotar) console.log(`  ✗ no se pudo anotar: ${errorAnotar.message}`)
    else anotadas++
  }
}
console.log(`\n${guardar ? `Anotadas: ${anotadas}.` : 'Nada escrito.'}`)
