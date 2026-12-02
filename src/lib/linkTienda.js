// src/lib/linkTienda.js
// ─────────────────────────────────────────────────────────────────────────
// El link de cada tienda: bahiashops.com.ar/<link> (la columna
// vendedores.slug).
//
// Reglas (las mismas que la base, migración 069):
//   · entre 3 y 60 caracteres; los 3 del mínimo se cuentan sin guiones
//     ("a-b" es muy corto: el aviso promete "3 letras o números");
//   · solo minúsculas sin tildes, números y guiones: ^[a-z0-9]+(-[a-z0-9]+)*$
//     (sin guiones dobles, ni al principio, ni al final);
//   · al menos una letra;
//   · que no sea un nombre reservado (abajo).
//
// La base es la que decide: estas funciones avisan antes, para que la
// persona no llegue al final del alta con un link que la base va a rechazar.
// ─────────────────────────────────────────────────────────────────────────

export const LARGO_MINIMO_LINK = 3
export const LARGO_MAXIMO_LINK = 60
export const FORMATO_LINK = /^[a-z0-9]+(-[a-z0-9]+)*$/

// El normalizado del mockup («El link de la tienda»), tal cual: minúsculas,
// sin tildes, ñ → n, fuera todo lo que no sea letra, número o guion, sin
// guiones dobles ni al principio, y recortado a 60. El guion del final NO se
// saca acá: mientras la persona escribe, tiene que poder tipear "pan-de".
// Se saca con limpiarFinal, al salir del campo.
export function normalizarLink(texto) {
  return String(texto ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ñ/g, 'n').replace(/[^a-z0-9-]+/g, '').replace(/-{2,}/g, '-').replace(/^-+/, '')
    .slice(0, LARGO_MAXIMO_LINK)
}

export function limpiarFinal(link) {
  return String(link ?? '').replace(/-+$/, '')
}

// El link que se arma solo desde el nombre: todo junto, sin los espacios.
//   «Pan de la Abuela» → pandelaabuela
// Los guiones se respetan solo si la persona los escribió en el nombre.
export function linkDesdeNombre(nombre) {
  return limpiarFinal(normalizarLink(nombre))
}

// Qué le falta a un link para ser válido, sin mirar si está libre:
//   null | 'corto' | 'numeros' | 'largo' | 'formato'
export function problemaDeLink(link) {
  const texto = String(link ?? '')
  if (texto.replace(/-/g, '').length < LARGO_MINIMO_LINK) return 'corto'
  if (!/[a-z]/.test(texto)) return 'numeros'
  if (texto.length > LARGO_MAXIMO_LINK) return 'largo'
  if (!FORMATO_LINK.test(texto)) return 'formato'
  return null
}

// Los avisos del campo del link (mockup, vistas 1 a 3), sin el ✓ / ✕.
export const AVISOS_LINK = {
  disponible: 'Disponible',
  en_uso: 'Ya lo usa otra tienda',
  no_disponible: 'Este nombre no está disponible. Probá con otro.',
  corto: 'Tiene que tener al menos 3 letras o números.',
  numeros: 'Tiene que tener al menos una letra.',
  largo: 'Puede tener hasta 60 letras, números o guiones.',
  formato: 'Solo puede tener letras sin tildes, números y guiones.',
  sin_conexion: 'No pudimos revisar el link. Probá de nuevo.',
}

// ── Nombres reservados ────────────────────────────────────────────────────
// La misma lista está en la base (privado.links_reservados, migración 069).
// Si se toca acá, se toca allá: scripts/probar-link-tienda.mjs revisa que
// cada carpeta de src/app y de public/ esté en RUTAS_DEL_SITIO.
//
// RUTAS_DEL_SITIO: páginas y carpetas que existen hoy (más las redirecciones
// de next.config). Una carpeta fija le gana a la tienda, así que estos no se
// asignan nunca, ni siquiera el admin, y la página de la tienda responde 404
// sin consultar la base.
export const RUTAS_DEL_SITIO = [
  // carpetas de src/app
  'actualizar-contrasena', 'admin', 'api', 'auth', 'bienvenida', 'buscar', 'carrito', 'categoria',
  'categorias', 'checkout', 'coleccion', 'compra', 'entrar', 'favoritos', 'local-shops', 'mapa',
  'mis-direcciones', 'mis-pedidos', 'perfil', 'privacidad', 'producto', 'recuperar-contrasena',
  'resenas', 'servicios', 'sobre-nosotros', 'terminos', 'tesoros', 'tienda', 'valor', 'vendedor', 'vender',
  // redirecciones de next.config
  'login', 'registro',
  // carpetas de public/
  'email', 'fonts', 'icons', 'images', 'mail',
]

