// Registra que la cuenta aceptó los Términos y la Política de Privacidad
// vigentes, desde la red de seguridad: el paso 1 del checkout y el paso 0 del
// alta. (La bienvenida acepta por /api/cuenta/apodo, junto con el apodo.)
//
// La identidad sale de la sesión, nunca del body. El navegador manda la
// versión que mostró: si no es la vigente (una pestaña vieja), no se registra
// nada y se pide recargar. La hora la pone la base.

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getServiceRoleClient } from '@/lib/supabase/admin'
import { esLaVigente, registrarAceptacion, MENSAJE_VERSION_VIEJA } from '@/lib/condiciones'

const ORIGENES_RED = ['checkout', 'alta_tienda']

export async function POST(request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 })

  let body
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'No pudimos leer los datos.' }, { status: 400 })
  }

  if (!ORIGENES_RED.includes(body?.origen)) {
    return NextResponse.json({ error: 'No pudimos guardar tu aceptación.' }, { status: 400 })
  }
  if (!esLaVigente(body?.version)) {
    return NextResponse.json({ codigo: 'version_vieja', error: MENSAJE_VERSION_VIEJA }, { status: 409 })
  }

  const resultado = await registrarAceptacion(getServiceRoleClient(), user.id, body.origen)
  if (!resultado.ok) {
    if (resultado.motivo === 'version_vieja') {
      return NextResponse.json({ codigo: 'version_vieja', error: MENSAJE_VERSION_VIEJA }, { status: 409 })
    }
    return NextResponse.json({ error: 'No pudimos guardar tu aceptación. Probá de nuevo.' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
