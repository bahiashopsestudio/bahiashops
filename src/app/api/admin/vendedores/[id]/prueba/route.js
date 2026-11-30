// Marcar o desmarcar una tienda como de prueba (068). Solo admin.
//
//   PATCH { marcar: true | false }  -> { ok }
//
// Solo una tienda marcada se puede borrar con «Borrar tienda de prueba», y
// solo mientras el interruptor esté encendido. Marcar no oculta ni cambia
// nada de la tienda. La base lo anota en el registro de acciones del admin.

import { NextResponse } from 'next/server';
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin';

export async function PATCH(request, { params }) {
  const adminUser = await verificarAdmin();
  if (!adminUser) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });

  const vendedorId = Number((await params).id);
  if (!Number.isInteger(vendedorId) || vendedorId <= 0) {
    return NextResponse.json({ error: 'La tienda no es válida.' }, { status: 400 });
  }
  let cuerpo;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
  if (typeof cuerpo?.marcar !== 'boolean') return NextResponse.json({ error: 'Falta marcar o desmarcar.' }, { status: 400 });

  const { data, error } = await getServiceRoleClient().rpc('rpc_marcar_tienda_prueba', {
    p_vendedor_id: vendedorId, p_admin_id: adminUser.id, p_marcar: cuerpo.marcar,
  });
  if (error || !data) {
    console.error('[admin-prueba]', vendedorId, error?.message || 'sin respuesta');
    return NextResponse.json({ error: 'No se pudo guardar.' }, { status: 500 });
  }
  if (!data.ok) return NextResponse.json({ error: 'No existe esa tienda.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
