// Borrar de Storage los archivos de una tienda de prueba que se borró.
//
// La base (migración 031) borra las filas, pero los archivos viven en Storage:
//   · logos/<id>/      el logo        (lo sube Mi negocio)
//   · portadas/<id>/   la portada     (lo sube Mi negocio)
//   · productos/<id>/  las fotos de los productos y de sus variantes
//
// Solo para una tienda BORRADA (borrar tienda de prueba, desde el admin): se
// borra todo lo de las tres carpetas. Una tienda CERRADA conserva todos sus
// archivos (058): con cualquier otra acción, esto no toca nada.
//
// Es limpieza: nunca lanza y nunca deshace nada. Si algo falla queda en el log
// (los archivos huérfanos no se ven en ninguna página).

const LIMITE = 1000

// "https://…/storage/v1/object/public/productos/14/123-0.webp?v=1" -> "14/123-0.webp"
export function rutaEnBucket(url, bucket) {
  const texto = String(url ?? '')
  const marca = `/${bucket}/`
  const i = texto.indexOf(marca)
  if (i === -1) return null
  return texto.substring(i + marca.length).split('?')[0] || null
}

// Todos los archivos de una carpeta (un nivel, que es como se guardan).
async function listar(admin, bucket, carpeta) {
  const rutas = []
  for (let offset = 0; ; offset += LIMITE) {
    const { data, error } = await admin.storage.from(bucket).list(carpeta, { limit: LIMITE, offset })
    if (error) throw new Error(`no se pudo listar ${bucket}/${carpeta}: ${error.message}`)
    // Una "carpeta" adentro viene sin id: no es un archivo.
    for (const f of data || []) if (f?.name && f.id !== null) rutas.push(`${carpeta}/${f.name}`)
    if (!data || data.length < LIMITE) return rutas
  }
}

async function borrar(admin, bucket, rutas) {
  for (let i = 0; i < rutas.length; i += LIMITE) {
    const { error } = await admin.storage.from(bucket).remove(rutas.slice(i, i + LIMITE))
    if (error) throw new Error(`no se pudo borrar en ${bucket}: ${error.message}`)
  }
  return rutas.length
}

//   tienda  { id, accion: 'borrada' } (borrar_tienda_de_prueba). Con otra
//           acción no borra nada.
// Devuelve { borrados, errores } (cuántos archivos y cuántas carpetas fallaron).
export async function limpiarStorageTienda(admin, tienda) {
  const resultado = { borrados: 0, errores: 0 }
  const id = Number(tienda?.id)
  if (!Number.isInteger(id) || id <= 0) return resultado
  if (tienda.accion !== 'borrada') return resultado
  const etiqueta = `Storage de la tienda ${id} (${tienda.accion})`

  for (const bucket of ['logos', 'portadas']) {
    try {
      resultado.borrados += await borrar(admin, bucket, await listar(admin, bucket, String(id)))
    } catch (err) {
      resultado.errores++
      console.error(`${etiqueta}: ${err?.message || err}`)
    }
  }

  try {
    resultado.borrados += await borrar(admin, 'productos', await listar(admin, 'productos', String(id)))
  } catch (err) {
    resultado.errores++
    console.error(`${etiqueta}: ${err?.message || err}`)
  }

  console.log(`${etiqueta}: ${resultado.borrados} archivo(s) borrado(s)${resultado.errores ? `, ${resultado.errores} error(es)` : ''}.`)
  return resultado
}
