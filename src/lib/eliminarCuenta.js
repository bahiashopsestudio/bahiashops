// Eliminar una cuenta (derecho de supresión, Ley 25.326).
//
// La lógica que comparten las dos puertas: la persona (/api/cuenta/cerrar) y
// el admin (/api/admin/cuentas). Todo corre en el servidor con service_role.
//
// Qué hace cada parte:
//   · La base decide y cierra: rpc_evaluar_eliminar_cuenta (solo lee) y
//     rpc_cerrar_cuenta (todo o nada, en una transacción). Migraciones 016,
//     031 y 058. Desde la 058 no se borra nada: la cuenta se cierra (no se ve,
//     no puede entrar) y sus datos se conservan. Si la persona tiene una
//     tienda pausada, se cierra en la misma transacción, con sus archivos de
//     Storage intactos.
//
// Ya no se le pregunta nada a MercadoPago (antes se buscaban pagos de los
// pedidos "abandonados" y se vencían sus links): los links vencen solos, y un
// pago que llegue sobre un pedido cancelado no lo revive (el webhook avisa
// adentro). La base cancela los pendientes directamente.

import { cancelarSuscripcionesVivas } from '@/lib/suscripcionesServidor'
import { rehacerHome } from '@/lib/rehacerHome'

// Si la suscripción al plan no se puede cancelar en Mercado Pago, no se
// elimina nada (la base también lo frena: BS423, migración 048).
export const MENSAJE_SUSCRIPCION = 'No pudimos cancelar tu suscripción al plan. Probá de nuevo en un rato.'

export const PALABRA_CONFIRMACION = 'ELIMINAR'

// El orden en que la pantalla muestra los impedimentos.
const ORDEN_MOTIVOS = ['TIENDA_ACTIVA', 'VENTA_EN_CURSO', 'PEDIDO_ACTIVO', 'PAGO_EN_CURSO', 'ES_ADMIN']

export function confirmacionValida(texto) {
  return typeof texto === 'string' && texto.trim().toUpperCase() === PALABRA_CONFIRMACION
}

