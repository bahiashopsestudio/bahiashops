// Cargar o cambiar el CUIT de una tienda desde el admin (068). Solo admin.
//
//   POST { cuit, titular: 'propio' | 'tercero', titularNombre?, motivo }  -> { ok }
//
// Las mismas reglas que el alta (titular, que coincida con el DNI si es «a
// nombre de la dueña», que no lo tenga otra tienda sin cerrar), más un motivo
// obligatorio. El CUIT de antes queda en el registro de acciones del admin
// (lo anota la base, en la misma transacción).

import { NextResponse } from 'next/server';
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin';
import { MENSAJES_CUIT } from '@/lib/identidad';

const MENSAJES = { ...MENSAJES_CUIT, falta_motivo: 'Escribí el motivo del cambio (al menos 3 letras).' };

export async function POST(request, { params }) {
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
  const texto = (v) => (typeof v === 'string' ? v : '');

  const { data, error } = await getServiceRoleClient().rpc('rpc_admin_cambiar_cuit', {
    p_vendedor: vendedorId,
    p_cuit: texto(cuerpo?.cuit),
    p_titular: cuerpo?.titular === 'propio' || cuerpo?.titular === 'tercero' ? cuerpo.titular : null,
    p_titular_nombre: texto(cuerpo?.titularNombre) || null,
    p_admin_id: adminUser.id,
    p_motivo: texto(cuerpo?.motivo),
  });
  if (error || !data) {
    console.error('[admin-cuit]', vendedorId, error?.message || 'sin respuesta');
    return NextResponse.json({ error: 'No se pudo guardar el CUIT.' }, { status: 500 });
  }
  if (!data.ok) return NextResponse.json({ error: MENSAJES[data.motivo] || 'Revisá el CUIT.', motivo: data.motivo }, { status: 400 });
  return NextResponse.json({ ok: true });
}
