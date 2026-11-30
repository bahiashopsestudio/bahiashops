// Descartar una anotación de /servicios (cuando la persona pide que no la
// contacten). Desde la 068 no se borra: queda guardada con descartado_en y
// descartado_por, deja de aparecer en la lista del admin, y queda en el
// registro de acciones del admin.

import { NextResponse } from 'next/server';
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin';
import { registrarAccionAdmin } from '@/lib/registroAdmin';

export async function DELETE(request, { params }) {
  const admin_user = await verificarAdmin();
  if (!admin_user) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
  }

  const { id } = await params;
  if (!/^\d{1,18}$/.test(String(id ?? ''))) {
    return NextResponse.json({ error: 'Anotación inválida.' }, { status: 400 });
  }

  const admin = getServiceRoleClient();
  const { data, error } = await admin
    .from('servicios_interesados')
    .update({ descartado_en: new Date().toISOString(), descartado_por: admin_user.id })
    .eq('id', id)
    .is('descartado_en', null)
    .select('id')
    .maybeSingle();

  if (error) {
    console.error('[admin-servicios/descartar]', error.message);
    return NextResponse.json({ error: 'No pudimos descartar la anotación.' }, { status: 500 });
  }
  if (data) {
    await registrarAccionAdmin(admin, { adminId: admin_user.id, accion: 'descartar_interesado_servicios', objetoTipo: 'servicios_interesados', objetoId: id });
  }

  return NextResponse.json({ ok: true });
}
