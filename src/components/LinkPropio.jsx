'use client'

// El bloque "Tu link" de Mi negocio (/vendedor/perfil). Sigue el mockup aprobado
// (mockup-tanda-a2.html). Los datos los trae la página de
// /api/vendedor/link-propio: { link, ventasPorLink, vendidoPorLink, ahorro, especial,
// actual, anterior, anteriorHasta, proximoCambio }.
//
//   · apagado: la tienda sin publicar o en pausa. Siempre igual, sin botón de
//     copiar, sin números y sin flechita, aunque haya quedado minimizado.
//   · abierto o minimizado: lo que eligió la tienda (se guarda en la base,
//     migración 043).
//
// Si la tienda está bloqueada, la página no lo muestra.
//
// Cambiar el link (mockup-link-tienda.html, vistas 5 y 6): «Cambiar mi link»
// al final del bloque abre ahí mismo el campo del alta con las reglas, que se
// leen siempre antes de confirmar. Después del cambio, mientras el link
// anterior lleva a la tienda, el aviso con la fecha; y en lugar de «Cambiar
// mi link», cuándo puede volver a cambiarlo. Minimizado no se ofrece. La
// tarjeta de Mis datos llega con un link ya elegido (linkSugerido): el bloque
// se abre con el cambio y ese link cargado. También en el apagado: una tienda
// pendiente o en pausa puede cambiarlo.

import { useEffect, useRef, useState } from 'react'
import CopiarLink from '@/components/CopiarLink'
import CampoLink, { useRevisionLink } from '@/app/vendedor/nuevo/CampoLink'
import { formatearMonto } from '@/lib/montos'
import { textoPorcentaje, ultimoDiaQueVale } from '@/lib/comision'
import { fechaLarga } from '@/lib/fechas'
import { limpiarFinal } from '@/lib/linkTienda'
import { btnNegro, btnNegroInactivo, btnLinea } from '@/lib/estilosVendedor'

const VERDE = '#015444'
const CELESTE = '#9cc3ea'

const FUENTE_TEXTO = { fontFamily: 'Poppins, sans-serif', fontWeight: 300 }
const FUENTE_TITULO = { fontFamily: 'Fraunces, serif', fontWeight: 500, lineHeight: 1.2 }
const EYEBROW = { fontSize: '10px', textTransform: 'uppercase', letterSpacing: '2px' }

const TITULO = 'Que te compren por tu link te cuesta la mitad'
const AZUL = '#4164fe'
const ROJO = '#c2361f'

function Flecha({ arriba }) {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"
      style={{ transform: arriba ? 'rotate(180deg)' : undefined }}>
      <path d="m5 8 5 5 5-5" />
    </svg>
  )
}

// La flechita: redonda, con un fondo apenas más claro con el mouse encima.
function BotonFlecha({ arriba, etiqueta, onClick }) {
  const [encima, setEncima] = useState(false)
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={etiqueta}
      aria-expanded={arriba}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') setEncima(true) }}
      onPointerLeave={() => setEncima(false)}
      className="flex items-center justify-center shrink-0 rounded-full cursor-pointer"
      style={{
        width: '32px', height: '32px', border: 'none', color: CELESTE,
        backgroundColor: encima ? 'rgba(156,195,234,0.15)' : 'transparent',
      }}
    >
      <Flecha arriba={arriba} />
    </button>
  )
}

