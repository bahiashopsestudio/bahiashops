import { crearClientePublico } from '@/lib/supabase/publico'
import HomeContent from '@/components/HomeContent'
import {
  soloVendedoresPublicados,
  soloProductosPublicados,
} from '@/lib/vendedoresPublicos'

// La home vive en el grupo de rutas (home) — los paréntesis no salen en la URL,
// esto sigue siendo '/'. Está acá para que loading.jsx la acompañe sin abrir un
// límite de Suspense sobre el resto del sitio: ese límite arranca la respuesta
// en streaming y deja el status en 200, y entonces notFound() de las rutas de
// abajo no puede devolver un 404 de verdad.
//
// La canónica: acá se declara cuál de las dos direcciones (con www y sin www)
// es la buena. El path es relativo al metadataBase del layout raíz.
export const metadata = {
  alternates: { canonical: '/' },
}

// La home queda guardada y se rehace sola cada 5 minutos: Vercel le muestra a
// todos la última versión al instante y, vencida, la próxima visita dispara
// una nueva por detrás. Las acciones que cambian lo que se ve acá la rehacen
// al momento con rehacerHome() (src/lib/rehacerHome.js); estos 5 minutos son
// la red para lo que no avisa (logo o nombre de una tienda, puntajes, lo que
// se cambia desde el panel de Supabase). Tiene que ser un número escrito tal
// cual: Next no acepta 5 * 60 acá.
export const revalidate = 300

// Cuántos productos muestra el carrusel en «Todos» y en cada categoría.
const POR_CATEGORIA = 10

// Seguridad: lo que se arma acá lo ve cualquiera, así que se lee con el
// cliente público (anónimo, sin cookies, sujeto a RLS como un visitante):
// nunca queda guardado algo que solo ve la dueña de una tienda o el admin.
// Encima de RLS van los filtros de siempre (estado 'activo' y
// soloProductosPublicados / soloVendedoresPublicados).
//
// El !inner en el vendedor no es decorativo: sin él la tienda despublicada o
// bloqueada llega como vendedor null y el producto se muestra igual. El barrio
// viene dentro de la tienda.
const VENDEDOR = 'vendedor:vendedores!inner(id, nombre_negocio, slug, estado_validacion, bloqueado, barrio:barrios(nombre))'
const MEDIA = 'media:producto_media(url, es_principal, orden)'

// Si una consulta falla se corta con error en lugar de seguir con la sección
// vacía: así Next sigue mostrando la última home buena en vez de guardar una
// vacía por 5 minutos. (Contra: un `next build` con Supabase caído falla, porque
// la home se arma al publicar.)
function datosODeError(resultado, etiqueta) {
  if (resultado.error) {
    console.error(`[home/${etiqueta}]`, resultado.error.message)
    throw new Error(`No se pudo leer la home (${etiqueta})`)
  }
  return resultado.data || []
}

// A la página viaja solo la foto principal de cada producto (la misma que
// elegían las tarjetas en el navegador: la marcada principal o, si no hay, la
// de menor orden), y el nombre del barrio aparte.
function paraLaTarjeta(producto) {
  const media = producto.media || []
  const principal =
    media.find((m) => m.es_principal) ||
    [...media].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))[0]
  const { barrio, ...vendedor } = producto.vendedor || {}
  return {
    ...producto,
    media: principal ? [principal] : [],
    vendedor,
    barrioNombre: barrio?.nombre || null,
  }
}

// Los productos del carrusel: activos, de tiendas publicadas, los destacados
// primero y después los más nuevos. Con categoría, también los que la tienen
// como secundaria, con el mismo criterio que la página de la categoría
// (src/app/categoria/[slug]/CategoriaContent.jsx).
function consultaCarrusel(supabase, categoriaId = null) {
  let consulta = supabase
    .from('productos')
    .select(`
      id, nombre, precio, categoria_id, categoria_secundaria_id, creado_en, tiene_variantes, propiedad_1_nombre,
      variantes:producto_variantes(id),
      ${VENDEDOR},
      ${MEDIA}
    `)
    .eq('estado', 'activo')
  if (categoriaId !== null) {
    consulta = consulta.or(`categoria_id.eq.${categoriaId},categoria_secundaria_id.eq.${categoriaId}`)
  }
  return soloProductosPublicados(
    consulta
      .order('destacado', { ascending: false })
      .order('creado_en', { ascending: false })
  ).limit(POR_CATEGORIA)
}

