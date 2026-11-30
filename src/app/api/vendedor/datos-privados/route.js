// Los datos de la tienda que sólo puede ver su dueño: el mensaje del admin
// cuando pide cambios, el contacto que el vendedor cargó y su dirección
// (061): la privada, con su punto exacto, y la copia pública (solo si la
// muestra). Las usan Mi ubicación y Envíos.
//
// Por qué una ruta: esas columnas de 'vendedores' no se pueden leer con el
// cliente de sesión (la tabla es pública y RLS decide filas, no columnas).
// Acá la tienda sale de la sesión, nunca de un parámetro: no hay forma de
// pedir los datos de otra.

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getServiceRoleClient } from '@/lib/supabase/admin';
import { cuitEnmascarado } from '@/lib/identidad';

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 });
  }

  const admin = getServiceRoleClient();

  const { data: vendedor, error } = await admin
    .from('vendedores')
    .select('id, notas_validacion, telefono_contacto, email_contacto, email_contacto_confirmado_en, direccion')
    .eq('usuario_id', user.id)
    .maybeSingle();

  if (error) {
    console.error('No se pudieron leer los datos privados del vendedor', user.id, error.message);
    return NextResponse.json({ error: 'No pudimos cargar tus datos.' }, { status: 500 });
  }

  if (!vendedor) {
    return NextResponse.json({ error: 'No encontramos tu cuenta de vendedor.' }, { status: 404 });
  }

  const { data: privado, error: errorPrivado } = await admin
    .from('vendedores_privado')
    .select('direccion, latitud, longitud, cuit')
    .eq('vendedor_id', vendedor.id)
    .maybeSingle();
  if (errorPrivado) {
    console.error('No se pudo leer la dirección privada del vendedor', vendedor.id, errorPrivado.message);
    return NextResponse.json({ error: 'No pudimos cargar tus datos.' }, { status: 500 });
  }

  return NextResponse.json({
    // La copia pública (solo si la tienda muestra su dirección).
    direccion: vendedor.direccion ?? null,
    // La privada, con el punto exacto (061). null: todavía no la cargó.
    direccion_privada: privado?.direccion ?? null,
    latitud_privada: privado?.latitud != null ? Number(privado.latitud) : null,
    longitud_privada: privado?.longitud != null ? Number(privado.longitud) : null,
    // El CUIT (064), solo enmascarado.
    cuit_enmascarado: cuitEnmascarado(privado?.cuit),
    notas_validacion: vendedor.notas_validacion ?? null,
    telefono_contacto: vendedor.telefono_contacto ?? null,
    email_contacto: vendedor.email_contacto ?? null,
    // Si ese mail está confirmado con el código (migración 056).
    email_contacto_confirmado: !!vendedor.email_contacto_confirmado_en,
  });
}
