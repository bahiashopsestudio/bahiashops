// ¿Está libre este link? Para el campo del link en el alta de la tienda y
// para cambiarlo desde el panel («Tu link» y la tarjeta de Mis datos).
//
//   GET /api/tiendas/link?link=pandelaabuela&nombre=Pan%20de%20la%20Abuela
//     -> { estado: 'disponible' }
//     -> { estado: 'en_uso', sugerencias: ['pandelaabuelabb', ...] }  (hasta 3)
//     -> { estado: 'no_disponible' }      reservado, o de otra tienda dentro
//                                         de sus 30 días
//     -> { estado: 'invalido', motivo }   corto | numeros | largo | formato |
//                                         moderacion
//     -> { estado: 'actual' }             solo con propio=1: es el link que
//                                         ya tiene la tienda
//     -> 401 sin sesión · 429 { error: 'limite' } · 500
//
// propio=1: lo pregunta una tienda que ya existe (la de la sesión), para
// cambiar su link. Así su propio link anterior (dentro de los 30 días) se ve
// libre, como lo ve la base al cambiarlo.
//
// Solo con sesión. La base cuenta las consultas por cuenta (60 por hora y 300
// por día, privado.consultar_link de la 069); lo que se resuelve acá sin ir a
// la base (formato, reservados de la lista del código, moderación) no cuenta.
//
// nombre (opcional) es el nombre del emprendimiento: de ahí sale la sugerencia
// con guiones. Las sugerencias las arma el servidor, todo junto ({link}bb,
// {link}2, {link}3, {link}bahia) más el nombre con guiones, recortadas a 60 y
// moderadas; la base devuelve las primeras tres libres.
//
// Esta respuesta solo avisa: la que decide es la base al crear la tienda.

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getServiceRoleClient } from '@/lib/supabase/admin'
import { problemaDeLink, tipoReservado, candidatosDeLink, LARGO_MAXIMO_LINK } from '@/lib/linkTienda'
import { revisarLink } from '@/lib/moderacion'

const SIN_CACHE = { 'Cache-Control': 'no-store' }
const responder = (cuerpo, status = 200) => NextResponse.json(cuerpo, { status, headers: SIN_CACHE })

export async function GET(request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return responder({ error: 'Iniciá sesión.' }, 401)

  const parametros = new URL(request.url).searchParams
  const link = String(parametros.get('link') ?? '').slice(0, LARGO_MAXIMO_LINK + 1)
  const nombre = String(parametros.get('nombre') ?? '').slice(0, 200)
  const propio = parametros.get('propio') === '1'

  const problema = problemaDeLink(link)
  if (problema) return responder({ estado: 'invalido', motivo: problema })
  if (tipoReservado(link)) return responder({ estado: 'no_disponible' })
  if (revisarLink(link).nivel === 'bloqueo') return responder({ estado: 'invalido', motivo: 'moderacion' })

  const candidatos = candidatosDeLink(link, nombre).filter((c) => revisarLink(c).nivel === 'limpio')

  const admin = getServiceRoleClient()
  let vendedorId = null
  if (propio) {
    const { data: tienda, error: errorTienda } = await admin
      .from('vendedores').select('id').eq('usuario_id', user.id).is('cerrada_en', null).maybeSingle()
    if (errorTienda) {
      console.error('[tiendas/link/vendedor]', errorTienda.message)
      return responder({ error: 'No pudimos revisar el link.' }, 500)
    }
    vendedorId = tienda?.id ?? null
  }

  const { data, error } = await admin.rpc('rpc_consultar_link', {
    p_usuario: user.id,
    p_slug: link,
    p_vendedor_id: vendedorId,
    p_candidatos: candidatos,
  })
  if (error) {
    console.error('[tiendas/link]', error.message)
    return responder({ error: 'No pudimos revisar el link.' }, 500)
  }
  if (!data?.ok) {
    if (data?.motivo === 'limite') return responder({ error: 'limite' }, 429)
    return responder({ error: 'Iniciá sesión.' }, 401)
  }

  switch (data.estado) {
    case 'disponible':
      return responder({ estado: 'disponible' })
    case 'actual':
      return responder({ estado: propio ? 'actual' : 'disponible' })
    case 'en_uso':
      return responder({ estado: 'en_uso', sugerencias: (data.libres || []).slice(0, 3) })
    case 'no_disponible':
      return responder({ estado: 'no_disponible' })
    default:
      return responder({ estado: 'invalido', motivo: 'formato' })
  }
}
