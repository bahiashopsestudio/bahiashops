// Confirmar el mail de contacto de una tienda con un código de 4 números
// (migración 056). Lo comparten las rutas de /api/cuenta/email-contacto y el
// bloque de la pantalla (BloqueEmailContacto): cómo se limpia el mail y qué
// se le dice a la persona en cada caso.

const RE_MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const SEGUNDOS_PARA_REENVIAR = 60
export const MINUTOS_DE_VALIDEZ = 15

// Como lo guarda la base: en minúsculas y sin espacios. '' si está vacío.
export function normalizarEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

export function emailValido(email) {
  const limpio = normalizarEmail(email)
  return limpio.length <= 254 && RE_MAIL.test(limpio)
}

// El texto para cada respuesta de la base o de las rutas. datos: lo que vino
// con la respuesta (espera_segundos, quedan).
export function mensajeDeCodigo(motivo, datos = {}) {
  switch (motivo) {
    case 'mail_invalido':
      return 'Revisá el mail: no parece válido.'
    case 'mismo_de_cuenta':
      return 'Ese es el mail de tu cuenta: no hace falta confirmarlo. Tocá «Usar el mail de mi cuenta».'
    case 'espera': {
      const s = Math.max(1, Number(datos.espera_segundos) || SEGUNDOS_PARA_REENVIAR)
      return `Esperá ${s} ${s === 1 ? 'segundo' : 'segundos'} para pedir otro código.`
    }
    case 'tope_hora':
      return 'Ya pediste 3 códigos en la última hora. Probá de nuevo más tarde o usá el mail de tu cuenta.'
    case 'tope_dia':
      return 'Llegaste al máximo de códigos por hoy. Probá mañana o usá el mail de tu cuenta.'
    case 'tope_destino':
      return 'Ese mail ya recibió varios códigos hoy. Probá mañana o usá el mail de tu cuenta.'
    case 'tope_global':
      return 'Ahora no podemos mandar códigos. Probá más tarde o usá el mail de tu cuenta.'
    case 'envio':
      return 'No pudimos mandar el código. Probá de nuevo en un rato o usá el mail de tu cuenta.'
    case 'sin_codigo':
      return 'Pedí un código nuevo.'
    case 'vencido':
      return 'El código venció. Pedí uno nuevo.'
    case 'agotado':
      return 'Te equivocaste 5 veces y el código dejó de servir. Pedí uno nuevo.'
    case 'incorrecto': {
      const n = Number(datos.quedan) || 0
      return `Código incorrecto. ${n === 1 ? 'Te queda 1 intento.' : `Te quedan ${n} intentos.`}`
    }
    default:
      return 'Algo salió mal. Probá de nuevo en un rato.'
  }
}