// El link sin el https://, con el ?de=tienda en celeste.
function TextoLink({ link }) {
  const [ruta, parametro] = link.replace(/^https?:\/\//, '').split('?')
  return <>{ruta}<span style={{ color: CELESTE }}>?{parametro}</span></>
}

// Si el portapapeles falla, deja seleccionado el texto del link.
function seleccionar(elemento) {
  if (!elemento) return
  try {
    window.getSelection()?.selectAllChildren(elemento)
  } catch { /* se copia a mano igual */ }
}

// ¿Puede cambiar el link hoy? Necesita saber cuál tiene, y que hayan pasado
// los 30 días del último cambio. La base manda proximoCambio y anterior solo
// mientras están vigentes (privado.link_de_tienda, 069).
function puedeCambiar(datos) {
  return Boolean(datos?.actual && !datos.proximoCambio)
}

function esperaVigente(datos) {
  return Boolean(datos?.actual && datos.proximoCambio)
}

const ERROR_CAMBIO = 'No pudimos cambiar tu link. Probá de nuevo en un rato.'
const AVISO_BLOQUEADA = 'Tu tienda está bloqueada: por ahora no podés cambiar tu link.'
const AVISO_CERRADA = 'Tu tienda está cerrada: no podés cambiar tu link.'

const REGLAS = (actual) => [
  <>Tu link anterior, <span style={{ overflowWrap: 'anywhere' }}>bahiashops.com.ar/{actual}</span>, va a seguir llevando a tu tienda durante 30 días. Actualizalo en tu Instagram, tus QR y donde lo hayas compartido.</>,
  <>Pasados los 30 días, otra tienda puede usarlo.</>,
  <>Vas a poder volver a cambiar tu link dentro de 30 días.</>,
]

// Vista 5: el campo del alta, las reglas y los botones, en una caja blanca
// dentro del bloque. «Cambiar mi link» queda apagado hasta «✓ Disponible».
function CambiarLink({ actual, inicial, onCancelar, onCambiado }) {
  const [link, setLink] = useState(inicial || actual)
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const { revision, revisar, mostrar } = useRevisionLink({ propio: true, actual })

  // Al abrir: el link actual se ve como «es tu link actual» (sin preguntar);
  // el que trae la tarjeta de Mis datos se revisa enseguida.
  useEffect(() => {
    revisar(limpiarFinal(inicial || actual), { demora: 0 })
  }, [revisar, inicial, actual])

  const elegido = limpiarFinal(link)
  const listo = revision.estado === 'disponible' && revision.link === elegido

  function escribir(valor) {
    setLink(valor)
    setError(null)
    revisar(limpiarFinal(valor))
  }

  async function confirmar() {
    if (!listo || enviando) return
    setEnviando(true)
    setError(null)
    try {
      const res = await fetch('/api/vendedor/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ link: elegido }),
      })
      const datos = await res.json().catch(() => ({}))
      switch (datos.estado) {
        case 'ok':
          onCambiado(datos)
          return
        case 'espera':
          setError(`Ya cambiaste tu link hace poco. Vas a poder cambiarlo de nuevo el ${fechaLarga(datos.proximoCambio)}.`)
          break
        case 'en_uso':
          mostrar({ estado: 'en_uso', link: elegido, sugerencias: Array.isArray(datos.sugerencias) ? datos.sugerencias : [] })
          break
        case 'no_disponible':
          mostrar({ estado: 'no_disponible', link: elegido })
          break
        case 'mismo':
          mostrar({ estado: 'actual', link: elegido })
          break
        case 'invalido':
          mostrar({ estado: datos.motivo || 'formato', link: elegido })
          break
        case 'bloqueada':
          setError(AVISO_BLOQUEADA)
          break
        case 'cerrada':
          setError(AVISO_CERRADA)
          break
        default:
          setError(datos.error || ERROR_CAMBIO)
      }
    } catch {
      setError(ERROR_CAMBIO)
    }
    setEnviando(false)
  }

  return (
    <div className="flex flex-col" style={{ backgroundColor: '#ffffff', color: '#0a0a0a', borderRadius: '12px', padding: '18px', gap: '10px', fontFamily: "'Inter', sans-serif" }}>
      <p className="m-0" style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(10,10,10,0.55)' }}>Cambiar tu link</p>
      <CampoLink
        id="campo-link-panel"
        etiqueta={null}
        ayuda={null}
        vistaPrevia={false}
        autoFocus
        link={link}
        revision={revision}
        onEscribir={escribir}
        onSalir={() => revisar(elegido, { demora: 0, siCambio: true })}
        onElegir={(s) => { setLink(s); setError(null); revisar(s, { demora: 0 }) }}
      />
      <ul className="p-0 flex flex-col" style={{ listStyle: 'none', fontSize: '13px', lineHeight: 1.5, gap: '8px', margin: '6px 0 4px' }}>
        {REGLAS(actual).map((texto, i) => (
          <li key={i} className="flex" style={{ gap: '8px' }}>
            <span aria-hidden="true" className="shrink-0 rounded-full" style={{ width: '6px', height: '6px', backgroundColor: AZUL, marginTop: '7px' }} />
            <span>{texto}</span>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="m-0 text-[13px] font-medium" style={{ color: ROJO }}>{error}</p>}
      <div className="flex" style={{ gap: '8px' }}>
        <button type="button" onClick={onCancelar} className={`${btnLinea} flex-1 px-2 py-3 whitespace-nowrap`}>Cancelar</button>
        <button
          type="button"
          onClick={confirmar}
          disabled={!listo || enviando}
          className={`${listo && !enviando ? btnNegro : btnNegroInactivo} flex-1 px-2 py-3 whitespace-nowrap`}
        >
          {enviando ? 'Cambiando…' : 'Cambiar mi link'}
        </button>
      </div>
    </div>
  )
}

// Vista 6: el link anterior todavía lleva a la tienda. Mismo estilo que el de
// la comisión especial; la fecha, sin año y en hora de Argentina.
function AvisoAnterior({ datos }) {
  if (!datos.anterior || !datos.anteriorHasta) return null
  return (
    <div style={{ backgroundColor: CELESTE, color: VERDE, borderRadius: '10px', padding: '11px 14px', fontSize: '13px', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
      Tu link anterior, <b style={{ fontWeight: 600 }}>bahiashops.com.ar/{datos.anterior}</b>, lleva a tu tienda hasta el{' '}
      <b style={{ fontWeight: 600 }}>{fechaLarga(datos.anteriorHasta)}</b>. Acordate de cambiarlo donde lo hayas compartido.
    </div>
  )
}

// La última línea del bloque: «Cambiar mi link», o cuándo puede volver a
// cambiarlo (vista 6). claro: sobre el verde; si no, sobre el gris del apagado.
function PieCambio({ datos, claro, onAbrir }) {
  if (esperaVigente(datos)) {
    return (
      <p className="m-0" style={{ fontSize: '11.5px', fontWeight: 300, color: claro ? 'rgba(156,195,234,0.6)' : 'rgba(10,10,10,0.45)' }}>
        Vas a poder cambiar tu link de nuevo el {fechaLarga(datos.proximoCambio)}.
      </p>
    )
  }
  if (!puedeCambiar(datos)) return null
  return (
    <button
      type="button"
      onClick={onAbrir}
      className="self-start p-0 cursor-pointer underline"
      style={{ background: 'none', border: 'none', fontSize: '12.5px', textUnderlineOffset: '2px', color: claro ? CELESTE : 'rgba(10,10,10,0.6)' }}
    >
      Cambiar mi link
    </button>
  )
}

// El final del bloque: el cambio abierto, o la línea para abrirlo.
function Cambio({ datos, claro, cambio }) {
  if (cambio.abierto && puedeCambiar(datos)) {
    return (
      <CambiarLink
        actual={datos.actual}
        inicial={cambio.inicial}
        onCancelar={cambio.cerrar}
        onCambiado={cambio.alCambiar}
      />
    )
  }
  return <PieCambio datos={datos} claro={claro} onAbrir={cambio.abrir} />
}

function Apagado({ texto, datos, cambio }) {
  return (
    <div className="rounded-2xl flex flex-col" style={{ backgroundColor: '#f3f5f4', padding: '22px', gap: '14px' }}>
      <p className="m-0" style={{ ...EYEBROW, color: 'rgba(10,10,10,0.3)' }}>Tu link</p>
      <h3 className="m-0 text-[20px] md:text-[22px]" style={{ ...FUENTE_TITULO, color: 'rgba(10,10,10,0.55)' }}>{TITULO}</h3>
      <p className="m-0" style={{ ...FUENTE_TEXTO, fontSize: '13px', lineHeight: 1.6, color: 'rgba(10,10,10,0.45)' }}>{texto}</p>
      {datos && !datos.error && <Cambio datos={datos} claro={false} cambio={cambio} />}
    </div>
  )
}

function Minimizado({ datos, onAbrir }) {
  const textoLink = useRef(null)
  // Minimizado, el link no se ve: si el portapapeles falla, aparece para poder
  // seleccionarlo.
  const [mostrarLink, setMostrarLink] = useState(false)

  useEffect(() => {
    if (mostrarLink) seleccionar(textoLink.current)
  }, [mostrarLink])

  function alFallar() {
    setMostrarLink(true)
    seleccionar(textoLink.current)
  }

  return (
    <div className="flex items-center rounded-xl" style={{ backgroundColor: VERDE, padding: '8px 8px 8px 16px', gap: '10px' }}>
      <span className={`shrink-0 ${mostrarLink ? '' : 'flex-1'}`} style={{ ...EYEBROW, color: 'rgba(156,195,234,0.7)' }}>Tu link</span>
      <span ref={textoLink} className={`${mostrarLink ? 'block' : 'hidden'} flex-1 min-w-0 truncate`} style={{ fontSize: '12.5px', color: '#ffffff' }}>
        <TextoLink link={datos.link} />
      </span>
      {datos.especial && (
        <span className="shrink-0 rounded-full whitespace-nowrap" style={{ fontSize: '10.5px', fontWeight: 600, backgroundColor: CELESTE, color: VERDE, padding: '2px 8px' }}>
          {textoPorcentaje(Math.round(datos.especial.porcentaje * 100))} especial
        </span>
      )}
      <CopiarLink link={datos.link} variante="oscuro" onFallo={alFallar} />
      <BotonFlecha arriba={false} etiqueta="Abrir tu link" onClick={onAbrir} />
    </div>
  )
}

function Numero({ valor, texto, primero }) {
  return (
    <div className="flex flex-col min-w-0" style={{ gap: '2px', padding: primero ? '0 12px 0 0' : '0 12px', borderLeft: primero ? 'none' : '1px solid rgba(156,195,234,0.2)' }}>
      <b className="text-base md:text-[19px]" style={{ fontWeight: 600, color: '#ffffff', fontVariantNumeric: 'tabular-nums' }}>{valor}</b>
      <span style={{ fontSize: '11.5px', fontWeight: 300, lineHeight: 1.35, color: 'rgba(156,195,234,0.75)' }}>{texto}</span>
    </div>
  )
}

function Abierto({ datos, onMinimizar, cambio }) {
  const textoLink = useRef(null)
  const { especial, ventasPorLink } = datos

  return (
    <div className="relative rounded-2xl flex flex-col" style={{ backgroundColor: VERDE, padding: '22px 22px 20px', gap: '14px' }}>
      <div className="absolute" style={{ top: '14px', right: '14px' }}>
        <BotonFlecha arriba etiqueta="Minimizar tu link" onClick={onMinimizar} />
      </div>

      <p className="m-0" style={{ ...EYEBROW, color: 'rgba(156,195,234,0.65)' }}>Tu link</p>
      <h3 className="m-0 text-[20px] md:text-[22px]" style={{ ...FUENTE_TITULO, color: CELESTE, paddingRight: '36px' }}>{TITULO}</h3>
      <p className="m-0" style={{ ...FUENTE_TEXTO, fontSize: '13px', lineHeight: 1.6, color: 'rgba(156,195,234,0.85)' }}>
        Pegalo donde quieras: tu Instagram, tus historias, un WhatsApp. Si alguien entra por él y compra en tu tienda, pagás 2,5% de comisión en lugar de 5%.
      </p>

      <div className="flex items-center min-w-0" style={{ gap: '10px', backgroundColor: 'rgba(156,195,234,0.12)', borderRadius: '8px', padding: '6px 6px 6px 12px' }}>
        <span ref={textoLink} className="flex-1 min-w-0 truncate" style={{ fontSize: '13px', color: '#ffffff' }}>
          <TextoLink link={datos.link} />
        </span>
        <CopiarLink link={datos.link} variante="oscuro" onFallo={() => seleccionar(textoLink.current)} />
      </div>

      <AvisoAnterior datos={datos} />

      {especial && (
        <div style={{ backgroundColor: CELESTE, color: VERDE, borderRadius: '10px', padding: '11px 14px', fontSize: '13px', lineHeight: 1.5 }}>
          Tenés una <b style={{ fontWeight: 600 }}>comisión especial de {textoPorcentaje(Math.round(especial.porcentaje * 100))}</b>
          {especial.venceEn ? ` hasta el ${ultimoDiaQueVale(especial.venceEn)}.` : ', sin vencimiento.'}
          {' '}En cada venta se cobra la más baja entre esa y la normal.
        </div>
      )}

      {ventasPorLink > 0 ? (
        <div className="grid grid-cols-3" style={{ borderTop: '1px solid rgba(156,195,234,0.2)', paddingTop: '14px' }}>
          <Numero primero valor={ventasPorLink} texto={ventasPorLink === 1 ? 'venta por tu link' : 'ventas por tu link'} />
          <Numero valor={`$ ${formatearMonto(datos.vendidoPorLink)}`} texto="vendiste por tu link" />
          <Numero valor={`$ ${formatearMonto(datos.ahorro)}`} texto="te ahorraste en comisiones" />
        </div>
      ) : (
        <p className="m-0" style={{ ...FUENTE_TEXTO, borderTop: '1px solid rgba(156,195,234,0.2)', paddingTop: '14px', fontSize: '12.5px', lineHeight: 1.55, color: 'rgba(156,195,234,0.8)' }}>
          Todavía no vendiste por tu link. Cuando alguien entre por él y compre, lo vas a ver acá.
        </p>
      )}

      <p className="m-0" style={{ fontSize: '11.5px', fontWeight: 300, color: 'rgba(156,195,234,0.6)' }}>
        Cada vez que alguien lo toca, vale 48 horas. Compartilo seguido.
      </p>

      <Cambio datos={datos} claro cambio={cambio} />
    </div>
  )
}

// datos: lo de la ruta, o { error }. textoApagado: el motivo si el link no anda.
// linkSugerido: el link elegido en la tarjeta de Mis datos (abre el cambio con
// ese link cargado). onLinkCambiado(respuesta): la página pone el link nuevo
// en los datos (lo que devuelve POST /api/vendedor/link).
export default function BloqueLinkPropio({ datos, textoApagado, minimizado, onCambiarMinimizado, linkSugerido = null, onLinkCambiado }) {
  const [abierto, setAbierto] = useState(Boolean(linkSugerido))
  const [inicial, setInicial] = useState(linkSugerido)
  const cambio = {
    abierto,
    inicial,
    abrir: () => { setInicial(null); setAbierto(true) },
    cerrar: () => { setInicial(null); setAbierto(false) },
    alCambiar: (respuesta) => { setInicial(null); setAbierto(false); onLinkCambiado?.(respuesta) },
  }

  // No depende de la ruta: se ve aunque la ruta falle.
  if (textoApagado) return <Apagado texto={textoApagado} datos={datos} cambio={cambio} />
  if (!datos) return null

  if (datos.error) {
    return <p className="m-0" style={{ ...FUENTE_TEXTO, fontSize: '12px', color: 'rgba(10,10,10,0.45)' }}>{datos.error}</p>
  }

  return minimizado
    ? <Minimizado datos={datos} onAbrir={() => onCambiarMinimizado(false)} />
    : <Abierto datos={datos} onMinimizar={() => onCambiarMinimizado(true)} cambio={cambio} />
}
