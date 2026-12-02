import { SITIO_URL } from '@/lib/sitio'

// /robots.txt: qué no tiene que recorrer Google. Son las pantallas de cuenta,
// compra, paneles y la búsqueda con resultados (que además son noindex). Lo
// público y su lista completa están en /sitemap.xml.
//
// Cada pantalla va tres veces: '/checkout$' (esa dirección exacta),
// '/checkout?' (con parámetros: /checkout?vendedor=...) y '/checkout/' (lo que
// cuelga de ella). Un '/checkout' a secas es un prefijo y taparía también a
// las tiendas, que están en la raíz: /comprasdelbarrio, /vendedora-de-flores,
// /perfiles-de-aluminio...
const PANTALLAS_PRIVADAS = [
  '/admin',
  '/vendedor',
  '/carrito',
  '/checkout',
  '/compra',
  '/perfil',
  '/mis-pedidos',
  '/mis-direcciones',
  '/favoritos',
  '/bienvenida',
  '/actualizar-contrasena',
]

export default function robots() {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/',
        '/auth/',
        ...PANTALLAS_PRIVADAS.flatMap((ruta) => [`${ruta}$`, `${ruta}?`, `${ruta}/`]),
        '/buscar?',
      ],
    },
    sitemap: `${SITIO_URL}/sitemap.xml`,
  }
}
