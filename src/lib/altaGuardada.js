// Lo completado en el alta de la tienda, guardado en el navegador
// (localStorage), por si la página se recarga: en el celular pasa seguido al
// ir a buscar el código del mail (migración 056).
//
// Va atado a la cuenta: si en ese navegador entra otra persona, no ve lo de la
// anterior. Vence a los 7 días. Se borra cuando la tienda se crea y al cerrar
// la sesión (está en CLAVES_DE_LA_PERSONA, datosDelNavegador.js). Nunca lanza:
// en modo privado o sin almacenamiento, simplemente no se guarda.
//
// El código del mail no se guarda nunca. BloqueEmailContacto recuerda aparte
// (CLAVE_CODIGO_EMAIL) a qué mail se mandó y cuándo vence, para volver a
// mostrar el campo del código.

export const CLAVE_ALTA = 'bahiashops_alta_tienda'
export const CLAVE_CODIGO_EMAIL = 'bahiashops_codigo_email'

const DURACION_MS = 7 * 24 * 60 * 60 * 1000

export function leerAltaGuardada(usuarioId) {
  if (!usuarioId) return null
  try {
    const g = JSON.parse(window.localStorage.getItem(CLAVE_ALTA) || 'null')
    if (!g || g.usuarioId !== usuarioId || !(g.guardadoEn > Date.now() - DURACION_MS)) return null
    return g.datos || null
  } catch {
    return null
  }
}

export function guardarAlta(usuarioId, datos) {
  if (!usuarioId) return
  try {
    window.localStorage.setItem(CLAVE_ALTA, JSON.stringify({ usuarioId, guardadoEn: Date.now(), datos }))
  } catch { /* sin almacenamiento */ }
}

export function borrarAltaGuardada() {
  try {
    window.localStorage.removeItem(CLAVE_ALTA)
    window.localStorage.removeItem(CLAVE_CODIGO_EMAIL)
  } catch { /* sin almacenamiento */ }
}
