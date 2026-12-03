// Qué tienda hay detrás de bahiashops.com.ar/<link> (src/app/[slug]).
//
// Solo para el servidor. Con cache(): la metadata y la página la piden en el
// mismo request y la base se consulta una sola vez.
//
//   { tienda: null, consultada: false }  el link no puede ser de una tienda
//        (fuera de formato o una ruta del sitio): 404 sin ir a la base. Así
//        /favicon.ico, /xx o /mapa/ no cuestan una consulta.
//   { tienda: null, consultada: true }   formato válido, pero no hay una
//        tienda que se vea con ese link (no existe, sin publicar, bloqueada o
//        cerrada). La vista previa del admin todavía la puede buscar.
//   { tienda, consultada: true }         la tienda (también pausada).
//   { tienda: null, consultada: true, destino }  un link viejo: la tienda lo
//        cambió hace menos de 30 días y este lleva al nuevo (destino). Solo
//        si la tienda se ve en público (privado.resolver_link, 069).
//
// Un 'reservado' sí se consulta: el admin se lo puede asignar a una tienda.

import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getServiceRoleClient } from '@/lib/supabase/admin'
import { soloVendedoresConFicha } from '@/lib/vendedoresPublicos'
import { puedeSerTienda } from '@/lib/linkTienda'

// puntaje: cantidad y promedio de las reseñas publicadas (migración 037,
// lectura pública). Sin reseñas, la tienda no tiene fila y llega null.
export const CAMPOS_TIENDA = `
  id, nombre_negocio, slug, descripcion_corta, descripcion_larga,
  logo_url, portada_url, horarios_texto_libre, estado_validacion, bloqueado, pausada_en, mensaje_pausa,
  barrio:barrios(nombre),
  categoria:categorias(nombre, slug),
  puntaje:puntajes_tiendas(cantidad, promedio)
`

export const resolverLink = cache(async (link) => {
  if (!puedeSerTienda(link)) return { tienda: null, consultada: false }

  // Publicada, no bloqueada y no cerrada (soloVendedoresConFicha). El filtro
  // de cerrada también asegura una sola fila: una tienda cerrada conserva su
  // link, y después de 30 días otra abierta puede tener el mismo.
  const supabase = await createClient()
  const { data, error } = await soloVendedoresConFicha(
    supabase
      .from('vendedores')
      .select(CAMPOS_TIENDA)
      .eq('slug', link)
  ).maybeSingle()
  if (error) console.error('[tienda/vendedor]', error.message)
  if (data || error) return { tienda: data ?? null, consultada: true }

  // Ninguna tienda lo tiene hoy: ¿es el link anterior de una que lo cambió?
  // El historial no se lee desde el navegador: va con service_role.
  const { data: viejo, error: errorViejo } = await getServiceRoleClient()
    .rpc('rpc_resolver_link', { p_slug: link })
  if (errorViejo) console.error('[tienda/link-viejo]', errorViejo.message)
  return { tienda: null, consultada: true, destino: viejo?.destino || null }
})
