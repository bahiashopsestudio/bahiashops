// Guarda la ubicación de la tienda de quien tiene la sesión. Es el único
// lugar que escribe esas columnas de 'vendedores': desde la migración 018 el
// navegador no tiene permiso.
//
// La dirección (calle y número) es obligatoria en los dos modos, y siempre se
// guarda en vendedores_privado (061) con el punto exacto: solo la leen el
// servidor y el admin.
//
// Con "Sí" (direccionVisible) la dirección y el punto exacto también van a
// vendedores (lo público), y el barrio sale de ese punto.
//
// Con "No" a vendedores va solo el centro del círculo: se vuelve a redondear
// (por si llega un punto que no está en la grilla) y el barrio sale del
// centro: lo público es exactamente lo que se ve. vendedores.direccion queda
// vacía. Desde la migración 032 esta ruta es la única barrera: se fue el
// disparador redondear_zona de la base.
//
// El punto exacto de "No" es el que encontró la búsqueda de la dirección
// (latExacta, lngExacta). Si no llega (no se volvió a buscar), se conserva el
// que ya estaba guardado mientras la dirección sea la misma.
//
// La tienda sale de la sesión, nunca de un parámetro. Escribe con
// service_role, que saltea el disparador de la 006: por eso acá se reabre a
// mano la revisión de una tienda a la que se le pidieron cambios.

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getServiceRoleClient } from '@/lib/supabase/admin';
import { redondearPunto } from '@/lib/zonaVendedor';
import { rehacerHome } from '@/lib/rehacerHome';

// El partido de Bahía Blanca, con margen. Solo descarta puntos absurdos; el
// control fino es que el barrio sea de la localidad elegida.
const AREA = { latMin: -39.5, latMax: -38.3, lngMin: -63.0, lngMax: -61.5 };

function rechazo(status, error) {
  return NextResponse.json({ error }, { status });
}

function texto(valor, largoMax) {
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim().replace(/\s+/g, ' ');
  if (!limpio || limpio.length > largoMax) return null;
  return limpio;
}

