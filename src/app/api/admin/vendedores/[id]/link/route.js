// El link de una tienda desde el admin (bloque «Link» de
// /admin/vendedores/[id]). Solo admin (verificarAdmin); todo va con
// service_role por las rpc de la 069 y la 070.
//
//   GET                -> { link, historial }
//       historial: [{ slug, desde, hasta, motivo_inicio, motivo_fin,
//                     redirige, libre_desde }], del más nuevo al más viejo
//   GET ?link=<link>   -> { estado }  la revisión en vivo del campo:
//       disponible | reservado (el admin lo puede asignar) | actual | ruta |
//       en_uso | no_disponible (de otra tienda dentro de sus 30 días) |
//       corto | numeros | largo | formato
//   POST { link, motivo, redirigir = true, reservarAnterior = false }
//     200 { ok, link, anterior, anteriorRedirige, anteriorHasta }
//     400 { error, motivo }  (link inválido, ruta, sin motivo, en uso,
//                             no disponible, el mismo, tienda cerrada)
//
// Cambia como admin (rpc_cambiar_link_tienda con p_por_admin): puede asignar
// un reservado, nunca una ruta del sitio; no cuenta para los 30 días de la
// tienda; puede no redirigir el anterior y reservarlo (para un link
// ofensivo). La base lo anota en la bitácora ('cambiar_link': antes,
// después, motivo, si redirige y si se reservó el anterior). Sin mail a la
// tienda: su panel ya muestra el link nuevo y, si el anterior redirige, el
// aviso con la fecha. Si estaba «necesita cambios», vuelve a «pendiente»
// (006).

import { NextResponse } from 'next/server'
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin'
import { problemaDeLink, tipoReservado, LARGO_MAXIMO_LINK } from '@/lib/linkTienda'

const SIN_CACHE = { 'Cache-Control': 'no-store' }
const responder = (cuerpo, status = 200) => NextResponse.json(cuerpo, { status, headers: SIN_CACHE })

const MENSAJES = {
  ruta: 'Es una página del sitio: no se puede usar como link de una tienda.',
  falta_motivo: 'Escribí el motivo del cambio (al menos 3 letras).',
  en_uso: 'Ese link ya lo usa otra tienda.',
  no_disponible: 'Ese link no está disponible: lo tuvo otra tienda hace menos de 30 días.',
  mismo: 'Es el link que ya tiene la tienda.',
  invalido: 'El link no tiene un formato válido.',
  cerrada: 'La tienda está cerrada.',
  no_existe: 'No encontramos la tienda.',
}

async function tiendaDe(params) {
  const id = Number((await params).id)
  return Number.isInteger(id) && id > 0 ? id : null
}

export async function GET(request, { params }) {
  const adminUser = await verificarAdmin()
  if (!adminUser) return responder({ error: 'No autorizado.' }, 403)
  const vendedorId = await tiendaDe(params)
  if (!vendedorId) return responder({ error: 'La tienda no es válida.' }, 400)
  const admin = getServiceRoleClient()

  const pedido = new URL(request.url).searchParams.get('link')
  if (pedido !== null) {
    const link = pedido.slice(0, LARGO_MAXIMO_LINK + 1)
    const problema = problemaDeLink(link)
    if (problema) return responder({ estado: problema })
    const { data, error } = await admin.rpc('rpc_estado_link_admin', { p_slug: link, p_vendedor_id: vendedorId })
    if (error) {
      console.error('[admin-link/estado]', vendedorId, error.message)
      return responder({ error: 'No pudimos revisar el link.' }, 500)
    }
    return responder({ estado: data === 'invalido' ? 'formato' : data })
  }

  const [tienda, historial] = await Promise.all([
    admin.from('vendedores').select('slug').eq('id', vendedorId).maybeSingle(),
    admin.rpc('rpc_historial_links', { p_vendedor_id: vendedorId }),
  ])
  const fallo = tienda.error || historial.error
  if (fallo) {
    console.error('[admin-link]', vendedorId, fallo.message)
    return responder({ error: 'No pudimos cargar el link.' }, 500)
  }
  if (!tienda.data) return responder({ error: MENSAJES.no_existe }, 404)
  return responder({ link: tienda.data.slug, historial: Array.isArray(historial.data) ? historial.data : [] })
}

export async function POST(request, { params }) {
  const adminUser = await verificarAdmin()
  if (!adminUser) return responder({ error: 'No autorizado.' }, 403)
  const vendedorId = await tiendaDe(params)
  if (!vendedorId) return responder({ error: 'La tienda no es válida.' }, 400)

  const cuerpo = await request.json().catch(() => null)
  const link = typeof cuerpo?.link === 'string' ? cuerpo.link.slice(0, LARGO_MAXIMO_LINK + 1) : ''
  const motivo = typeof cuerpo?.motivo === 'string' ? cuerpo.motivo.trim().slice(0, 300) : ''
  const redirigir = cuerpo?.redirigir !== false
  const reservarAnterior = cuerpo?.reservarAnterior === true

  if (problemaDeLink(link)) return responder({ error: MENSAJES.invalido, motivo: 'invalido' }, 400)
  if (tipoReservado(link) === 'ruta') return responder({ error: MENSAJES.ruta, motivo: 'ruta' }, 400)
  if (motivo.replace(/[^\p{L}]/gu, '').length < 3) return responder({ error: MENSAJES.falta_motivo, motivo: 'falta_motivo' }, 400)

  const { data, error } = await getServiceRoleClient().rpc('rpc_cambiar_link_tienda', {
    p_vendedor_id: vendedorId,
    p_slug: link,
    p_actor: adminUser.id,
    p_por_admin: true,
    p_redirigir: redirigir,
    p_motivo: motivo,
    p_reservar_anterior: reservarAnterior,
  })
  if (error || !data) {
    console.error('[admin-link/cambiar]', vendedorId, error?.message || 'sin respuesta')
    return responder({ error: 'No se pudo cambiar el link.' }, 500)
  }
  if (!data.ok) {
    return responder({ error: MENSAJES[data.motivo] || 'No se pudo cambiar el link.', motivo: data.motivo }, data.motivo === 'no_existe' ? 404 : 400)
  }
  return responder({
    ok: true,
    link: data.link,
    anterior: data.anterior,
    anteriorRedirige: data.anterior_redirige,
    anteriorHasta: data.anterior_hasta,
  })
}
