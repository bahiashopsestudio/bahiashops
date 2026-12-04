import { NextResponse } from 'next/server';
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin';
import { limpiarStorageTienda } from '@/lib/storageTienda';
import { cancelarSuscripcionesVivas } from '@/lib/suscripcionesServidor';
import { leerMailDeLaTienda } from '@/lib/mailTienda';
import { rehacerHome } from '@/lib/rehacerHome';
import {
  mailAprobado,
  mailNecesitaCambios,
  mailBloqueado,
  mailDesbloqueado,
} from '@/lib/mailsValidacion';

// Lista cerrada: cualquier otro valor se rechaza con 400.
const ESTADOS_VALIDOS = ['pendiente', 'aprobado', 'necesita_cambios'];

// Arma el mail que corresponde, o null si esta escritura no lleva aviso.
function armarMail({ vendedor, estado, bloqueo, baseUrl }) {
  if (bloqueo === 'bloquear') {
    return mailBloqueado({
      nombreNegocio: vendedor.nombre_negocio,
      motivo: vendedor.motivo_bloqueo,
    });
  }
  if (bloqueo === 'desbloquear') {
    return mailDesbloqueado({
      nombreNegocio: vendedor.nombre_negocio,
      slug: vendedor.slug,
      baseUrl,
    });
  }
  if (estado === 'aprobado') {
    return mailAprobado({ nombreNegocio: vendedor.nombre_negocio, slug: vendedor.slug, baseUrl });
  }
  if (estado === 'necesita_cambios') {
    return mailNecesitaCambios({ nombreNegocio: vendedor.nombre_negocio, notas: vendedor.notas_validacion, baseUrl });
  }
  return null;
}

// Avisa al vendedor por mail. Nunca lanza: si falla, el cambio ya quedó
// guardado y no queremos deshacerlo por un problema de envío.
async function avisarAlVendedor({ vendedor, estado, bloqueo, admin, baseUrl }) {
  const mail = armarMail({ vendedor, estado, bloqueo, baseUrl });
  if (!mail) return { enviado: false, motivo: 'sin_aviso' };

  try {
    // Al mail de contacto de la tienda si lo cargó; si no, al de la cuenta
    // (lib/mailTienda.js, la misma regla que todos los avisos a la tienda).
    const destino = await leerMailDeLaTienda(admin, vendedor.id);

    if (!destino) {
      console.error('Sin dirección para avisar al vendedor', vendedor.id);
      return { enviado: false, motivo: 'sin_destinatario' };
    }

    const respuesta = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...mail, to: destino }),
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text();
      console.error('Resend rechazó el aviso al vendedor', vendedor.id, respuesta.status, detalle.slice(0, 300));
      return { enviado: false, motivo: 'resend_error' };
    }

    return { enviado: true };
  } catch (err) {
    console.error('Error enviando el aviso al vendedor', vendedor.id, err);
    return { enviado: false, motivo: 'excepcion' };
  }
}

