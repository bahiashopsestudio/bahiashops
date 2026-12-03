'use client'

// El campo del link en el alta (paso 1, debajo del nombre):
// «¿Cómo querés que sea tu web?» bahiashops.com.ar/<link>. Textos y estados
// del mockup («El link de la tienda», vistas 1 a 3), con el estilo del
// formulario. También para cambiar el link desde el panel (vistas 5 y 7):
// ahí va sin etiqueta ni ayuda, y el link que ya tiene la tienda se ve como
// «es tu link actual» (useRevisionLink({ propio: true, actual })).
//
// useRevisionLink pregunta a /api/tiendas/link si está libre: 400 ms después
// de la última tecla, o enseguida (demora 0) al salir del campo, del nombre o
// con Enter. Solo vale la última respuesta. Lo que se ve sin ir al servidor
// (corto, solo números, reservado de la lista) se resuelve acá mismo.
//
// Esto solo avisa: la base vuelve a revisar el link al crear la tienda.

import { useCallback, useEffect, useRef, useState } from 'react'
import { AVISOS_LINK, normalizarLink, problemaDeLink, tipoReservado } from '@/lib/linkTienda'
import { inputClasses, ayudaClasses, fuenteAyuda } from '@/lib/estilosVendedor'

// estado: vacio | revisando | disponible | actual | en_uso | no_disponible |
//         corto | numeros | largo | formato | sin_conexion | limite
//         y, solo en el admin, reservado (asignable) | ruta
// link: el link al que corresponde el estado.
export const REVISION_VACIA = { estado: 'vacio', link: '', sugerencias: [] }

const DEMORA_MS = 400
// Estados que se vuelven a pedir aunque el link no haya cambiado.
const PARA_REINTENTAR = ['vacio', 'sin_conexion', 'limite']

const AVISO_LIMITE = 'Revisaste muchos links seguidos. Esperá un rato y probá de nuevo.'

