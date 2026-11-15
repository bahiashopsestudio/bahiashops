// Manda un código de 4 números para confirmar el mail de contacto de la
// tienda (migración 056).
//
//   POST { email }  →  200 { ok: true, vence_en, reenviar_en }
//                      4xx { motivo, error, espera_segundos? }
//
// El código lo genera el servidor y viaja una sola vez a la base, que guarda
// solo el hash y aplica los topes (uno por minuto, 3 por hora y 5 por día por
// cuenta; 3 por día al mismo mail; 40 por día en total). Si el mail no sale,
// el código se descarta y no cuenta para los topes.
//
// La identidad sale de la sesión, nunca del pedido.

import { NextResponse } from 'next/server'
import { randomInt } from 'node:crypto'
import { createClient } from '@/lib/supabase/server'
import { getServiceRoleClient } from '@/lib/supabase/admin'
import { normalizarEmail, emailValido, mensajeDeCodigo, SEGUNDOS_PARA_REENVIAR } from '@/lib/emailContacto'
import { enviarMailCodigo } from '@/lib/mailsCodigo'

const respuesta = (motivo, status, datos = {}) =>
  NextResponse.json({ motivo, error: mensajeDeCodigo(motivo, datos), ...datos }, { status })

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
  if (!emailValido(email)) return respuesta('mail_invalido', 400)
  if (email === normalizarEmail(user.email)) return respuesta('mismo_de_cuenta', 400)

  const admin = getServiceRoleClient()
  const codigo = String(randomInt(0, 10000)).padStart(4, '0')

  const { data, error } = await admin.rpc('rpc_crear_codigo_email', {
    p_usuario_id: user.id, p_email: email, p_codigo: codigo,
  })
  if (error || !data) {
    console.error('Código de mail: no se pudo crear', user.id, error?.message || 'respuesta vacía')
    return respuesta('error', 500)
  }
  if (!data.ok) {
    const datos = data.espera_segundos ? { espera_segundos: data.espera_segundos } : {}
    return respuesta(data.motivo, data.motivo === 'mail_invalido' ? 400 : 429, datos)
  }

  const envio = await enviarMailCodigo({ para: email, codigo })
  if (!envio.ok) {
    console.error('Código de mail: no salió el mail', user.id, envio.motivo)
    const { error: errorDescarte } = await admin.rpc('rpc_descartar_codigo_email', { p_usuario_id: user.id })
    if (errorDescarte) console.error('Código de mail: no se pudo descartar', user.id, errorDescarte.message)
    return respuesta('envio', 502)
  }

  return NextResponse.json({
    ok: true,
    vence_en: data.vence_en,
    reenviar_en: new Date(Date.now() + SEGUNDOS_PARA_REENVIAR * 1000).toISOString(),
  })
}
