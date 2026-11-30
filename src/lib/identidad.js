// DNI y CUIT (migración 064): formato, dígito verificador y cómo se muestran.
//
// Las mismas reglas que privado.dni_valido y privado.cuit_valido en la base:
// acá sirven para avisar mientras se escribe; la base vuelve a verificar.
// Funciones puras: no leen ni escriben nada.

const PREFIJOS_CUIT = ['20', '23', '24', '27', '30', '33', '34']
const PREFIJOS_PERSONA = ['20', '23', '24', '27']
const PESOS_CUIT = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]

export const soloNumeros = (valor) => String(valor ?? '').replace(/\D/g, '')

// "12.345.678" -> "12345678". 7 u 8 números, desde 1.000.000.
export function dniValido(valor) {
  const dni = soloNumeros(valor)
  return /^\d{7,8}$/.test(dni) && Number(dni) >= 1000000
}

export function cuitValido(valor) {
  const cuit = soloNumeros(valor)
  if (!/^\d{11}$/.test(cuit) || !PREFIJOS_CUIT.includes(cuit.slice(0, 2))) return false
  const suma = PESOS_CUIT.reduce((s, peso, i) => s + Number(cuit[i]) * peso, 0)
  let dv = 11 - (suma % 11)
  if (dv === 11) dv = 0
  if (dv === 10) return false
  return dv === Number(cuit[10])
}

// Un CUIT de persona (20, 23, 24, 27) lleva el DNI en el medio. Si no
// coincide con el DNI de la cuenta se avisa, sin frenar: puede ser el de otra
// persona o el de una empresa.
export function cuitNoCoincideConDni(cuit, dni) {
  const c = soloNumeros(cuit)
  const d = soloNumeros(dni)
  if (!cuitValido(c) || !dniValido(d) || !PREFIJOS_PERSONA.includes(c.slice(0, 2))) return false
  return Number(c.slice(2, 10)) !== Number(d)
}

// Lo que se muestra de un dato guardado: solo los últimos tres números.
export function dniEnmascarado(dni) {
  const d = soloNumeros(dni)
  return d ? `••.•••.${d.slice(-3)}` : null
}

export function cuitEnmascarado(cuit) {
  const c = soloNumeros(cuit)
  return c.length === 11 ? `${c.slice(0, 2)}-•••••${c.slice(7, 10)}-${c[10]}` : null
}

// Los motivos de privado.guardar_dni / guardar_cuit, para la pantalla.
export const MENSAJES_DNI = {
  invalido: 'Revisá tu DNI: son 7 u 8 números, sin puntos.',
  en_uso: 'Ese DNI ya está en otra cuenta. Si es tuyo, escribinos a hola@bahiashops.com.ar.',
  ya_cargado: 'Tu cuenta ya tiene otro DNI. Para cambiarlo, escribinos a hola@bahiashops.com.ar.',
  cuenta_cerrada: 'Esta cuenta fue eliminada.',
}

export const MENSAJES_CUIT = {
  invalido: 'Revisá tu CUIT: son 11 números y el último tiene que coincidir (es el dígito verificador).',
  en_uso: 'Ese CUIT ya está en otra tienda. Si es tuyo, escribinos a hola@bahiashops.com.ar.',
  ya_cargado: 'Tu tienda ya tiene otro CUIT. Para cambiarlo, escribinos a hola@bahiashops.com.ar.',
  cuenta_cerrada: 'Esta cuenta fue eliminada.',
  no_existe: 'No encontramos tu tienda.',
  // A nombre de quién está (067).
  no_coincide_dni: 'Ese CUIT no coincide con tu DNI. Si es de una empresa o de otra persona, elegí esa opción.',
  titular_empresa: 'Ese es un CUIT de empresa: elegí «De una empresa o de otra persona» y escribí la razón social.',
  falta_titular: 'Escribí la razón social de la empresa o el nombre de quien es titular del CUIT.',
}

// ¿Es un CUIT de empresa (30, 33, 34)? Un CUIT así no puede estar «a mi nombre».
export const esCuitDeEmpresa = (cuit) => ['30', '33', '34'].includes(soloNumeros(cuit).slice(0, 2))
