// A qué mail le escribe Bahía Shops a una tienda.
//
// Si la tienda cargó un mail de contacto («Usar otro email» en el alta o en
// Mis datos) y lo confirmó con el código (migración 056), todos sus avisos
// van ahí: ventas, pausa, planes, suscripción,
// Mercado Pago, revisión y bloqueo. Suele pasar cuando alguien entró con su
// mail personal y quiere recibir lo de la tienda en el de la tienda. Si no lo
// cargó o no está confirmado, van al mail de la cuenta.
//
// Una cuenta eliminada no recibe nada (su mail es de mentira, .invalid).
//
// Los avisos de seguridad de Mercado Pago (se conectó, cambió o se
// desconectó la cuenta de cobro) van a los dos mails: si alguien con la
// sesión de la tienda cambió el mail de contacto, el dueño se entera igual
// en el de su cuenta.

const RE_MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function mailUsable(mail) {
  const limpio = typeof mail === 'string' ? mail.trim() : ''
  return RE_MAIL.test(limpio) && !/\.invalid$/i.test(limpio) ? limpio : null
}

// cuenta: { email, cerrada_en } de usuarios (el dueño). emailContacto y
// confirmado (email_contacto_confirmado_en): los de vendedores. Devuelve el
// mail o null.
export function mailDeLaTienda({ emailContacto, confirmado, cuenta }) {
  if (!cuenta || cuenta.cerrada_en) return null
  return (confirmado ? mailUsable(emailContacto) : null) || mailUsable(cuenta.email)
}

// Para los avisos de seguridad: el de la cuenta y el de contacto (si está
// confirmado), sin repetir. emailCuenta puede venir de la sesión. Devuelve
// una lista (puede ser vacía).
export function mailsDeSeguridad({ emailContacto, confirmado, emailCuenta }) {
  const mails = []
  for (const mail of [mailUsable(emailCuenta), confirmado ? mailUsable(emailContacto) : null]) {
    if (mail && !mails.some((m) => m.toLowerCase() === mail.toLowerCase())) mails.push(mail)
  }
  return mails
}

// Lee lo necesario y devuelve el mail de la tienda (o null). 'admin' es el
// cliente de service_role.
export async function leerMailDeLaTienda(admin, vendedorId) {
  const { data: tienda, error } = await admin
    .from('vendedores')
    .select('usuario_id, email_contacto, email_contacto_confirmado_en')
    .eq('id', vendedorId)
    .maybeSingle()
  if (error || !tienda) {
    if (error) console.error('Mail de la tienda: no se pudo leer la tienda', vendedorId, error.message)
    return null
  }
  const { data: cuenta, error: errorCuenta } = await admin
    .from('usuarios')
    .select('email, cerrada_en')
    .eq('id', tienda.usuario_id)
    .maybeSingle()
  if (errorCuenta) console.error('Mail de la tienda: no se pudo leer la cuenta', vendedorId, errorCuenta.message)
  return mailDeLaTienda({ emailContacto: tienda.email_contacto, confirmado: tienda.email_contacto_confirmado_en, cuenta })
}

// Los destinatarios de un aviso de seguridad: el mail de la cuenta (el de la
// sesión) y el de contacto de la tienda. null si no queda ninguno. Si no se
// puede leer el de contacto, va igual al de la cuenta.
export async function mailsDeSeguridadDeTienda(admin, vendedorId, emailCuenta) {
  const { data, error } = await admin.from('vendedores').select('email_contacto, email_contacto_confirmado_en').eq('id', vendedorId).maybeSingle()
  if (error) console.error('Mail de la tienda: no se pudo leer el mail de contacto', vendedorId, error.message)
  const mails = mailsDeSeguridad({ emailContacto: data?.email_contacto, confirmado: data?.email_contacto_confirmado_en, emailCuenta })
  return mails.length > 0 ? mails : null
}