function ordenarMotivos(motivos) {
  return [...new Set(motivos)].sort((a, b) => {
    const ia = ORDEN_MOTIVOS.indexOf(a)
    const ib = ORDEN_MOTIVOS.indexOf(b)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
}

const textoTienda = (nombre) => (String(nombre ?? '').trim() || 'la tienda')

// ¿Se puede eliminar esta cuenta, y si no, por qué?
//
// Devuelve { ok: true, existe, cerrada, puede, motivos, numeros, apodo,
//            tiene_pedidos, tienda, pedidos, pagos }
//      o { ok: false, error: 'error' }.
//
//   motivos   en el orden en que se muestran (ver ORDEN_MOTIVOS)
//   numeros   cuántos hay de cada cosa (para el admin)
//   tienda    { nombre, estado: 'activa' | 'pausada' } si tiene una sin
//             cerrar, si no null
//   pedidos   los pedidos en camino: [{ id, tienda }] — nada más
//   pagos     los pedidos con un pago en proceso: [{ id, tienda }] — nada más
export async function evaluarCuenta(admin, userId) {
  const { data, error } = await admin.rpc('rpc_evaluar_eliminar_cuenta', { p_id: userId })
  if (error || !data || typeof data !== 'object') {
    console.error('Eliminar cuenta: no se pudo evaluar —', error?.message || 'respuesta vacía')
    return { ok: false, error: 'error' }
  }
  if (!data.existe) return { ok: true, existe: false, cerrada: false, puede: false, motivos: [] }
  if (data.cerrada) return { ok: true, existe: true, cerrada: true, puede: false, motivos: [] }

  // ── Los datos que la pantalla muestra de cada impedimento ──
  const ESTADOS_TERMINADOS = '(pendiente,rechazado,cancelado,despachado,reembolsado)'
  const { data: enCamino, error: errorCamino } = await admin
    .from('pedidos').select('id, vendedor_nombre')
    .eq('comprador_id', userId).not('estado', 'in', ESTADOS_TERMINADOS).order('id')
  const { data: conPago, error: errorPagos } = await admin
    .from('pedidos').select('id, vendedor_nombre, mp_payment_id')
    .eq('comprador_id', userId).eq('estado', 'pendiente').not('mp_payment_id', 'is', null).order('id')
  if (errorCamino || errorPagos) {
    console.error('Eliminar cuenta: no se pudieron leer los pedidos —', (errorCamino || errorPagos).message)
    return { ok: false, error: 'error' }
  }

  const pagos = (conPago || [])
    .filter((p) => !['', 'null', 'undefined'].includes(String(p.mp_payment_id ?? '').trim()))
    .map((p) => ({ id: p.id, tienda: textoTienda(p.vendedor_nombre) }))

  const { data: cuenta, error: errorCuenta } = await admin.from('usuarios').select('nombre_usuario').eq('id', userId).maybeSingle()
  if (errorCuenta) console.error('[eliminar-cuenta/usuarios]', errorCuenta.message)

  const motivos = ordenarMotivos(data.motivos || [])
  const tienda = data.tienda && typeof data.tienda === 'object'
    ? { nombre: textoTienda(data.tienda.nombre), estado: data.tienda.estado === 'pausada' ? 'pausada' : 'activa' }
    : null

  return {
    ok: true,
    existe: true,
    cerrada: false,
    puede: motivos.length === 0,
    motivos,
    numeros: {
      tiendas: data.tiendas || 0,
      ventas_tienda_en_curso: data.ventas_tienda_en_curso || 0,
      pedidos_activos: data.pedidos_activos || 0,
      pagos_en_curso: Math.max(data.pagos_en_curso || 0, pagos.length),
    },
    apodo: cuenta?.nombre_usuario || null,
    tiene_pedidos: (data.pedidos_total || 0) > 0,
    tienda,
    pedidos: (enCamino || []).map((p) => ({ id: p.id, tienda: textoTienda(p.vendedor_nombre) })),
    pagos,
  }
}

// Elimina la cuenta. La base repite todas las verificaciones adentro de la
// transacción: lo que dijo el precheck pudo cambiar.
//
// Devuelve { ok: true, resultado: 'cerrada' | 'ya_cerrada', emails, nombre, tienda }
//      o { ok: false, status, error?, evaluacion? }:
//   409 + evaluacion: algo lo impide (la pantalla muestra los motivos)
//   500: error inesperado
//
// tienda: { id, nombre, accion: 'cerrada' } si tenía una (el nombre, para el
// mail), o null.
export async function eliminarCuenta(admin, userId) {
  // La suscripción al plan de su tienda (048) se cancela primero en Mercado
  // Pago, y solo si la base va a dejar eliminar la cuenta: si algo lo impide,
  // la suscripción sigue. Con { mensaje } la pantalla dice qué pasó.
  const previa = (await admin.rpc('rpc_evaluar_eliminar_cuenta', { p_id: userId })) || {}
  if (!previa.error && previa.data?.existe && !previa.data?.cerrada && (previa.data.motivos || []).length === 0) {
    const { data: tiendas, error: errorTiendas } = await admin.from('vendedores').select('id').eq('usuario_id', userId)
    if (errorTiendas) {
      console.error('Eliminar cuenta: no se pudieron leer sus tiendas —', errorTiendas.message)
      return { ok: false, status: 500, error: 'error' }
    }
    for (const tienda of tiendas || []) {
      if (!(await cancelarSuscripcionesVivas(admin, tienda.id)).ok) {
        console.error(`Eliminar cuenta ${userId}: no se pudo cancelar la suscripción de la tienda ${tienda.id}; no se elimina.`)
        return { ok: false, status: 500, error: 'suscripcion', mensaje: MENSAJE_SUSCRIPCION }
      }
    }
  }

  const { data, error } = await admin.rpc('rpc_cerrar_cuenta', { p_id: userId })
  if (error || !data || typeof data !== 'object') {
    console.error('Eliminar cuenta: la transacción falló —', error?.message || 'respuesta vacía')
    return { ok: false, status: 500, error: 'error' }
  }

  if (data.ok === false) {
    if ((data.motivos || []).includes('SIN_PERFIL')) {
      console.error('Eliminar cuenta: la cuenta de auth no tiene perfil en usuarios', userId)
      return { ok: false, status: 500, error: 'error' }
    }
    // Algo lo impide: se vuelve a evaluar para mostrar los motivos con sus datos.
    const evaluacion = await evaluarCuenta(admin, userId)
    if (evaluacion.ok && !evaluacion.puede) return { ok: false, status: 409, evaluacion }
    return { ok: false, status: 409, evaluacion: { ok: true, motivos: ordenarMotivos(data.motivos || []), pedidos: [], pagos: [], tienda: null } }
  }

  const tienda = data.tienda && typeof data.tienda === 'object' ? data.tienda : null

  console.log(`Eliminar cuenta ${userId}: ${data.resultado}${tienda ? ` (tienda ${tienda.id} ${tienda.accion})` : ''}.`)
  // Con tienda, la home deja de mostrarla (y a sus productos) ya. Las tres
  // puertas (cuenta/cerrar, admin/cuentas/[id]/cerrar, rechazar-condiciones)
  // pasan por acá.
  if (tienda) rehacerHome('cuenta con tienda cerrada')
  return {
    ok: true,
    resultado: data.resultado,
    emails: data.emails || [],
    nombre: data.nombre || null,
    tienda,
  }
}

// Lo que cualquiera de las dos puertas devuelve como "se puede / no se puede".
// Sin los datos internos.
export function resumenDeEvaluacion(evaluacion) {
  return {
    puede: !!evaluacion.puede,
    motivos: evaluacion.motivos || [],
    apodo: evaluacion.apodo ?? null,
    tiene_pedidos: !!evaluacion.tiene_pedidos,
    tienda: evaluacion.tienda ?? null,
    pedidos: evaluacion.pedidos || [],
    pagos: evaluacion.pagos || [],
  }
}

// Busca una cuenta por mail exacto, sin distinguir mayúsculas (para el admin).
export async function buscarCuentaPorMail(admin, email) {
  const texto = String(email ?? '').trim()
  if (!texto || texto.length > 254) return { ok: true, cuenta: null }

  // ilike sin comodines: se escapan \ % _ para que sea una igualdad.
  const sinComodines = texto.replace(/[\\%_]/g, (c) => `\\${c}`)
  const { data, error } = await admin
    .from('usuarios').select('id, email, nombre_usuario, cerrada_en')
    // Desde la 058 el mismo mail puede estar en una cuenta cerrada y en una
    // nueva: primero la abierta.
    .ilike('email', sinComodines).order('cerrada_en', { ascending: false, nullsFirst: true }).limit(1)

  if (error) {
    console.error('Eliminar cuenta (admin): no se pudo buscar por mail —', error.message)
    return { ok: false }
  }
  return { ok: true, cuenta: data && data.length > 0 ? data[0] : null }
}
