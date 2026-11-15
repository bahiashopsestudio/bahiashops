// ¿Este mail ya está confirmado para esta cuenta? (migración 056)
//
//   GET /api/cuenta/email-contacto?email=...  →  { confirmado: true | false }
//
// Confirmado quiere decir: la cuenta lo confirmó con un código en las últimas
// 24 horas (lo que la base pide para guardarlo), o es el mail de contacto ya
// confirmado de su tienda. Lo usa el bloque del mail al cargar la pantalla
// (por ejemplo, después de una recarga en el celular).
//
// La identidad sale de la sesión, nunca del pedido.

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getServiceRoleClient } from '@/lib/supabase/admin'
import { normalizarEmail, emailValido } from '@/lib/emailContacto'

export async function GET(request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 })

  const email = normalizarEmail(new URL(request.url).searchParams.get('email'))
  if (!emailValido(email)) return NextResponse.json({ confirmado: false })

  const admin = getServiceRoleClient()
  const hace24 = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  const [codigos, tienda] = await Promise.all([
    admin.from('codigos_email_contacto').select('id')
      .eq('usuario_id', user.id).eq('email', email).gt('confirmado_en', hace24).limit(1),
    admin.from('vendedores').select('email_contacto, email_contacto_confirmado_en')
      .eq('usuario_id', user.id).maybeSingle(),
  ])
  if (codigos.error || tienda.error) {
    console.error('Mail de contacto: no se pudo consultar si está confirmado', user.id, (codigos.error || tienda.error).message)
    return NextResponse.json({ error: 'No pudimos revisar el mail.' }, { status: 500 })
  }

  const deLaTienda = tienda.data
    && normalizarEmail(tienda.data.email_contacto) === email
    && !!tienda.data.email_contacto_confirmado_en
  return NextResponse.json({ confirmado: (codigos.data || []).length > 0 || deLaTienda })
}
