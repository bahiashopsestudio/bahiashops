import { createClient } from '@/lib/supabase/server'
import { notFound, permanentRedirect, redirect } from 'next/navigation'
import { getServiceRoleClient, verificarAdmin } from '@/lib/supabase/admin'
import { tiendaPausada } from '@/lib/vendedoresPublicos'
import { resenasPublicadas } from '@/lib/resenasServidor'
import { puntajeDe } from '@/lib/resenas'
import { rutaTienda, linkCorregido, consultaDeLaPagina } from '@/lib/linkTienda'
import { resolverLink, CAMPOS_TIENDA } from '@/lib/resolverLink'
import TiendaContent from './TiendaContent'
import TiendaPausada from './TiendaPausada'
import MarcaLinkTienda from '@/components/MarcaLinkTienda'

// La ficha de cada tienda: bahiashops.com.ar/<link>.
//
// Está en la raíz de src/app, fuera de (home): ningún loading.jsx ni Suspense
// por encima, para que notFound() responda un 404 de verdad (con un loading,
// la respuesta ya salió con 200 cuando se sabe que no existe). Las carpetas
// fijas del sitio (/mapa, /vendedor...) le ganan a esta; resolverLink ni
// consulta la base para esos nombres ni para un link fuera de formato.
//
// /tienda/<link> redirige acá (next.config.mjs).

// El link tal como vino en la dirección, sin %: /ludom%C3%A9stica → ludoméstica.
function linkEscrito(slug) {
  try {
    return decodeURIComponent(slug)
  } catch {
    return slug
  }
}

// ── SEO ──
export async function generateMetadata({ params }) {
  const { slug } = await params
  const { tienda } = await resolverLink(slug)

  // Una tienda sin publicar o bloqueada no expone su nombre ni se indexa, ni
  // siquiera cuando el admin la está previsualizando.
  if (!tienda) {
    return {
      title: 'Tienda no encontrada — Bahía Shops',
      robots: { index: false, follow: false },
    }
  }

  // Una tienda pausada muestra su ficha con el cartel, pero no se indexa: no
  // vende, y puede quedar así para siempre (cierre definitivo).
  if (tiendaPausada(tienda)) {
    return {
      title: `${tienda.nombre_negocio} — Bahía Shops`,
      robots: { index: false, follow: false },
    }
  }

  return {
    title: `${tienda.nombre_negocio} — Bahía Shops`,
    description: tienda.descripcion_corta,
    // La dirección oficial de esta tienda, sin www. Sólo la declaran las
    // tiendas que existen: arriba, sin fila, se sale con noindex y sin
    // canónica, porque no hay página oficial que señalar.
    alternates: { canonical: rutaTienda(tienda.slug) },
  }
}