export default async function Home() {
  const supabase = crearClientePublico()

  // ── Categorías activas ──
  // Apenas llegan, salen las consultas del carrusel por categoría, sin
  // esperar al resto: dos rondas en total, cada una en paralelo.
  const categoriasP = supabase
    .from('categorias')
    .select('id, nombre, slug, orden')
    .eq('activa', true)
    .order('orden')
    .then((r) => datosODeError(r, 'categorias'))

  const porCategoriaP = categoriasP.then(async (categorias) => {
    const listas = await Promise.all(
      categorias.map((c) =>
        consultaCarrusel(supabase, c.id).then((r) => datosODeError(r, `carrusel-${c.slug}`))
      )
    )
    return Object.fromEntries(
      categorias.map((c, i) => [c.id, listas[i].map(paraLaTarjeta)])
    )
  })

  const [
    categorias,
    porCategoria,
    recientes,
    elegidos,
    vendedoresMapa,
    todos,
    colecciones,
  ] = await Promise.all([
    categoriasP,
    porCategoriaP,

    // ── Productos recientes (activos, con foto principal y vendedor) ──
    soloProductosPublicados(
      supabase
        .from('productos')
        .select(`id, nombre, precio, precio_anterior, creado_en, ${VENDEDOR}, ${MEDIA}`)
        .eq('estado', 'activo')
        .order('creado_en', { ascending: false })
    ).limit(12).then((r) => datosODeError(r, 'productos-recientes')),

    // ── Elegidos de la semana (destacados) ──
    soloProductosPublicados(
      supabase
        .from('productos')
        .select(`
          id, nombre, precio, precio_anterior, tiene_variantes, propiedad_1_nombre,
          variantes:producto_variantes(id),
          ${VENDEDOR},
          ${MEDIA}
        `)
        .eq('estado', 'activo')
        .eq('destacado', true)
    ).limit(8).then((r) => datosODeError(r, 'productos-elegidos')),

    // ── Vendedores con ubicación (para el mapa) ──
    // Son las columnas públicas de 'vendedores': con «solo zona» la latitud y
    // la longitud ya son el centro redondeado de la zona (lo escribe
    // api/vendedor/ubicacion); el punto exacto vive en vendedores_privado,
    // que esto no lee.
    soloVendedoresPublicados(
      supabase
        .from('vendedores')
        .select('id, nombre_negocio, slug, latitud, longitud, direccion_visible, barrio_id, logo_url, descripcion_corta, puntaje:puntajes_tiendas(cantidad, promedio)')
        .not('latitud', 'is', null)
        .not('longitud', 'is', null)
    ).then((r) => datosODeError(r, 'vendedores-mapa')),

    // ── Carrusel: «Todos» ──
    consultaCarrusel(supabase).then((r) => datosODeError(r, 'carrusel-todos')),

    // ── Colecciones activas (cápsulas editoriales) ──
    supabase
      .from('colecciones')
      .select('id, nombre, slug, descripcion, imagen_url')
      .eq('activa', true)
      .order('orden')
      .then((r) => datosODeError(r, 'colecciones')),
  ])

  return (
    <HomeContent
      categorias={categorias}
      recientes={recientes.map(paraLaTarjeta)}
      elegidos={elegidos.map(paraLaTarjeta)}
      vendedoresMapa={vendedoresMapa}
      todos={todos.map(paraLaTarjeta)}
      porCategoria={porCategoria}
      colecciones={colecciones}
    />
  )
}
