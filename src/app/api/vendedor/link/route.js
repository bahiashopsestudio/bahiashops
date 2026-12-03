// Cambiar el link de la tienda desde el panel («Tu link», /vendedor/perfil).
// La tienda sale de la sesión, nunca del cuerpo del pedido.
//
//   POST { link }
//     200 { estado: 'ok', link, anterior, anteriorHasta, proximoCambio, linkPropio }
//     409 { estado: 'espera', proximoCambio }   ya lo cambió hace menos de 30 días
//     409 { estado: 'en_uso', sugerencias }     otra tienda lo usa (hasta 3 libres)
//     409 { estado: 'no_disponible' }           reservado, o de otra tienda dentro
//                                               de sus 30 días
//     409 { estado: 'mismo' }                   es el link que ya tiene
//     422 { estado: 'invalido', motivo }        corto | numeros | largo | formato
//     403 { estado: 'bloqueada' | 'cerrada' }
//     401 sin sesión · 404 sin tienda · 500
//
// Las reglas (privado.cambiar_link_tienda, 069): un cambio cada 30 días (el
// alta y lo que cambia el admin no cuentan); el link anterior lleva al nuevo
// 30 días y después queda libre; una tienda bloqueada no puede cambiarlo, una
// pendiente o en revisión sí. El link nunca cambia solo.
//
// Antes de ir a la base, lo mismo que el alta: formato, reservados de la lista
// del código y moderación. Lo que bloquea la moderación no pasa (se ve como
// «no disponible», sin decir por qué); lo que solo avisa pasa y aparece en la
// pestaña «Links» de /admin/moderacion, que se calcula en el momento.

import { NextResponse } from 'next/server'
import { tiendaDeLaSesion } from '@/lib/tiendaDeLaSesion'
import { problemaDeLink, tipoReservado, candidatosDeLink, LARGO_MAXIMO_LINK } from '@/lib/linkTienda'
import { revisarLink } from '@/lib/moderacion'
import { linkPropio } from '@/lib/marcaLink'

const SIN_CACHE = { 'Cache-Control': 'no-store' }
const responder = (cuerpo, status = 200) => NextResponse.json(cuerpo, { status, headers: SIN_CACHE })
const ERROR = 'No pudimos cambiar tu link. Probá de nuevo en un rato.'

// Hasta tres libres para un link en uso, como en el alta. Cuenta como una
// consulta de disponibilidad (el tope de la 069); si no se puede, sin
// sugerencias.
async function sugerencias(admin, usuarioId, vendedorId, link) {
  const { data: tienda } = await admin.from('vendedores').select('nombre_negocio').eq('id', vendedorId).maybeSingle()
  const candidatos = candidatosDeLink(link, tienda?.nombre_negocio || '').filter((c) => revisarLink(c).nivel === 'limpio')
  const { data, error } = await admin.rpc('rpc_consultar_link', {
    p_usuario: usuarioId,
    p_slug: link,
    p_vendedor_id: vendedorId,
    p_candidatos: candidatos,
  })
  if (error) console.error('[vendedor/link/sugerencias]', error.message)
  return data?.ok && data.estado === 'en_uso' ? (data.libres || []).slice(0, 3) : []
}

export async function POST(request) {
  const { respuesta, user, vendedor, admin } = await tiendaDeLaSesion('vendedor/link')
  if (respuesta) return respuesta

  const cuerpo = await request.json().catch(() => null)
  const link = typeof cuerpo?.link === 'string' ? cuerpo.link.slice(0, LARGO_MAXIMO_LINK + 1) : ''

  const problema = problemaDeLink(link)
  if (problema) return responder({ estado: 'invalido', motivo: problema }, 422)
  if (tipoReservado(link) || revisarLink(link).nivel === 'bloqueo') return responder({ estado: 'no_disponible' }, 409)

  const { data, error } = await admin.rpc('rpc_cambiar_link_tienda', {
    p_vendedor_id: vendedor.id,
    p_slug: link,
    p_actor: user.id,
  })
  if (error || !data) {
    console.error('[vendedor/link]', vendedor.id, error?.message)
    return responder({ error: ERROR }, 500)
  }

  if (data.ok) {
    return responder({
      estado: 'ok',
      link: data.link,
      anterior: data.anterior,
      anteriorHasta: data.anterior_hasta,
      proximoCambio: data.proximo_cambio,
      linkPropio: linkPropio({ slug: data.link }),
    })
  }

  switch (data.motivo) {
    case 'espera':
      return responder({ estado: 'espera', proximoCambio: data.proximo_cambio }, 409)
    case 'en_uso':
      return responder({ estado: 'en_uso', sugerencias: await sugerencias(admin, user.id, vendedor.id, link) }, 409)
    case 'no_disponible':
    case 'mismo':
      return responder({ estado: data.motivo }, 409)
    case 'invalido':
      return responder({ estado: 'invalido', motivo: 'formato' }, 422)
    case 'bloqueada':
    case 'cerrada':
      return responder({ estado: data.motivo }, 403)
    case 'no_existe':
      return responder({ error: 'No encontramos tu cuenta de vendedor.' }, 404)
    default:
      console.error('[vendedor/link] motivo inesperado', vendedor.id, data.motivo)
      return responder({ error: ERROR }, 500)
  }
}
