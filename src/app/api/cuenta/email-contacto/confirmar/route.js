// Confirma el mail de contacto con el código que llegó (migración 056).
//
//   POST { email, codigo }  →  200 { ok: true }
//                              4xx { motivo, error, quedan? }
//
// La base cuenta los intentos (5 por código) aunque el código esté mal, y lo
// anula al quinto error o si venció. Confirmado, la cuenta puede guardar ese
// mail en su tienda durante las próximas 24 horas.
//
// La identidad sale de la sesión, nunca del pedido.

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getServiceRoleClient } from '@/lib/supabase/admin'
import { normalizarEmail, emailValido, mensajeDeCodigo } from '@/lib/emailContacto'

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

  const email = normalizarEmail(body?.email)
  const codigo = String(body?.codigo ?? '').replace(/\D/g, '')
  if (!emailValido(email)) {
    return NextResponse.json({ motivo: 'mail_invalido', error: mensajeDeCodigo('mail_invalido') }, { status: 400 })
  }
  if (codigo.length !== 4) {
    return NextResponse.json({ motivo: 'formato', error: 'El código tiene 4 números.' }, { status: 400 })
  }

  const { data, error } = await getServiceRoleClient().rpc('rpc_confirmar_codigo_email', {
    p_usuario_id: user.id, p_email: email, p_codigo: codigo,
  })
  if (error || !data) {
    console.error('Código de mail: no se pudo confirmar', user.id, error?.message || 'respuesta vacía')
    return NextResponse.json({ error: mensajeDeCodigo('error') }, { status: 500 })
  }
  if (!data.ok) {
    const datos = data.quedan !== undefined ? { quedan: data.quedan } : {}
    return NextResponse.json({ motivo: data.motivo, error: mensajeDeCodigo(data.motivo, datos), ...datos }, { status: 400 })
  }

  return NextResponse.json({ ok: true })
}