export async function PUT(request, { params }) {
  const admin_user = await verificarAdmin();
  if (!admin_user) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
  }

  const { id } = await params;
  const body = await request.json();

  const cambiaBloqueo = typeof body.bloqueado === 'boolean';
  const cambiaEstado = body.estado_validacion !== undefined;

  if (!cambiaBloqueo && !cambiaEstado) {
    return NextResponse.json(
      { error: 'Falta el campo bloqueado o estado_validacion.' },
      { status: 400 }
    );
  }

  // El update se arma campo por campo: nunca un spread del body, para que
  // mandar columnas de más no tenga ningún efecto.
  const campos = {};

  // 'bloquear' | 'desbloquear' | null — decide qué mail sale al final.
  let bloqueo = null;
  let motivoBloqueo = '';

  if (cambiaBloqueo) {
    motivoBloqueo = typeof body.motivo_bloqueo === 'string' ? body.motivo_bloqueo.trim() : '';

    if (body.bloqueado && !motivoBloqueo) {
      return NextResponse.json(
        { error: 'Para bloquear hay que escribir el motivo.' },
        { status: 400 }
      );
    }

    campos.bloqueado = body.bloqueado;
    bloqueo = body.bloqueado ? 'bloquear' : 'desbloquear';
  }

  if (cambiaEstado) {
    if (!ESTADOS_VALIDOS.includes(body.estado_validacion)) {
      return NextResponse.json(
        { error: 'Estado de validación inválido.' },
        { status: 400 }
      );
    }

    const notas = typeof body.notas_validacion === 'string' ? body.notas_validacion.trim() : '';

    if (body.estado_validacion === 'necesita_cambios' && !notas) {
      return NextResponse.json(
        { error: 'Para pedir cambios hay que escribir qué falta.' },
        { status: 400 }
      );
    }

    campos.estado_validacion = body.estado_validacion;
    campos.notas_validacion = notas || null;

    // Quién y cuándo revisó. El id sale de la sesión del admin, nunca del body.
    if (body.estado_validacion === 'pendiente') {
      // Volver a pendiente es deshacer la revisión: se limpia la firma.
      campos.validado_en = null;
      campos.validado_por = null;
    } else {
      campos.validado_en = new Date().toISOString();
      campos.validado_por = admin_user.id;
    }
  }

  const admin = getServiceRoleClient();
  const { data, error } = await admin
    .from('vendedores')
    .update(campos)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    console.error('[admin-vendedores/actualizar]', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Aprobar, despublicar, bloquear o desbloquear cambia qué tienda y qué
  // productos se ven en la home (y su mapa).
  rehacerHome('tienda moderada');

  // El motivo va a su propia tabla, que no es pública. Se registra después de
  // que el flag quedó guardado: si esto fallara, el vendedor ya está bloqueado
  // —que es lo importante— y el motivo se puede reponer a mano.
  let bloqueoActual = null;

  if (bloqueo === 'bloquear') {
    const { data: fila, error: errorBloqueo } = await admin
      .from('vendedor_bloqueos')
      .insert({ vendedor_id: Number(id), motivo: motivoBloqueo, bloqueado_por: admin_user.id })
      .select('motivo, creado_en, levantado_en')
      .single();

    if (errorBloqueo) {
      console.error('No se pudo registrar el motivo del bloqueo', id, errorBloqueo.message);
    }
    bloqueoActual = fila || null;
  }

  if (bloqueo === 'desbloquear') {
    const { error: errorLevantar } = await admin
      .from('vendedor_bloqueos')
      .update({ levantado_en: new Date().toISOString() })
      .eq('vendedor_id', id)
      .is('levantado_en', null);

    if (errorLevantar) {
      console.error('No se pudo cerrar el bloqueo', id, errorLevantar.message);
    }
  }

  // El mail va DESPUÉS de que la escritura salió bien, y no puede deshacerla.
  let aviso = { enviado: false, motivo: 'sin_aviso' };
  if (cambiaEstado || cambiaBloqueo) {
    aviso = await avisarAlVendedor({
      vendedor: { ...data, motivo_bloqueo: motivoBloqueo },
      estado: campos.estado_validacion,
      bloqueo,
      admin,
      baseUrl: new URL(request.url).origin,
    });
  }

  // bloqueo_actual acompaña a la fila para que el panel pinte el motivo sin
  // recargar la lista entera.
  return NextResponse.json({
    vendedor: { ...data, bloqueo_actual: bloqueoActual },
    aviso,
  });
}

