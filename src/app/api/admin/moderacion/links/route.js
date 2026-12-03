// «Está bien» en la pestaña «Links» de /admin/moderacion. Solo admin.
//
//   POST { vendedorId, link }  -> { ok }
//     400 { error, motivo: 'cambio' }  la tienda ya tiene otro link (se
//                                       recarga la lista)
//
// La marca vale para esa tienda con ese link (privado.links_revisados, 070):
// si después cambia a otro link que también da aviso, vuelve a la lista.
// Queda en la bitácora ('link_revisado': quién, cuándo y qué link).

import { NextResponse } from 'next/server'
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin'

const MENSAJES = {
  cambio: 'La tienda ya cambió ese link. Recargá la lista.',
  no_existe: 'No encontramos la tienda.',
}

export async function POST(request) {
  const adminUser = await verificarAdmin()
  if (!adminUser) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })

  const cuerpo = await request.json().catch(() => null)
  const vendedorId = Number(cuerpo?.vendedorId)
  const link = typeof cuerpo?.link === 'string' ? cuerpo.link : ''
  if (!Number.isInteger(vendedorId) || vendedorId <= 0 || !link) {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
  }

  const { data, error } = await getServiceRoleClient().rpc('rpc_marcar_link_revisado', {
    p_vendedor_id: vendedorId,
    p_slug: link,
    p_admin: adminUser.id,
  })
  if (error || !data) {
    console.error('[admin-link-revisado]', vendedorId, error?.message || 'sin respuesta')
    return NextResponse.json({ error: 'No se pudo guardar. Probá de nuevo.' }, { status: 500 })
  }
  if (!data.ok) {
    return NextResponse.json({ error: MENSAJES[data.motivo] || 'No se pudo guardar.', motivo: data.motivo }, { status: 400 })
  }
  return NextResponse.json({ ok: true })
}
