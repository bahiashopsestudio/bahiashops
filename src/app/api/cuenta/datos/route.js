// Guarda nombre, apellido y celular de quien compra, desde el paso "Tus datos"
// del checkout. Y el DNI (064), la primera vez: se pide en la primera compra.
//
//   GET   -> { tiene_dni, dni_enmascarado }  (para saber si hay que pedirlo)
//   POST  { nombre, apellido, caracteristica, numero, dni? }
//
// Por qué una ruta y no un update desde el navegador: nadie puede escribir
// 'usuarios' con el cliente de sesión (así se cerró la tabla). Acá la
// identidad sale de la cookie, nunca del body, y se tocan SÓLO tres columnas:
// no hay forma de mandar es_admin ni nombre_usuario por esta puerta.
//
// El DNI va a usuarios_privado (solo servidor y admin) por
// rpc_guardar_dni: una vez cargado, no se cambia desde acá (lo cambia el
// admin). El navegador nunca recibe el DNI entero: solo enmascarado.

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getServiceRoleClient } from '@/lib/supabase/admin';
import { normalizarTelefonoAR } from '@/lib/telefono';
import { dniEnmascarado, MENSAJES_DNI } from '@/lib/identidad';

async function dniDeLaCuenta(admin, usuarioId) {
  const { data, error } = await admin
    .from('usuarios_privado')
    .select('dni')
    .eq('usuario_id', usuarioId)
    .maybeSingle();
  if (error) {
    console.error('Datos de la cuenta: no se pudo leer el DNI', usuarioId, error.message);
    return { error: true };
  }
  return { dni: data?.dni || null };
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 });

  const { dni, error } = await dniDeLaCuenta(getServiceRoleClient(), user.id);
  if (error) return NextResponse.json({ error: 'No pudimos cargar tus datos.' }, { status: 500 });
  return NextResponse.json({ tiene_dni: !!dni, dni_enmascarado: dniEnmascarado(dni) });
}

const LARGO_MAXIMO = 60;

// Cualquier cosa que no sea texto cuenta como vacío.
function texto(valor) {
  return typeof valor === 'string' ? valor.trim() : '';
}

// "a", "a y b", "a, b y c"
function enumerar(partes) {
  if (partes.length <= 1) return partes.join('');
  return partes.slice(0, -1).join(', ') + ' y ' + partes[partes.length - 1];
}

export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'No pudimos leer los datos.' }, { status: 400 });
  }

  const nombre = texto(body?.nombre);
  const apellido = texto(body?.apellido);
  const caracteristica = texto(body?.caracteristica);
  const numero = texto(body?.numero);
  const telefono = normalizarTelefonoAR(caracteristica + numero);

  const faltan = [];
  if (!nombre) faltan.push('tu nombre');
  if (!apellido) faltan.push('tu apellido');
  if (!telefono) faltan.push('un celular válido (característica sin el 0 y número sin el 15, 10 números en total)');

  if (faltan.length > 0) {
    return NextResponse.json({ error: `Falta ${enumerar(faltan)}.` }, { status: 400 });
  }

  const nombreLargo = nombre.length > LARGO_MAXIMO;
  const apellidoLargo = apellido.length > LARGO_MAXIMO;

  if (nombreLargo || apellidoLargo) {
    const cual = nombreLargo && apellidoLargo
      ? 'El nombre y el apellido pueden'
      : nombreLargo ? 'El nombre puede' : 'El apellido puede';
    return NextResponse.json(
      { error: `${cual} tener hasta ${LARGO_MAXIMO} caracteres.` },
      { status: 400 }
    );
  }

  const admin = getServiceRoleClient();

  // ── El DNI: obligatorio si la cuenta todavía no lo tiene ──
  const actual = await dniDeLaCuenta(admin, user.id);
  if (actual.error) {
    return NextResponse.json({ error: 'No pudimos guardar tus datos. Probá de nuevo.' }, { status: 500 });
  }
  let dniGuardado = actual.dni;
  if (!dniGuardado) {
    const dni = texto(body?.dni);
    if (!dni) return NextResponse.json({ error: 'Falta tu DNI.', codigo: 'falta_dni' }, { status: 400 });
    const { data: resultado, error: errorDni } = await admin.rpc('rpc_guardar_dni', { p_usuario: user.id, p_dni: dni });
    if (errorDni || !resultado) {
      console.error('Datos de la cuenta: no se pudo guardar el DNI', user.id, errorDni?.message || 'sin respuesta');
      return NextResponse.json({ error: 'No pudimos guardar tus datos. Probá de nuevo.' }, { status: 500 });
    }
    if (!resultado.ok) {
      return NextResponse.json(
        { error: MENSAJES_DNI[resultado.motivo] || 'Revisá tu DNI.', codigo: 'dni', motivo: resultado.motivo },
        { status: resultado.motivo === 'cuenta_cerrada' ? 403 : 400 }
      );
    }
    dniGuardado = resultado.dni;
  }

  const { data: cuenta, error } = await admin
    .from('usuarios')
    .update({
      nombre,
      apellido,
      telefono,
      actualizado_en: new Date().toISOString(),
    })
    .eq('id', user.id)
    .select('nombre, apellido, telefono')
    .maybeSingle();

  if (error) {
    console.error('No se pudieron guardar los datos de la cuenta', user.id, error.message);
    return NextResponse.json({ error: 'No pudimos guardar tus datos. Probá de nuevo.' }, { status: 500 });
  }

  // La fila la crea el disparador del alta: si no está, no hay qué actualizar.
  if (!cuenta) {
    console.error('Datos de la cuenta: no existe la fila en usuarios', user.id);
    return NextResponse.json({ error: 'No pudimos guardar tus datos. Probá de nuevo.' }, { status: 500 });
  }

  return NextResponse.json({ ...cuenta, tiene_dni: true, dni_enmascarado: dniEnmascarado(dniGuardado) });
}