// Borrar una tienda de prueba, con sus pedidos, sus productos y sus archivos
// de Storage. NO toca la cuenta de la dueña. Es para limpiar pruebas: a una
// tienda real se la cierra eliminando la cuenta (y antes pausándola).
//
// La base lo hace en una transacción (privado.borrar_tienda_de_prueba,
// migraciones 031 y 068). Storage va después: si falla, queda en el log.
//
// Candado (068): solo una tienda que el admin marcó como de prueba, y solo
// mientras el interruptor privado.ajustes.borrar_tiendas_de_prueba esté
// encendido. Puede tener ventas pagadas. El borrado queda en el registro de
// acciones del admin (lo anota la base, en la misma transacción). Se revisa
// ANTES de cancelar la suscripción: una tienda que no se puede borrar no
// pierde su suscripción.
const MENSAJES_BORRAR = {
  apagado: 'El borrado de tiendas de prueba está apagado.',
  no_marcada: 'Solo se pueden borrar las tiendas marcadas como de prueba.',
  no_existe: 'No existe esa tienda.',
  falta_admin: 'Falta el admin que borra.',
};

export async function DELETE(request, { params }) {
  const admin_user = await verificarAdmin();
  if (!admin_user) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
  }

  const { id } = await params;
  const vendedorId = Number(id);
  if (!Number.isInteger(vendedorId) || vendedorId <= 0) {
    return NextResponse.json({ error: 'La tienda no es válida.' }, { status: 400 });
  }

  const admin = getServiceRoleClient();

  const { data: existe, error: errorLectura } = await admin
    .from('vendedores')
    .select('id, prueba_marcada_en')
    .eq('id', vendedorId)
    .maybeSingle();
  if (errorLectura) {
    console.error('Borrar tienda de prueba: no se pudo leer la tienda', vendedorId, errorLectura.message);
    return NextResponse.json({ error: 'No se pudo borrar la tienda.' }, { status: 500 });
  }
  if (!existe) {
    return NextResponse.json({ error: 'No existe esa tienda.' }, { status: 404 });
  }
  const { data: activo, error: errorActivo } = await admin.rpc('rpc_borrar_tiendas_de_prueba_activo');
  if (errorActivo) {
    console.error('Borrar tienda de prueba: no se pudo leer el interruptor', errorActivo.message);
    return NextResponse.json({ error: 'No se pudo borrar la tienda.' }, { status: 500 });
  }
  if (!activo) return NextResponse.json({ error: MENSAJES_BORRAR.apagado, motivo: 'apagado' }, { status: 409 });
  if (!existe.prueba_marcada_en) return NextResponse.json({ error: MENSAJES_BORRAR.no_marcada, motivo: 'no_marcada' }, { status: 409 });

  // Primero se cancela en Mercado Pago la suscripción al plan, si tiene (048):
  // si no se puede, no se borra (la base también lo frena, BS423).
  const cancelacion = await cancelarSuscripcionesVivas(admin, vendedorId);
  if (!cancelacion.ok) {
    return NextResponse.json({ error: 'No se pudo cancelar la suscripción de la tienda en Mercado Pago: no se borró nada.' }, { status: 502 });
  }

  const { data, error } = await admin.rpc('rpc_borrar_tienda_de_prueba', { p_vendedor_id: vendedorId, p_admin_id: admin_user.id });
  if (error || !data || typeof data !== 'object') {
    console.error('Borrar tienda de prueba: la transacción falló', vendedorId, error?.message || 'respuesta vacía');
    return NextResponse.json({ error: 'No se pudo borrar la tienda.' }, { status: 500 });
  }
  if (data.ok === false) {
    const estado = data.motivo === 'no_existe' ? 404 : 409;
    return NextResponse.json({ error: MENSAJES_BORRAR[data.motivo] || 'No se pudo borrar la tienda.', motivo: data.motivo }, { status: estado });
  }

  rehacerHome('tienda de prueba borrada');

  await limpiarStorageTienda(admin, { id: vendedorId, accion: 'borrada' });

  console.log(`Borrar tienda de prueba (admin ${admin_user.id}): tienda ${vendedorId} "${data.nombre}", ${data.pedidos_borrados} pedido(s) borrado(s).`);
  return NextResponse.json({ ok: true, id: vendedorId, nombre: data.nombre, pedidos_borrados: data.pedidos_borrados });
}
