// El registro de acciones del admin (068): privado.acciones_admin, por
// rpc_registrar_accion_admin (solo service_role).
//
// Lo usan las rutas del admin que hacen algo que la base no anota sola
// (eliminar una cuenta, quitar un plan especial, descartar un interesado,
// revisar un titular). Marcar/desmarcar y borrar tiendas de prueba, y cambiar
// DNI o CUIT, se anotan dentro de la misma transacción de la base.
//
// A mejor esfuerzo: nunca lanza. Si no se puede anotar, queda en el log.

export async function registrarAccionAdmin(admin, { adminId, accion, objetoTipo, objetoId, detalle = {} }) {
  try {
    const { error } = await admin.rpc('rpc_registrar_accion_admin', {
      p_admin_id: adminId,
      p_accion: accion,
      p_objeto_tipo: objetoTipo,
      p_objeto_id: objetoId === undefined || objetoId === null ? null : String(objetoId),
      p_detalle: detalle,
    })
    if (error) console.error(`Registro del admin: no se pudo anotar ${accion} (${objetoTipo} ${objetoId})`, error.message)
  } catch (err) {
    console.error(`Registro del admin: no se pudo anotar ${accion} (${objetoTipo} ${objetoId})`, err?.message || err)
  }
}
