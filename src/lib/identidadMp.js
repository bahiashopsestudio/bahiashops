// El titular de la cuenta de Mercado Pago contra el CUIT de la tienda (067).
//
// Funciones puras: no leen ni escriben nada. Las usan el callback de la
// conexión con Mercado Pago y el script que compara las tiendas ya conectadas.
//
// Qué trae GET /users/me (comprobado con una cuenta real, 30/11):
//   identification: { type: 'DNI' | 'CUIT' | 'CUIL' | …, number: '…' }  completo
//   company: { identification, corporate_name, … }  vacío en una cuenta
//            personal; en una de empresa, el CUIT y la razón social.
// Del resto de la respuesta (mail, nombre, teléfono…) no se lee nada.

import { soloNumeros, cuitValido, dniValido } from '@/lib/identidad'

const PREFIJOS_PERSONA = ['20', '23', '24', '27']

const texto = (v, max) => {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''
  return t ? t.slice(0, max) : null
}

// El documento que informa Mercado Pago, o todo en null si no viene.
export function documentoDeMp(datos) {
  const ident = datos && typeof datos.identification === 'object' ? datos.identification : null
  const empresa = datos && typeof datos.company === 'object' ? datos.company : null
  const numero = soloNumeros(ident?.number)
  const empresaCuit = soloNumeros(empresa?.identification)
  return {
    doc_tipo: texto(ident?.type, 20)?.toUpperCase() || null,
    doc_numero: numero || null,
    empresa_cuit: empresaCuit || null,
    empresa_razon_social: texto(empresa?.corporate_name, 160),
  }
}

// 'coincide' | 'no_coincide' | 'sin_cuit' | 'sin_datos'
//
// Coincide si alguno de los documentos de Mercado Pago es el CUIT de la
// tienda, o si es un DNI y el CUIT de la tienda es de persona y lo lleva en
// el medio.
export function compararConCuit(documento, cuitTienda) {
  const cuit = soloNumeros(cuitTienda)
  if (!cuitValido(cuit)) return 'sin_cuit'

  const numeros = [documento?.doc_numero, documento?.empresa_cuit].map(soloNumeros).filter(Boolean)
  if (numeros.length === 0) return 'sin_datos'

  for (const n of numeros) {
    if (n === cuit) return 'coincide'
    if (dniValido(n) && PREFIJOS_PERSONA.includes(cuit.slice(0, 2)) && Number(cuit.slice(2, 10)) === Number(n)) {
      return 'coincide'
    }
  }
  return 'no_coincide'
}

// La fila del historial (vendedores_cuentas_mp), sin vendedor_id ni origen.
export function filaDeCuentaMp({ datosUsersMe, mpUserId, nickname, cuitTienda }) {
  const documento = documentoDeMp(datosUsersMe)
  return {
    mp_user_id: mpUserId ? String(mpUserId) : null,
    mp_nickname: nickname || null,
    ...documento,
    cuit_tienda: soloNumeros(cuitTienda) || null,
    comparacion: datosUsersMe ? compararConCuit(documento, cuitTienda) : (cuitValido(soloNumeros(cuitTienda)) ? 'sin_datos' : 'sin_cuit'),
  }
}
