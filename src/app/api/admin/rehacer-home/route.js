// «Actualizar la home» del panel de admin.
//
// La home queda guardada y se rehace sola cada 5 minutos, o al momento con las
// acciones de la app que la cambian (src/lib/rehacerHome.js). Este botón es
// para lo que se cambia por fuera de la app, desde el panel de Supabase: un
// producto marcado como destacado, un barrio, un dato corregido a mano.
//
//   POST -> { ok: true }   la próxima visita a la home ya la ve nueva
//
// Solo admin. No escribe nada en la base.

import { NextResponse } from 'next/server';
import { verificarAdmin } from '@/lib/supabase/admin';
import { rehacerHome } from '@/lib/rehacerHome';

export async function POST() {
  const admin_user = await verificarAdmin();
  if (!admin_user) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
  }

  rehacerHome(`botón del admin (${admin_user.id})`);
  return NextResponse.json({ ok: true });
}