// ── PÁGINA ──
export default async function TiendaPage({ params, searchParams }) {
  const { slug } = await params
  const parametros = await searchParams
  const { preview } = parametros

  // Escrito con mayúsculas, tildes o ñ (/Ludomestica, /ludoméstica): 308 al
  // link normalizado, con la misma consulta. Ahí se decide como siempre (si
  // no hay tienda, 404: /OFICIAL → /oficial → 404).
  const corregido = linkCorregido(linkEscrito(slug))
  if (corregido) permanentRedirect(`${rutaTienda(corregido)}${consultaDeLaPagina(parametros)}`)

  // Fuera de formato o una ruta del sitio: 404 sin consultar la base.
  const { tienda: publicada, consultada, destino } = await resolverLink(slug)
  if (!consultada) notFound()

  // El link anterior de una tienda que lo cambió (hasta 30 días): 307 al
  // nuevo, con la misma consulta (?de=tienda se anota allá, ?preview sigue).
  // Temporal: pasados los 30 días ese link es 404 y otra tienda lo puede usar.
  if (destino) redirect(`${rutaTienda(destino)}${consultaDeLaPagina(parametros)}`)

  // Vista normal: sólo tiendas publicadas, no bloqueadas y no cerradas. Para
  // el visitante esas situaciones son la misma: el 404 de siempre, sin decir
  // cuál es. Una tienda PAUSADA sí tiene ficha: la del cartel, sin productos.
  const supabase = await createClient()
  let vendedor = publicada
  let esPrevisualizacion = false

  // Previsualización para el admin: le deja ver la tienda antes de aprobarla.
  // La puerta la abre verificarAdmin() del lado del servidor, no el parámetro:
  // si lo agrega cualquier otro, esta rama no se ejecuta y sigue viendo el 404.
  //
  // Importante: la lectura va con service role. El cliente de sesión está
  // sujeto a RLS, que no le deja ver las tiendas sin aprobar de otros — ni
  // siquiera al admin. Solo abiertas: una cerrada conserva su link, y puede
  // haber otra abierta con el mismo (maybeSingle fallaría con las dos).
  if (!vendedor && preview) {
    const admin_user = await verificarAdmin()
    if (admin_user) {
      const admin = getServiceRoleClient()
      const { data: sinAprobar, error: errorSinAprobar } = await admin
        .from('vendedores')
        .select(CAMPOS_TIENDA)
        .eq('slug', slug)
        .is('cerrada_en', null)
        .maybeSingle()
      if (errorSinAprobar) console.error('[tienda/vendedor-preview]', errorSinAprobar.message)
      if (sinAprobar) {
        vendedor = sinAprobar
        esPrevisualizacion = true
      }
    }
  }

  if (!vendedor) notFound()

  // En pausa: nombre, logo y el mensaje que dejó. Ni productos, ni horarios,
  // ni dirección, ni nada más (la base igual no devolvería sus productos).
  if (tiendaPausada(vendedor) && !esPrevisualizacion) {
    return (
      <TiendaPausada
        nombre={vendedor.nombre_negocio}
        logoUrl={vendedor.logo_url}
        portadaUrl={vendedor.portada_url}
        mensaje={vendedor.mensaje_pausa}
      />
    )
  }

  const clienteProductos = esPrevisualizacion ? getServiceRoleClient() : supabase
  const { data: productos, error: errorProductos } = await clienteProductos
    .from('productos')
    .select(`
      id, nombre, precio, precio_anterior,
      media:producto_media(url, es_principal, orden)
    `)
    .eq('vendedor_id', vendedor.id)
    .eq('estado', 'activo')
    .order('creado_en', { ascending: false })
  if (errorProductos) console.error('[tienda/productos]', errorProductos.message)

  // Las primeras reseñas, por el servidor (resenas no tiene permisos para el
  // navegador): solo el apodo de hoy, las estrellas, el texto y la fecha.
  // Si falla, la página lo dice en la sección (no una lista vacía).
  const puntaje = puntajeDe(vendedor.puntaje)
  let resenas = { resenas: [], hayMas: false, error: false }
  if (puntaje.cantidad > 0) {
    const lista = await resenasPublicadas(getServiceRoleClient(), vendedor.id)
    if (lista.error) {
      console.error('[tienda/resenas]', vendedor.id, lista.error.message)
      resenas = { resenas: [], hayMas: false, error: true }
    } else {
      resenas = { resenas: lista.resenas, hayMas: lista.hayMas, error: false }
    }
  }

  return (
    <>
      {esPrevisualizacion && (
        <div
          style={{
            position: 'sticky', top: 0, zIndex: 940,
            backgroundColor: '#f1f29f', color: '#5a5c00',
            fontFamily: "'Inter', sans-serif", fontSize: '13px', fontWeight: 500,
            textAlign: 'center', padding: '10px 16px',
          }}
        >
          {vendedor.bloqueado
            ? 'Vista previa · esta tienda está bloqueada y no se ve en público'
            : 'Vista previa · esta tienda todavía no está publicada'}
        </div>
      )}
      {/* El link propio (?de=tienda): la marca de 48 horas. No en la vista
          previa del admin ni en la pausada (que sale arriba): ahí no se compra. */}
      {!esPrevisualizacion && <MarcaLinkTienda vendedorId={vendedor.id} />}
      <TiendaContent
        vendedor={vendedor}
        productos={productos || []}
        puntaje={puntaje}
        resenas={resenas}
      />
    </>
  )
}
