// El CUIT de la tienda y, si la cuenta todavía no lo tiene, el DNI de la
// dueña (064). Los pide el alta de tienda, por el servidor: el navegador no
// escribe ni lee usuarios_privado ni vendedores_privado.
//
//   GET                                   -> { tiene_dni, cuit_enmascarado }
//   POST { cuit, titular, titularNombre?, dni?, soloVerificar }
//        -> { ok } | { ok: false, errores: { cuit?, titular?, dni? } }
//
// titular (067): 'propio' (a nombre de la dueña: tiene que coincidir con su
// DNI) o 'tercero' (una empresa u otra persona: con razón social o nombre).
//
// soloVerificar (antes de crear la tienda): revisa formato y que no estén en
// uso, sin guardar nada. Sin soloVerificar (con la tienda ya creada): guarda.
// La cuenta y la tienda salen de la sesión, nunca del body. Una vez cargados,
// el DNI y el CUIT no se cambian desde acá (lo hace el admin).

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getServiceRoleClient } from '@/lib/supabase/admin';
import { cuitEnmascarado, cuitNoCoincideConDni, MENSAJES_CUIT, MENSAJES_DNI } from '@/lib/identidad';

const ERROR = 'No pudimos guardar tus datos. Probá de nuevo en un momento.';

async function sesion() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function GET() {
  const user = await sesion();
  if (!user) return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 });
  const admin = getServiceRoleClient();

  const [{ data: cuenta, error: errorCuenta }, { data: tienda, error: errorTienda }] = await Promise.all([
    admin.from('usuarios_privado').select('dni').eq('usuario_id', user.id).maybeSingle(),
    admin.from('vendedores').select('id, vendedores_privado ( cuit )').eq('usuario_id', user.id).maybeSingle(),
  ]);
  if (errorCuenta || errorTienda) {
    console.error('Identidad: no se pudo leer', user.id, (errorCuenta || errorTienda).message);
    return NextResponse.json({ error: 'No pudimos cargar tus datos.' }, { status: 500 });
  }
  return NextResponse.json({
    tiene_dni: !!cuenta?.dni,
    cuit_enmascarado: cuitEnmascarado(tienda?.vendedores_privado?.cuit),
  });
}

export async function POST(request) {
  const user = await sesion();
  if (!user) return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 });

  let cuerpo;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
  const soloVerificar = cuerpo?.soloVerificar === true;
  const cuit = typeof cuerpo?.cuit === 'string' ? cuerpo.cuit : '';
  const dni = typeof cuerpo?.dni === 'string' ? cuerpo.dni : '';
  const titular = cuerpo?.titular === 'propio' || cuerpo?.titular === 'tercero' ? cuerpo.titular : null;
  const titularNombre = typeof cuerpo?.titularNombre === 'string' ? cuerpo.titularNombre : '';

  const admin = getServiceRoleClient();

  const { data: cuenta, error: errorCuenta } = await admin
    .from('usuarios_privado').select('dni').eq('usuario_id', user.id).maybeSingle();
  if (errorCuenta) {
    console.error('Identidad: no se pudo leer el DNI', user.id, errorCuenta.message);
    return NextResponse.json({ error: ERROR }, { status: 500 });
  }

  let vendedorId = null;
  if (!soloVerificar) {
    const { data: tienda, error: errorTienda } = await admin
      .from('vendedores').select('id').eq('usuario_id', user.id).maybeSingle();
    if (errorTienda) {
      console.error('Identidad: no se pudo leer la tienda', user.id, errorTienda.message);
      return NextResponse.json({ error: ERROR }, { status: 500 });
    }
    if (!tienda) return NextResponse.json({ error: MENSAJES_CUIT.no_existe }, { status: 404 });
    vendedorId = tienda.id;
  }

  const errores = {};

  // El DNI, solo si la cuenta no lo tiene.
  if (!cuenta?.dni) {
    if (!dni.trim()) errores.dni = 'Falta tu DNI.';
    else {
      const { data, error } = await admin.rpc('rpc_guardar_dni', { p_usuario: user.id, p_dni: dni, p_solo_verificar: soloVerificar });
      if (error || !data) {
        console.error('Identidad: rpc_guardar_dni', user.id, error?.message || 'sin respuesta');
        return NextResponse.json({ error: ERROR }, { status: 500 });
      }
      if (!data.ok) errores.dni = MENSAJES_DNI[data.motivo] || 'Revisá tu DNI.';
    }
  }

  if (!cuit.trim()) errores.cuit = 'Falta el CUIT.';
  else if (!titular) errores.titular = 'Elegí a nombre de quién está el CUIT.';
  // El DNI que se acaba de escribir (todavía sin guardar): la base solo puede
  // comparar con uno guardado.
  else if (titular === 'propio' && !cuenta?.dni && cuitNoCoincideConDni(cuit, dni)) errores.cuit = MENSAJES_CUIT.no_coincide_dni;
  else {
    const { data, error } = await admin.rpc('rpc_guardar_cuit', {
      p_vendedor: vendedorId, p_cuit: cuit, p_usuario: user.id, p_solo_verificar: soloVerificar,
      p_titular: titular, p_titular_nombre: titular === 'tercero' ? titularNombre : null,
    });
    if (error || !data) {
      console.error('Identidad: rpc_guardar_cuit', user.id, error?.message || 'sin respuesta');
      return NextResponse.json({ error: ERROR }, { status: 500 });
    }
    if (!data.ok) {
      if (data.motivo === 'falta_titular') errores.titular = MENSAJES_CUIT.falta_titular;
      else errores.cuit = MENSAJES_CUIT[data.motivo] || 'Revisá el CUIT.';
    }
  }

  if (Object.keys(errores).length > 0) return NextResponse.json({ ok: false, errores }, { status: 400 });
  return NextResponse.json({ ok: true });
}
