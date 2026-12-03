'use client'

// Mis datos: la tienda guardó un nombre nuevo. ¿Quiere que el link también
// cambie? (mockup-link-tienda.html, vista 7). El link nunca cambia solo: esta
// tarjeta solo pregunta, y «Cambiar mi link» lleva al bloque «Tu link» del
// panel con el link cargado, donde se leen las reglas antes de confirmar.
//
// La página la muestra solo si el link sugerido (el nombre con el normalizado
// del alta) ya se revisó y no es el que tiene, y si la tienda no está dentro
// de sus 30 días ni bloqueada (proponerLinkNuevo). Si el sugerido está libre,
// la pregunta y dos botones; si está tomado, además el campo con las
// sugerencias, como en el alta.
//
// Verde footer con texto celeste, como los mensajes de la marca.

import { useState } from 'react'
import CampoLink, { useRevisionLink } from '@/app/vendedor/nuevo/CampoLink'
import { limpiarFinal, linkDesdeNombre, problemaDeLink } from '@/lib/linkTienda'

const VERDE = '#015444'
const CELESTE = '#9cc3ea'

// Lo que hace falta para mostrar la tarjeta, o null. Pregunta a
// /api/vendedor/link-propio (link actual y 30 días) y a /api/tiendas/link (si
// el sugerido está libre). Nunca lanza: si algo falla, no hay tarjeta.
export async function proponerLinkNuevo(nombre) {
  const sugerido = linkDesdeNombre(nombre)
  if (!sugerido || problemaDeLink(sugerido)) return null
  try {
    const res = await fetch('/api/vendedor/link-propio', { cache: 'no-store' })
    if (!res.ok) return null
    const tienda = await res.json()
    if (!tienda.actual || tienda.actual === sugerido) return null
    if (tienda.proximoCambio && Date.parse(tienda.proximoCambio) > Date.now()) return null

    const params = new URLSearchParams({ link: sugerido, nombre, propio: '1' })
    const resLink = await fetch(`/api/tiendas/link?${params}`, { cache: 'no-store' })
    if (!resLink.ok) return null
    const revision = await resLink.json()
    let estado = revision.estado
    if (estado === 'invalido' && revision.motivo === 'moderacion') estado = 'no_disponible'
    if (!['disponible', 'en_uso', 'no_disponible'].includes(estado)) return null
    return {
      sugerido,
      actual: tienda.actual,
      nombre,
      revision: { estado, link: sugerido, sugerencias: Array.isArray(revision.sugerencias) ? revision.sugerencias : [] },
    }
  } catch {
    return null
  }
}

const BOTON = 'flex-1 whitespace-nowrap rounded-[4px] border px-2 py-3 text-sm font-medium transition-opacity cursor-pointer'

export default function TarjetaLinkNuevo({ ref, propuesta, onDejar, onCambiar }) {
  const { sugerido, actual, nombre } = propuesta
  const libre = propuesta.revision.estado === 'disponible'
  const [link, setLink] = useState(sugerido)
  const { revision, revisar } = useRevisionLink({ propio: true, actual, inicial: propuesta.revision })

  const elegido = limpiarFinal(link)
  const listo = revision.estado === 'disponible' && revision.link === elegido

  return (
    <div
      ref={ref}
      className="mb-6 flex flex-col"
      style={{ backgroundColor: VERDE, color: CELESTE, borderRadius: '12px', padding: '16px 18px', fontSize: '14px', lineHeight: 1.5, gap: '12px', scrollMarginTop: '96px' }}
    >
      <p className="m-0" style={{ overflowWrap: 'anywhere' }}>
        <b style={{ color: '#ffffff', fontWeight: 500 }}>Cambiaste el nombre de tu tienda.</b>{' '}
        {libre
          ? <>¿Querés que tu link también pase a ser bahiashops.com.ar/{sugerido}?</>
          : <>¿Querés que tu link también cambie? bahiashops.com.ar/{sugerido} no está libre: probá con otro.</>}
      </p>

      {!libre && (
        <div style={{ backgroundColor: '#ffffff', color: '#0a0a0a', borderRadius: '10px', padding: '14px' }}>
          <CampoLink
            id="campo-link-datos"
            etiqueta={null}
            ayuda={null}
            vistaPrevia={false}
            link={link}
            revision={revision}
            onEscribir={(v) => { setLink(v); revisar(limpiarFinal(v), { nombre }) }}
            onSalir={() => revisar(elegido, { nombre, demora: 0, siCambio: true })}
            onElegir={(s) => { setLink(s); revisar(s, { nombre, demora: 0 }) }}
          />
        </div>
      )}

      <div className="flex" style={{ gap: '8px' }}>
        <button
          type="button"
          onClick={onDejar}
          className={`${BOTON} hover:opacity-80`}
          style={{ backgroundColor: 'transparent', color: CELESTE, borderColor: CELESTE }}
        >
          Dejar el que tengo
        </button>
        <button
          type="button"
          onClick={() => { if (listo) onCambiar(elegido) }}
          disabled={!listo}
          className={`${BOTON} ${listo ? 'hover:opacity-90' : 'cursor-not-allowed'}`}
          style={{ backgroundColor: CELESTE, color: VERDE, borderColor: CELESTE, opacity: listo ? 1 : 0.4 }}
        >
          Cambiar mi link
        </button>
      </div>
    </div>
  )
}
