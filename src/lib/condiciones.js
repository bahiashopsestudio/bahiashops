// La aceptación de los Términos y la Política de Privacidad, del lado del
// servidor (migración 054). Las versiones salen de src/legal/versiones.js.
//
// Solo con el cliente de service_role: nadie escribe aceptaciones_condiciones
// directo, ni siquiera service_role; se registra por rpc_registrar_aceptacion,
// que pone la hora de la base.

import { VERSION_VIGENTE } from '@/legal/versiones'

// Desde dónde se acepta. 'panel' queda en la base para cuando haya que pedir
// una versión nueva a quien ya tiene cuenta.
export const ORIGENES = ['bienvenida', 'checkout', 'alta_tienda']

export const MENSAJE_VERSION_VIEJA = 'Los términos cambiaron mientras tenías la página abierta. Recargala para ver los nuevos.'
export const MENSAJE_FALTAN_CONDICIONES = 'Para seguir, aceptá los Términos y condiciones y la Política de privacidad.'

// ¿La versión que vio la persona es la vigente?
export function esLaVigente(version) {
  return version === VERSION_VIGENTE
}

// Registra que la cuenta aceptó la versión vigente. Devuelve { ok: true } o
// { ok: false, motivo: 'cuenta_cerrada' | 'version_vieja' | 'error' }.
export async function registrarAceptacion(admin, usuarioId, origen) {
  if (!ORIGENES.includes(origen)) return { ok: false, motivo: 'error' }
  const { data, error } = await admin.rpc('rpc_registrar_aceptacion', {
    p_usuario_id: usuarioId,
    p_version: VERSION_VIGENTE,
    p_origen: origen,
  })
  if (error || !data?.ok) {
    const mensaje = error?.message || 'respuesta vacía'
    console.error(`Aceptación de condiciones (${origen}) de ${usuarioId}: no se registró —`, mensaje)
    if (mensaje.includes('cuenta_cerrada')) return { ok: false, motivo: 'cuenta_cerrada' }
    if (mensaje.includes('version_vieja')) return { ok: false, motivo: 'version_vieja' }
    return { ok: false, motivo: 'error' }
  }
  return { ok: true }
}

// ¿La cuenta aceptó la versión vigente? { ok: true, acepto } o { ok: false }
// si no se pudo leer (quien llama decide: el checkout no crea el pedido).
export async function aceptoLaVigente(admin, usuarioId) {
  const { data, error } = await admin
    .from('aceptaciones_condiciones')
    .select('id')
    .eq('usuario_id', usuarioId)
    .eq('version', VERSION_VIGENTE)
    .limit(1)
  if (error) {
    console.error('No se pudo leer la aceptación de condiciones', usuarioId, error.message)
    return { ok: false }
  }
  return { ok: true, acepto: (data || []).length > 0 }
}
