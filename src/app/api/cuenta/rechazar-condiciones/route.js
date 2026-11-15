// «No quiero aceptar: borrar mi cuenta», en la bienvenida.
//
// Borra del todo una cuenta recién creada que no aceptó los Términos: la
// fila de usuarios y también auth.users (privado.cerrar_cuenta, camino 1:
// sin pedidos ni tienda). Usa la misma baja que «Eliminar mi cuenta»
// (lib/eliminarCuenta.js), sin pedir que escriba ELIMINAR y sin mail.
//
// Solo para cuentas que todavía están en la bienvenida: sin bienvenida vista,
// sin ninguna aceptación, sin pedidos y sin tienda. Una cuenta que ya se usó
// se elimina desde el perfil, con su confirmación y su mail.
//
// La identidad sale de la sesión, nunca del body.

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getServiceRoleClient } from '@/lib/supabase/admin';
import { evaluarCuenta, eliminarCuenta } from '@/lib/eliminarCuenta';
import { cerrarSesionSinTrabar } from '@/lib/cerrarSesionServidor';

const CUENTA_EN_USO = 'Tu cuenta ya está en uso. Para borrarla, usá «Eliminar mi cuenta» desde tu perfil.';
const ERROR = 'No pudimos borrar tu cuenta. Probá de nuevo en unos minutos.';

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 });

  const admin = getServiceRoleClient();

  const { data: cuenta, error: errorCuenta } = await admin
    .from('usuarios')
    .select('bienvenida_vista_en, cerrada_en')
    .eq('id', user.id)
    .maybeSingle();
  if (errorCuenta || !cuenta) {
    console.error('Rechazar condiciones: no se pudo leer la cuenta', user.id, errorCuenta?.message || 'sin fila');
    return NextResponse.json({ error: ERROR }, { status: 500 });
  }
  if (cuenta.bienvenida_vista_en || cuenta.cerrada_en) {
    return NextResponse.json({ error: CUENTA_EN_USO }, { status: 409 });
  }

  const { data: aceptadas, error: errorAceptadas } = await admin
    .from('aceptaciones_condiciones')
    .select('id')
    .eq('usuario_id', user.id)
    .limit(1);
  if (errorAceptadas) {
    console.error('Rechazar condiciones: no se pudieron leer las aceptaciones', user.id, errorAceptadas.message);
    return NextResponse.json({ error: ERROR }, { status: 500 });
  }
  if ((aceptadas || []).length > 0) {
    return NextResponse.json({ error: CUENTA_EN_USO }, { status: 409 });
  }

  // Tiene que ir por el borrado completo: sin pedidos, sin tienda y sin nada
  // que lo impida. Si no, no se toca nada.
  const evaluacion = await evaluarCuenta(admin, user.id);
  if (!evaluacion.ok) return NextResponse.json({ error: ERROR }, { status: 500 });
  if (!evaluacion.existe || evaluacion.cerrada || !evaluacion.puede || evaluacion.tiene_pedidos
      || evaluacion.tienda || (evaluacion.numeros?.tiendas || 0) > 0) {
    return NextResponse.json({ error: CUENTA_EN_USO }, { status: 409 });
  }

  const resultado = await eliminarCuenta(admin, user.id);
  if (!resultado.ok) {
    if (resultado.status === 409) return NextResponse.json({ error: CUENTA_EN_USO }, { status: 409 });
    return NextResponse.json({ error: resultado.mensaje || ERROR }, { status: 500 });
  }
  if (resultado.resultado !== 'borrada') {
    // No debería pasar con las verificaciones de arriba: queda en los logs.
    console.error(`Rechazar condiciones ${user.id}: se esperaba un borrado completo y fue "${resultado.resultado}".`);
  }

  await cerrarSesionSinTrabar(supabase, user.id);

  return NextResponse.json({ ok: true });
}
