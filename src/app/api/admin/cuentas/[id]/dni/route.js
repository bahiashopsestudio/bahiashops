// Cargar o cambiar el DNI de una cuenta desde el admin (068). Solo admin.
//
//   POST { dni, motivo }  -> { ok }
//
// El DNI tiene que tener formato válido y no estar en otra cuenta abierta. El
// motivo es obligatorio. El DNI de antes queda en el registro de acciones del
// admin (lo anota la base, en la misma transacción).

import { NextResponse } from 'next/server';
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin';
import { MENSAJES_DNI } from '@/lib/identidad';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MENSAJES = {
  ...MENSAJES_DNI,
  en_uso: 'Ese DNI ya está en otra cuenta abierta.',
  falta_motivo: 'Escribí el motivo del cambio (al menos 3 letras).',
  no_existe: 'No existe esa cuenta.',
};

export async function POST(request, { params }) {
  const adminUser = await verificarAdmin();
  if (!adminUser) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });

  const { id } = await params;
  if (!UUID.test(String(id))) return NextResponse.json({ error: 'La cuenta no es válida.' }, { status: 400 });
  let cuerpo;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  }

  const { data, error } = await getServiceRoleClient().rpc('rpc_admin_cambiar_dni', {
    p_usuario: id,
    p_dni: typeof cuerpo?.dni === 'string' ? cuerpo.dni : '',
    p_admin_id: adminUser.id,
    p_motivo: typeof cuerpo?.motivo === 'string' ? cuerpo.motivo : '',
  });
  if (error || !data) {
    console.error('[admin-dni]', id, error?.message || 'sin respuesta');
    return NextResponse.json({ error: 'No se pudo guardar el DNI.' }, { status: 500 });
  }
  if (!data.ok) return NextResponse.json({ error: MENSAJES[data.motivo] || 'Revisá el DNI.', motivo: data.motivo }, { status: 400 });
  return NextResponse.json({ ok: true });
}
