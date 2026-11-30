// «Revisar titular» (067): las cuentas de Mercado Pago cuyo titular no
// coincide con el CUIT de la tienda, y que el admin todavía no revisó.
//
//   GET ?conteo=1          -> { total }                    (portada del admin)
//   GET                    -> { pendientes: [...] }
//   POST { id, nota? }     -> { ok }                       marcar como revisada
//
// Solo admin. Lee y escribe con service_role (vendedores_cuentas_mp no tiene
// permisos para el navegador). Marcar como revisada no borra ni cambia la
// comparación: queda quién la revisó, cuándo y la nota.

import { NextResponse } from 'next/server';
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin';
import { registrarAccionAdmin } from '@/lib/registroAdmin';

const PENDIENTE = { comparacion: 'no_coincide' };

export async function GET(request) {
  const adminUser = await verificarAdmin();
  if (!adminUser) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });
  const admin = getServiceRoleClient();

  if (new URL(request.url).searchParams.get('conteo') === '1') {
    const { count, error } = await admin
      .from('vendedores_cuentas_mp')
      .select('id', { count: 'exact', head: true })
      .match(PENDIENTE)
      .is('revisado_en', null);
    if (error) {
      console.error('[admin-titulares/conteo]', error.message);
      return NextResponse.json({ error: 'No se pudo contar.' }, { status: 500 });
    }
    return NextResponse.json({ total: count || 0 });
  }

  const { data, error } = await admin
    .from('vendedores_cuentas_mp')
    .select(`id, vendedor_id, mp_user_id, mp_nickname, conectada_en, desconectada_en, origen,
      doc_tipo, doc_numero, empresa_cuit, empresa_razon_social, cuit_tienda, comparacion, comparado_en,
      vendedor:vendedores ( nombre_negocio, slug, cerrada_en, vendedores_privado ( cuit_titular, cuit_titular_nombre ) )`)
    .match(PENDIENTE)
    .is('revisado_en', null)
    .order('comparado_en', { ascending: false });
  if (error) {
    console.error('[admin-titulares/listar]', error.message);
    return NextResponse.json({ error: 'No se pudo cargar la lista.' }, { status: 500 });
  }
  return NextResponse.json({ pendientes: data || [] });
}

export async function POST(request) {
  const adminUser = await verificarAdmin();
  if (!adminUser) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 });

  let cuerpo;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
  const id = Number(cuerpo?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Falta la fila.' }, { status: 400 });
  const nota = typeof cuerpo?.nota === 'string' ? cuerpo.nota.trim().slice(0, 500) || null : null;

  const admin = getServiceRoleClient();
  const { data, error } = await admin
    .from('vendedores_cuentas_mp')
    .update({ revisado_en: new Date().toISOString(), revisado_por: adminUser.id, revisado_nota: nota })
    .eq('id', id)
    .is('revisado_en', null)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error('[admin-titulares/revisar]', id, error.message);
    return NextResponse.json({ error: 'No se pudo marcar.' }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: 'Ya estaba revisada o no existe.' }, { status: 409 });
  console.log(`Revisar titular: fila ${id} revisada por ${adminUser.id}.`);
  await registrarAccionAdmin(admin, {
    adminId: adminUser.id, accion: 'revisar_titular', objetoTipo: 'vendedores_cuentas_mp', objetoId: id, detalle: { nota },
  });
  return NextResponse.json({ ok: true });
}