// propio: lo pregunta una tienda que ya existe (para cambiar su link); actual:
// el link que tiene hoy. inicial: una revisión que ya se hizo (la tarjeta de
// Mis datos llega con la respuesta). vendedorAdmin: el admin le busca link a
// esa tienda; pregunta a /api/admin/vendedores/<id>/link, que distingue el
// reservado (asignable) de la ruta del sitio, y los reservados no se
// resuelven acá.
export function useRevisionLink({ propio = false, actual: linkActual = '', inicial = null, vendedorAdmin = null } = {}) {
  const [revision, setRevision] = useState(() => ({ ...REVISION_VACIA, ...inicial }))
  const propioRef = useRef({ propio, linkActual, vendedorAdmin })
  useEffect(() => { propioRef.current = { propio, linkActual, vendedorAdmin } }, [propio, linkActual, vendedorAdmin])
  const actual = useRef({ ...REVISION_VACIA, ...inicial })
  const temporizador = useRef(null)
  const pendiente = useRef(null)
  const vuelta = useRef(0)

  const poner = useCallback((r) => {
    actual.current = r
    setRevision(r)
  }, [])

  useEffect(() => () => clearTimeout(temporizador.current), [])

  const consultar = useCallback(async (valor, nombre, silencioso, n) => {
    const problema = problemaDeLink(valor)
    if (problema) return poner({ estado: problema, link: valor, sugerencias: [] })
    const { propio: esPropio, linkActual: suyo, vendedorAdmin: delAdmin } = propioRef.current
    if (!delAdmin && tipoReservado(valor)) return poner({ estado: 'no_disponible', link: valor, sugerencias: [] })
    if ((esPropio || delAdmin) && suyo && valor === suyo) return poner({ estado: 'actual', link: valor, sugerencias: [] })

    try {
      const params = new URLSearchParams({ link: valor, nombre: nombre || '' })
      if (esPropio) params.set('propio', '1')
      const direccion = delAdmin
        ? `/api/admin/vendedores/${encodeURIComponent(delAdmin)}/link?${new URLSearchParams({ link: valor })}`
        : `/api/tiendas/link?${params}`
      const res = await fetch(direccion, { cache: 'no-store' })
      if (n !== vuelta.current) return
      if (res.status === 429) return poner({ estado: 'limite', link: valor, sugerencias: [] })
      if (!res.ok) throw new Error(String(res.status))
      const datos = await res.json()
      if (n !== vuelta.current) return
      let estado = datos.estado
      // Un link que no pasa la moderación se ve como «no disponible»: no se
      // dice por qué.
      if (estado === 'invalido') estado = datos.motivo === 'moderacion' ? 'no_disponible' : (datos.motivo || 'formato')
      poner({ estado, link: valor, sugerencias: Array.isArray(datos.sugerencias) ? datos.sugerencias : [] })
    } catch {
      if (n !== vuelta.current || silencioso) return
      poner({ estado: 'sin_conexion', link: valor, sugerencias: [] })
    }
  }, [poner])

  // valor: el link ya sin guion final. Opciones:
  //   nombre     el nombre del emprendimiento (para la sugerencia con guiones)
  //   demora     ms hasta preguntar (400 al escribir; 0 = enseguida)
  //   silencioso no muestra «Revisando…» ni el error de conexión (deja el
  //              aviso que hay: la vuelta al paso 1 por la carrera)
  //   siCambio   no vuelve a preguntar si ese mismo link ya tiene respuesta
  const revisar = useCallback((valor, { nombre = '', demora = DEMORA_MS, silencioso = false, siCambio = false } = {}) => {
    const hecho = actual.current
    if (siCambio && pendiente.current === null && hecho.link === valor && !PARA_REINTENTAR.includes(hecho.estado)) return

    clearTimeout(temporizador.current)
    const n = ++vuelta.current
    if (!valor) {
      pendiente.current = null
      poner(REVISION_VACIA)
      return
    }
    if (!silencioso) poner({ estado: 'revisando', link: valor, sugerencias: [] })
    pendiente.current = valor
    temporizador.current = setTimeout(() => {
      pendiente.current = null
      consultar(valor, nombre, silencioso, n)
    }, demora)
  }, [consultar, poner])

  // Muestra un estado sin preguntar (lo que contestó la base al crear la tienda).
  const mostrar = useCallback((r) => {
    clearTimeout(temporizador.current)
    vuelta.current++
    pendiente.current = null
    poner({ ...REVISION_VACIA, ...r })
  }, [poner])

  return { revision, revisar, mostrar }
}

const VERDE = '#1a7a4c'
const ROJO = '#c2361f'

// Los del admin: un reservado se puede asignar; una ruta del sitio, nunca.
const AVISO_RESERVADO = 'Reservado: podés asignarlo'
const AVISO_RUTA = 'Es una página del sitio: no se puede usar.'

function Aviso({ revision, vistaPrevia, textoActual, avisos }) {
  const { estado } = revision
  if (estado === 'vacio') return null
  if (estado === 'revisando') {
    return <p className="m-0 text-[13px]" style={{ color: 'rgba(10,10,10,0.5)' }}>Revisando…</p>
  }
  if (estado === 'actual') {
    return <p className="m-0 text-[13px]" style={{ color: 'rgba(10,10,10,0.5)' }}>{textoActual}</p>
  }
  if (estado === 'reservado') {
    return <p className="m-0 text-[13px] font-medium" style={{ color: VERDE }}>✓ {AVISO_RESERVADO}</p>
  }
  if (estado === 'ruta') {
    return <p role="alert" className="m-0 text-[13px] font-medium" style={{ color: ROJO }}>✕ {AVISO_RUTA}</p>
  }
  if (avisos?.[estado]) {
    return <p role="alert" className="m-0 text-[13px] font-medium" style={{ color: ROJO }}>✕ {avisos[estado]}</p>
  }
  if (estado === 'disponible') {
    return (
      <>
        <p className="m-0 text-[13px] font-medium" style={{ color: VERDE }}>✓ {AVISOS_LINK.disponible}</p>
        {vistaPrevia && <p className="m-0 text-[13px] rounded-lg bg-white px-3 py-2.5" style={{ border: '1px dashed rgba(10,10,10,0.2)', overflowWrap: 'anywhere' }}>
          Tu tienda va a estar en <b className="font-semibold">bahiashops.com.ar/{revision.link}</b>
        </p>}
      </>
    )
  }
  if (estado === 'sin_conexion') {
    return <p role="alert" className="m-0 text-[13px] font-medium" style={{ color: ROJO }}>{AVISOS_LINK.sin_conexion}</p>
  }
  if (estado === 'limite') {
    return <p role="alert" className="m-0 text-[13px] font-medium" style={{ color: ROJO }}>{AVISO_LIMITE}</p>
  }
  const texto = AVISOS_LINK[estado] || AVISOS_LINK.formato
  return <p role="alert" className="m-0 text-[13px] font-medium" style={{ color: ROJO }}>✕ {texto}</p>
}

