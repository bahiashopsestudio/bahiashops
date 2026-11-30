// El mail que se manda cuando una persona elimina su cuenta.
//
// Con la plantilla común (mailBase.js), igual que los de pedido. El armado es
// una función pura; el envío va aparte y nunca lanza: la cuenta ya está
// eliminada y un mail que falla no puede deshacerlo.

import {
  GRIS, BORDE, FUENTE_TEXTO,
  escapar, plantilla, tituloImagen, parrafo, enviarPorResend,
} from '@/lib/mailBase'

// El texto de un error sin ninguna dirección de mail: lo que devuelve Resend
// (o un fallo de red) puede traer la dirección, y el log no es lugar para ella.
function sinMails(texto) {
  return String(texto ?? '').replace(/[^\s"'<>(),;]+@[^\s"'<>(),;]+/g, '[mail]')
}

// tienda: el nombre de la tienda que tenía (se cerró con la cuenta), o null.
// Desde la 058 la cuenta se cierra y sus datos se conservan: el mail no
// promete borrarlos.
export function armarMailCuentaEliminada({ nombre, tienda = null } = {}) {
  const asunto = 'Eliminamos tu cuenta de Bahía Shops'
  const quien = String(nombre ?? '').trim()
  const saludo = quien ? `Hola ${quien}:` : 'Hola:'
  const nombreTienda = String(tienda ?? '').trim()

  const parrafos = [
    `${saludo} como pediste, eliminamos tu cuenta de Bahía Shops: dejó de existir en el sitio y no se puede volver a usar.`,
    'Tus datos se conservan en privado solo como respaldo ante un reclamo o un problema, y no se usan para ningún otro fin.',
    ...(nombreTienda ? [`Tu tienda ${nombreTienda} fue cerrada permanentemente.`] : []),
    'Si tenías compras, siguen registradas y las tiendas ya no ven tus datos. Tus pagos quedan registrados en tu cuenta de Mercado Pago, como siempre.',
    'Si querés volver, podés registrarte de nuevo con este mail.',
    'Si no fuiste vos quien lo pidió, respondé este mail.',
  ]
  const pie = 'Es el último mail que te mandamos. Bahía Shops · Bahía Blanca, Argentina.'

  const cuerpo = [
    tituloImagen('titulo-cuenta-eliminada.png', 'Tu cuenta fue eliminada'),
    ...parrafos.map((texto) => parrafo(escapar(texto))),
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:28px 0 0;"><tr><td style="border-top:1px solid ${BORDE};padding:16px 0 0;font-family:${FUENTE_TEXTO};font-size:12px;font-weight:300;line-height:1.6;color:${GRIS};">${escapar(pie)}</td></tr></table>`,
  ].join('\n')

  const texto = ['Tu cuenta fue eliminada', ...parrafos, pie].join('\n\n')

  return { asunto, html: plantilla({ asunto, cuerpo }), texto }
}

// Manda el mail a cada dirección, sin repetir (ni distinguir mayúsculas).
// Devuelve cuántos salieron y cuántos no. Cada falla se registra con el id del
// usuario y NUNCA con la dirección: la cuenta ya no existe y el log no es lugar
// para guardarla.
export async function enviarMailCuentaEliminada({ emails, nombre, tienda = null, usuarioId = 'sin id' }) {
  const direcciones = [...new Set((emails || []).map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))]
  const resultado = { enviados: 0, fallidos: 0 }
  const etiqueta = `Mail de cuenta eliminada (usuario ${usuarioId})`

  if (direcciones.length === 0) {
    console.error(`${etiqueta} no enviado: no había ninguna dirección.`)
    return resultado
  }
  if (!process.env.RESEND_API_KEY) {
    console.error(`${etiqueta} no enviado: RESEND_API_KEY no configurada.`)
    return { enviados: 0, fallidos: direcciones.length }
  }

  let mail
  try {
    mail = armarMailCuentaEliminada({ nombre, tienda })
  } catch (err) {
    console.error(`${etiqueta} no enviado: no se pudo armar —`, sinMails(err?.message || err))
    return { enviados: 0, fallidos: direcciones.length }
  }

  for (const para of direcciones) {
    try {
      const r = await enviarPorResend({ para, mail })
      if (r.ok) resultado.enviados++
      else { resultado.fallidos++; console.error(`${etiqueta} falló: ${sinMails(r.motivo)}`) }
    } catch (err) {
      resultado.fallidos++
      console.error(`${etiqueta} falló —`, sinMails(err?.message || err))
    }
  }

  if (resultado.fallidos === 0) console.log(`${etiqueta}: enviado a ${resultado.enviados} dirección(es).`)
  return resultado
}
