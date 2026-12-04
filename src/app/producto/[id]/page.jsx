import { cache } from 'react'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { crearClientePublico } from '@/lib/supabase/publico'
import { soloProductosPublicados } from '@/lib/vendedoresPublicos'
import ProductoContent from './ProductoContent'
import MarcaLinkTienda from '@/components/MarcaLinkTienda'

// La ficha de un producto se arma acá, en el servidor (velocidad, tanda 3; el
// pendiente h18 de indexación): llega completa, sin "Cargando producto...", y
// con el contenido en el HTML para Google. En el navegador queda solo lo que
// depende de quien mira: el favorito, el carrito y la interfaz de "Denunciar".
//
// Sin loading.jsx a propósito: abriría un límite de Suspense, la respuesta
// arrancaría en streaming con status 200 y notFound() no podría devolver un
// 404 de verdad. Mientras llega la ficha queda a la vista la página anterior.
//
// Consulta con el cliente de sesión, sujeto a RLS:
//   · el público solo recibe productos activos de tiendas publicadas;
//   · la dueña ve también los suyos que no están activos (en revisión,
//     pausados, rechazados), y el admin los de cualquier tienda visible.
// Una tienda pausada, bloqueada, sin publicar o cerrada da 404 para todos.
// Como lee la sesión, la página es dinámica: Next la responde como privada y
// no se guarda en ninguna caché.

// Lo único que viaja al navegador del producto: estas columnas, nada de '*'
// (para la dueña, '*' traía el motivo de rechazo y los avisos de moderación).
// El usuario_id de la tienda se lee para saber si mira la dueña, pero no viaja.
const COLUMNAS = `
  id, nombre, descripcion, marca, precio, precio_anterior, estado, vendedor_id,
  categoria_id, tiempo_preparacion, tiene_variantes, propiedad_1_nombre,
  vendedores!inner(nombre_negocio, slug, usuario_id, estado_validacion, bloqueado, puntaje:puntajes_tiendas(cantidad, promedio)),
  media:producto_media(url, orden, es_principal),
  variantes:producto_variantes(id, propiedad_1_valor),
  categoria:categorias!categoria_id(nombre, slug)
`

// Una sola consulta por pedido: la comparten generateMetadata y la página.
const leerProducto = cache(async (id) => {
  // Un id que no es número ni llega a la base.
  if (!/^\d+$/.test(id)) return null

  const supabase = await createClient()
  const { data, error } = await soloProductosPublicados(
    supabase
      .from('productos')
      .select(COLUMNAS)
      .eq('id', id),
    'vendedores'
  ).maybeSingle()

  // Si la base falla no se puede decir que no existe: un 404 haría que Google
  // la saque del índice por una caída. Se corta con error (500, con la página
  // de error.jsx) y se puede reintentar.
  if (error) {
    console.error('[producto/servidor]', id, error.message)
    throw new Error('No se pudo leer el producto')
  }
  return data
})

// Las categorías del menú de la ficha (las activas, en orden). Son públicas:
// cliente público, sin sesión. Si fallan, la ficha sale igual con el menú sin
// categorías: no vale perder la ficha por el menú.
async function leerCategoriasDelMenu() {
  try {
    const { data, error } = await crearClientePublico()
      .from('categorias')
      .select('id, nombre, slug')
      .eq('activa', true)
      .order('orden')
    if (error) {
      console.error('[producto/categorias-menu]', error.message)
      return []
    }
    return data || []
  } catch (e) {
    console.error('[producto/categorias-menu]', e?.message)
    return []
  }
}

// Quién mira, para no ofrecerle "Denunciar" a la dueña de su propio producto.
// getClaims() verifica el token con la clave pública del proyecto (ES256), sin
// consultar la base. Si falla, se trata como visitante: en el peor caso la
// dueña ve "Denunciar", y la API igual no la deja denunciar lo propio.
async function idDeQuienMira() {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.auth.getClaims()
    if (error) return null
    return data?.claims?.sub || null
  } catch {
    return null
  }
}

// Para la galería y el carrito: por orden, como las cargó la tienda.
function fotosEnOrden(media) {
  return [...(media || [])]
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
    .map((m) => ({ url: m.url }))
}

// Los talles por id: es el orden en que se guardaron. (Que el id siga el
// orden de carga se arregla en la base con la tanda de stock: hoy
// privado.guardar_producto los inserta con un distinct que no lo garantiza.)
function variantesEnOrden(variantes) {
  return [...(variantes || [])]
    .sort((a, b) => a.id - b.id)
    .map((v) => ({ propiedad_1_valor: v.propiedad_1_valor }))
}

// Para la metadata (la imagen de Open Graph): la principal primero.
function fotoPrincipal(media) {
  const fotos = [...(media || [])].sort((a, b) =>
    (b.es_principal === true) - (a.es_principal === true) || (a.orden ?? 0) - (b.orden ?? 0)
  )
  return fotos[0]?.url || null
}

function resumen(texto, nombre, tienda) {
  const limpio = String(texto || '').replace(/\s+/g, ' ').trim()
  if (!limpio) return `${nombre}, de ${tienda}. En Bahía Shops, el marketplace de Bahía Blanca.`
  return limpio.length > 160 ? `${limpio.slice(0, 157).trimEnd()}...` : limpio
}

export async function generateMetadata({ params }) {
  const { id } = await params
  const producto = await leerProducto(id)
  // Sin fila la página llama a notFound(): esta metadata no se llega a usar.
  if (!producto) return {}

  const titulo = `${producto.nombre} — Bahía Shops`

  // Lo ve la dueña o el admin pero no el público: ni se indexa ni declara
  // canónica.
  if (producto.estado !== 'activo') {
    return { title: titulo, robots: { index: false, follow: false } }
  }

  const descripcion = resumen(producto.descripcion, producto.nombre, producto.vendedores.nombre_negocio)
  const foto = fotoPrincipal(producto.media)

  return {
    title: titulo,
    description: descripcion,
    alternates: { canonical: `/producto/${producto.id}` },
    openGraph: {
      title: titulo,
      description: descripcion,
      url: `/producto/${producto.id}`,
      siteName: 'Bahía Shops',
      locale: 'es_AR',
      type: 'website',
      ...(foto ? { images: [{ url: foto, alt: producto.nombre }] } : {}),
    },
  }
}

export default async function ProductoPage({ params }) {
  const { id } = await params
  const [producto, categorias, quienMira] = await Promise.all([
    leerProducto(id),
    leerCategoriasDelMenu(),
    idDeQuienMira(),
  ])
  if (!producto) notFound()

  const { vendedores, media, variantes, categoria, ...datos } = producto
  const esPropio = !!quienMira && vendedores.usuario_id === quienMira

  // El link propio (?de=tienda) deja la marca de la tienda del producto. Solo
  // si se puede comprar: la dueña o el admin viendo uno en revisión no cuentan.
  return (
    <>
      {producto.estado === 'activo' && <MarcaLinkTienda vendedorId={producto.vendedor_id} />}
      <ProductoContent
        producto={datos}
        fotos={fotosEnOrden(media)}
        variantes={variantesEnOrden(variantes)}
        vendedor={{
          nombre_negocio: vendedores.nombre_negocio,
          slug: vendedores.slug,
          puntaje: vendedores.puntaje,
        }}
        categoria={categoria || null}
        categorias={categorias}
        esPropio={esPropio}
      />
    </>
  )
}