// etiqueta y ayuda: null para no mostrarlas (el panel). id: el del input, si
// hay más de un campo en la pantalla. vistaPrevia: «Tu tienda va a estar en…»
// debajo de «Disponible». textoActual: cómo se dice el link que ya tiene.
// avisos: textos propios para algún estado (el admin).
export default function CampoLink({
  ref, link, revision, onEscribir, onSalir, onElegir,
  id = 'campo-link', etiqueta = '¿Cómo querés que sea tu web? *',
  ayuda = 'Te recomendamos que pongas el nombre de tu proyecto y que no lo cambies.',
  vistaPrevia = true, autoFocus = false, textoActual = 'Es tu link actual', avisos = null,
}) {
  const mal = ['en_uso', 'no_disponible', 'ruta', 'corto', 'numeros', 'largo', 'formato'].includes(revision.estado)
  const bien = revision.estado === 'disponible' || revision.estado === 'reservado'
  const borde = mal ? '!border-red-400' : ''

  return (
    <div ref={ref} className="flex flex-col gap-1.5">
      {etiqueta && <label htmlFor={id} className="text-sm text-[#0a0a0a]/60 font-light">{etiqueta}</label>}
      {/* El prefijo es fijo: se escribe solo lo de después de la barra. */}
      <div
        className={`${inputClasses} flex items-stretch !p-0 overflow-hidden bg-white focus-within:border-[#0a0a0a] focus-within:ring-1 focus-within:ring-[#0a0a0a]/20 ${borde}`}
        style={bien ? { borderColor: VERDE } : undefined}
      >
        <span className="flex items-center pl-3 text-[#0a0a0a]/50 whitespace-nowrap select-none" aria-hidden="true">
          bahiashops.com.ar/
        </span>
        <input
          id={id}
          type="text"
          aria-label={etiqueta ? undefined : 'Tu link'}
          autoFocus={autoFocus}
          value={link}
          maxLength={60}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={`${ayuda ? `ayuda-${id} ` : ''}aviso-${id}`}
          aria-invalid={mal || undefined}
          onChange={(e) => onEscribir(normalizarLink(e.target.value))}
          onBlur={onSalir}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSalir() } }}
          className="flex-1 min-w-0 py-2.5 pr-3 pl-px bg-transparent outline-none border-0"
        />
      </div>
      {ayuda && (
        <span id={`ayuda-${id}`} className={ayudaClasses} style={fuenteAyuda}>
          {ayuda}
        </span>
      )}
      <div id={`aviso-${id}`} aria-live="polite" className="flex flex-col gap-1.5">
        <Aviso revision={revision} vistaPrevia={vistaPrevia} textoActual={textoActual} avisos={avisos} />
        {revision.estado === 'en_uso' && revision.sugerencias.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
            <span style={{ opacity: 0.6 }}>Probá con:</span>
            {revision.sugerencias.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onElegir(s)}
                className="rounded-full border border-[#0a0a0a]/20 bg-white px-[11px] py-[5px] text-[13px] cursor-pointer hover:border-[#0a0a0a] transition-colors"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
