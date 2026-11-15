// El mail con el código de 4 números para confirmar el mail de contacto de
// una tienda (migración 056). Con la plantilla común (mailBase.js), igual que
// los de cuenta y de pedido.
//
// El código va también en el asunto: así se ve en la notificación del celular
// sin abrir el mail. No muestra datos de la tienda: quien lo recibe puede no
// tener nada que ver.

import {
  GRIS, BORDE, TEXTO, FUENTE_TEXTO, FUENTE_UI,
  escapar, plantilla, tituloImagen, parrafo, enviarPorResend,
} from '@/lib/mailBase'
import { REMITENTE_NO_REPLY } from '@/lib/contacto'

export function armarMailCodigo({ codigo }) {
  const limpio = String(codigo ?? '').replace(/\D/g, '').slice(0, 4)
  const asunto = `Tu código de Bahía Shops: ${limpio}`
  const intro = 'Alguien quiere usar este mail para recibir las ventas y los avisos de una tienda en Bahía Shops. Este es el código para confirmarlo:'
  const vence = 'Vence en 15 minutos.'
  const aviso = 'Si no fuiste vos, ignorá este mail: no te va a llegar nada más.'

  const cuerpo = [
    tituloImagen('titulo-confirmar-email.png', 'Confirmá este mail'),
    parrafo(escapar(intro)),
    // El código grande y centrado, en un recuadro blanco: el fondo del mail ya
    // es el beige del sitio.
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 20px;"><tr><td align="center" bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid ${BORDE};border-radius:8px;padding:16px;font-family:${FUENTE_UI};font-size:36px;font-weight:600;line-height:1.2;letter-spacing:0.3em;color:${TEXTO};">${escapar(limpio)}</td></tr></table>`,
    parrafo(escapar(vence)),
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:28px 0 0;"><tr><td style="border-top:1px solid ${BORDE};padding:16px 0 0;font-family:${FUENTE_TEXTO};font-size:12px;font-weight:300;line-height:1.6;color:${GRIS};">${escapar(aviso)}</td></tr></table>`,
  ].join('\n')

  const texto = ['Confirmá este mail', intro, limpio, vence, aviso].join('\n\n')

  return { asunto, html: plantilla({ asunto, cuerpo }), texto }
}

// Manda el código. Nunca lanza. { ok: true } o { ok: false, motivo }. El
// motivo nunca lleva la dirección (es de alguien que puede no ser cliente).
export async function enviarMailCodigo({ para, codigo }) {
  if (!process.env.RESEND_API_KEY) return { ok: false, motivo: 'RESEND_API_KEY no configurada' }
  try {
    const r = await enviarPorResend({ para, mail: armarMailCodigo({ codigo }), desde: REMITENTE_NO_REPLY })
    if (r.ok) return { ok: true }
    return { ok: false, motivo: String(r.motivo || '').replace(/[^\s"'<>(),;]+@[^\s"'<>(),;]+/g, '[mail]') }
  } catch (err) {
    return { ok: false, motivo: String(err?.message || err).replace(/[^\s"'<>(),;]+@[^\s"'<>(),;]+/g, '[mail]') }
  }
}