function numero(valor) {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return rechazo(401, 'Iniciá sesión.');

  let cuerpo;
  try {
    cuerpo = await request.json();
  } catch {
    return rechazo(400, 'Pedido inválido.');
  }

  const admin = getServiceRoleClient();

  // El token de una cuenta eliminada sigue valiendo un rato (ver 016).
  const { data: usuario, error: errorUsuario } = await admin
    .from('usuarios')
    .select('cerrada_en')
    .eq('id', user.id)
    .maybeSingle();
  if (errorUsuario) {
    console.error('Ubicación: no se pudo leer el usuario', user.id, errorUsuario.message);
    return rechazo(500, 'No pudimos guardar tu ubicación.');
  }
  if (usuario?.cerrada_en) return rechazo(403, 'Esta cuenta fue eliminada.');

  const { data: vendedor, error: errorVendedor } = await admin
    .from('vendedores')
    .select('id, localidad_id, estado_validacion')
    .eq('usuario_id', user.id)
    .maybeSingle();
  if (errorVendedor) {
    console.error('Ubicación: no se pudo leer el vendedor', user.id, errorVendedor.message);
    return rechazo(500, 'No pudimos guardar tu ubicación.');
  }
  if (!vendedor) return rechazo(404, 'No encontramos tu cuenta de vendedor.');

  // ── Localidad: activa, o la que la tienda ya tenía (017) ──
  const localidadId = Number(cuerpo.localidadId);
  if (!Number.isInteger(localidadId)) return rechazo(400, 'Elegí tu localidad.');
  const { data: localidad, error: errorLocalidad } = await admin
    .from('localidades')
    .select('id, activa')
    .eq('id', localidadId)
    .maybeSingle();
  if (errorLocalidad) console.error('[ubicacion/localidades]', errorLocalidad.message);
  if (!localidad) return rechazo(400, 'Elegí tu localidad.');
  if (!localidad.activa && localidad.id !== vendedor.localidad_id) {
    return rechazo(400, 'Por ahora Bahía Shops no está disponible en esa localidad.');
  }

  // ── Qué se muestra ──
  const direccionVisible = cuerpo.direccionVisible === true;
  // Obligatoria siempre: en "No" se guarda privada (061).
  const direccion = texto(cuerpo.direccion, 200);
  if (!direccion) return rechazo(400, 'Escribí la calle y el número.');

  // ── El punto y el barrio ──
  const lat = numero(cuerpo.lat);
  const lng = numero(cuerpo.lng);
  if (lat === null || lng === null) {
    return rechazo(400, direccionVisible ? 'Marcá tu dirección en el mapa.' : 'Ubicá tu zona en el mapa.');
  }
  if (lat < AREA.latMin || lat > AREA.latMax || lng < AREA.lngMin || lng > AREA.lngMax) {
    return rechazo(400, 'El punto que marcaste está fuera de la zona de Bahía Shops.');
  }

  // Con "Sí", el punto exacto. Con "No", el centro de la celda.
  const { lat: latitud, lng: longitud } = direccionVisible ? { lat, lng } : redondearPunto(lat, lng);

  // El barrio sale del punto que se guarda. Con el cliente de la sesión: es
  // el mismo permiso que usa el mapa del navegador.
  const { data: detectados, error: errorBarrio } = await supabase.rpc('barrio_en_punto', { lat: latitud, lng: longitud });
  if (errorBarrio) {
    console.error('Ubicación: no se pudo detectar el barrio', vendedor.id, errorBarrio.message);
    return rechazo(500, 'No pudimos detectar tu barrio. Probá de nuevo.');
  }
  const detectado = detectados && detectados.length > 0 ? detectados[0] : null;
  const barrioId = detectado ? detectado.id : Number(cuerpo.barrioId);
  if (!Number.isInteger(barrioId)) return rechazo(400, 'Elegí tu barrio.');

  const { data: barrio, error: errorLecturaBarrio } = await admin
    .from('barrios')
    .select('id, localidad_id')
    .eq('id', barrioId)
    .maybeSingle();
  if (errorLecturaBarrio) console.error('[ubicacion/barrios]', errorLecturaBarrio.message);
  if (!barrio || barrio.localidad_id !== localidadId) {
    return rechazo(400, detectado
      ? 'El punto que marcaste no está en la localidad elegida.'
      : 'Elegí un barrio de tu localidad.');
  }

  // ── Lo privado: la dirección y el punto exacto, en los dos modos ──
  const latExacta = numero(cuerpo.latExacta);
  const lngExacta = numero(cuerpo.lngExacta);
  const exactaValida = latExacta !== null && lngExacta !== null
    && latExacta >= AREA.latMin && latExacta <= AREA.latMax && lngExacta >= AREA.lngMin && lngExacta <= AREA.lngMax;

  const { data: privadoAntes, error: errorPrivado } = await admin
    .from('vendedores_privado')
    .select('direccion, latitud, longitud')
    .eq('vendedor_id', vendedor.id)
    .maybeSingle();
  if (errorPrivado) {
    console.error('Ubicación: no se pudo leer la dirección privada', vendedor.id, errorPrivado.message);
    return rechazo(500, 'No pudimos guardar tu ubicación.');
  }

  let puntoPrivado;
  if (direccionVisible) puntoPrivado = { latitud: lat, longitud: lng };
  else if (exactaValida) puntoPrivado = { latitud: latExacta, longitud: lngExacta };
  else if (privadoAntes && privadoAntes.direccion === direccion) {
    puntoPrivado = { latitud: privadoAntes.latitud, longitud: privadoAntes.longitud };
  } else puntoPrivado = { latitud: null, longitud: null };

  const { error: errorGuardarPrivado } = await admin
    .from('vendedores_privado')
    .upsert({ vendedor_id: vendedor.id, direccion, ...puntoPrivado, actualizado_en: new Date().toISOString() },
      { onConflict: 'vendedor_id' });
  if (errorGuardarPrivado) {
    console.error('Ubicación: no se pudo guardar la dirección privada', vendedor.id, errorGuardarPrivado.message);
    return rechazo(500, 'No pudimos guardar tu ubicación.');
  }

  const campos = {
    direccion_visible: direccionVisible,
    localidad_id: localidadId,
    // Lo público: la dirección solo si se muestra.
    direccion: direccionVisible ? direccion : null,
    barrio_id: barrioId,
    barrio_detectado_automaticamente: !!detectado,
    latitud,
    longitud,
  };
  // Lo que hacía la 006 cuando el vendedor guardaba desde el navegador.
  if (vendedor.estado_validacion === 'necesita_cambios') campos.estado_validacion = 'pendiente';

  const { data: guardado, error: errorGuardar } = await admin
    .from('vendedores')
    .update(campos)
    .eq('id', vendedor.id)
    .select('latitud, longitud, barrio:barrios(id, nombre)')
    .single();

  if (errorGuardar) {
    if (/no está disponible/.test(errorGuardar.message)) return rechazo(400, errorGuardar.message);
    console.error('Ubicación: no se pudo guardar', vendedor.id, errorGuardar.message);
    return rechazo(500, 'No pudimos guardar tu ubicación.');
  }

  // El mapa de la home: con «solo zona» lo público pasa a ser el centro
  // redondeado (arriba), y la foto guardada no puede seguir mostrando el punto
  // exacto.
  rehacerHome('ubicación de tienda');

  return NextResponse.json({
    ok: true,
    barrio: guardado.barrio,
    latitud: Number(guardado.latitud),
    longitud: Number(guardado.longitud),
  });
}