// RESERVADOS: no los puede elegir una tienda; solo los asigna el admin.
export const RESERVADOS = [
  // existentes que no son carpeta (hoy la carpeta es /valor)
  'valores', 'colecciones',
  // contenido
  'capsulas', 'capsula', 'blog', 'notas', 'revista', 'novedades', 'historias', 'guias', 'prensa',
  'eventos', 'ferias', 'agenda',
  // compras y promos
  'ofertas', 'promos', 'promociones', 'descuentos', 'cupones', 'rebajas', 'regalos', 'tarjeta-regalo',
  'envios', 'retiro', 'pagos', 'compras', 'ventas', 'pedido',
  // directorios
  'tiendas', 'marcas', 'emprendedores', 'emprendimientos', 'locales', 'barrios', 'barrio', 'zonas',
  'ciudad', 'ciudades', 'vendedores', 'productos', 'resena',
  // servicios
  'servicio', 'oficios', 'profesionales', 'turnos', 'presupuestos',
  // planes
  'planes', 'precios', 'plan', 'basico', 'pro', 'suscripcion',
  // ayuda
  'ayuda', 'preguntas-frecuentes', 'faq', 'contacto', 'soporte', 'como-funciona', 'como-comprar',
  'como-vender',
  // institucional y legal
  'nosotros', 'quienes-somos', 'equipo', 'trabajo', 'empleo', 'legal', 'cookies', 'arrepentimiento',
  'defensa-del-consumidor', 'reclamos', 'denuncias', 'seguridad', 'moderacion',
  // cuenta
  'cuenta', 'mi-cuenta', 'ingresar', 'registrarse', 'salir', 'logout', 'configuracion', 'ajustes',
  'notificaciones', 'mensajes', 'chat', 'pedidos', 'seguidos', 'siguiendo', 'deseos',
  // inglés
  'shop', 'shops', 'store', 'about', 'help', 'account', 'cart', 'search', 'home', 'sell',
  // técnicos
  'www', 'app', 'static', 'assets', 'img', 'media', 'cdn', 'uploads', 'public', 'files', 'docs',
  'status', 'dev', 'test', 'staging', 'webhook', 'webhooks', 'oauth', 'callback', 'sitemap', 'rss',
  'feed', 'robots', 'favicon', 'manifest', 'null', 'undefined', 'root', 'sistema', 'correo', 'icon',
  'opengraph-image', 'apple-icon', 'twitter-image', 'well-known',
  // marca (los protegidos: bahiashops, bahia-shops, bshops, localshops, oficial; local-shops es ruta)
  'bahiashops', 'bahia-shops', 'bshops', 'localshops', 'bahia', 'oficial', 'staff', 'administrador',
  'administracion',
]

const TIPO = new Map([
  ...RESERVADOS.map((s) => [s, 'reservado']),
  ...RUTAS_DEL_SITIO.map((s) => [s, 'ruta']),
])

// 'ruta' | 'reservado' | null
export function tipoReservado(link) {
  return TIPO.get(String(link ?? '')) ?? null
}

// Qué dice un error de la base al crear la tienda sobre el link:
//   'en_uso'        otra tienda lo tiene (BS409, o el índice único de slug)
//   'no_disponible' reservado, o de otra tienda dentro de sus 30 días (BS410)
//   'formato'       el check de formato de la 069 (23514)
//   null            el error no es del link
export function problemaDelLinkEnLaBase(error) {
  if (!error) return null
  const texto = `${error.message || ''} ${error.details || ''}`
  if (error.code === 'BS409') return 'en_uso'
  if (error.code === 'BS410') return 'no_disponible'
  if (error.code === '23505' && /slug/.test(texto)) return 'en_uso'
  if (error.code === '23514' && /slug/.test(texto)) return 'formato'
  return null
}
