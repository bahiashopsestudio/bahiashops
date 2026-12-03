'use client'

// El bloque «Link» del admin de una tienda: el link actual, su historial
// (leído desde el servidor) y el formulario para cambiarlo o asignarle un
// reservado. Todo por /api/admin/vendedores/[id]/link.
//
// El campo es el del alta (CampoLink), con la revisión del admin: un
// reservado se muestra como asignable; una ruta del sitio, uno en uso o uno
// de otra tienda dentro de sus 30 días, no. Antes de cambiar, una
// confirmación que repite qué va a pasar. Sin mail a la tienda.
//
// Si se llega con #link (el botón «Cambiar link» de Moderación), la página
// baja hasta acá cuando termina de cargar.

import { useCallback, useEffect, useRef, useState } from 'react'
import CampoLink, { useRevisionLink } from '@/app/vendedor/nuevo/CampoLink'
import { limpiarFinal, rutaTienda } from '@/lib/linkTienda'

const BOTON = { fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 500, borderRadius: '4px', padding: '8px 16px' }
const CAMPO = { border: '1px solid rgba(10,10,10,0.2)', borderRadius: '6px', padding: '8px 10px', fontSize: '13px' }
const ETIQUETA = { fontSize: '12px', color: 'rgba(10,10,10,0.6)' }
const CHICO = { fontSize: '12px', color: 'rgba(10,10,10,0.55)', margin: 0 }

const EMPEZO = {
  alta: 'Alta de la tienda',
  inicial: 'Ya lo tenía (069)',
  cambio: 'La tienda lo cambió',
  admin: 'Lo puso el admin',
}
const TERMINO = {
  cambio: 'La tienda lo cambió',
  admin: 'El admin lo cambió',
  cierre: 'Cierre de la tienda',
}

const AVISOS_ADMIN = {
  en_uso: 'Ya lo usa otra tienda.',
  no_disponible: 'Lo tuvo otra tienda hace menos de 30 días.',
}

const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const letras = (texto) => texto.replace(/[^\p{L}]/gu, '').length

function Historial({ filas }) {
  if (!filas.length) return <p style={CHICO}>Sin historial.</p>
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
        <thead>
          <tr style={{ textAlign: 'left', color: 'rgba(10,10,10,0.45)' }}>
            {['Link', 'Desde', 'Hasta', 'Por qué empezó', 'Por qué terminó', 'Redirigía', 'Libre desde'].map((t) => (
              <th key={t} style={{ fontWeight: 400, padding: '6px 8px 6px 0', whiteSpace: 'nowrap' }}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={`${f.slug}-${f.desde}-${i}`} style={{ borderTop: '1px solid rgba(10,10,10,0.06)' }}>
              <td style={{ padding: '6px 8px 6px 0', fontWeight: f.hasta ? 300 : 500, overflowWrap: 'anywhere' }}>{f.slug}{!f.hasta && ' (actual)'}</td>
              <td style={{ padding: '6px 8px 6px 0', whiteSpace: 'nowrap' }}>{fechaHora(f.desde)}</td>
              <td style={{ padding: '6px 8px 6px 0', whiteSpace: 'nowrap' }}>{f.hasta ? fechaHora(f.hasta) : '—'}</td>
              <td style={{ padding: '6px 8px 6px 0' }}>{EMPEZO[f.motivo_inicio] || f.motivo_inicio}</td>
              <td style={{ padding: '6px 8px 6px 0' }}>{f.motivo_fin ? (TERMINO[f.motivo_fin] || f.motivo_fin) : '—'}</td>
              <td style={{ padding: '6px 8px 6px 0' }}>{f.hasta ? (f.redirige ? 'Sí' : 'No') : '—'}</td>
              <td style={{ padding: '6px 8px 6px 0', whiteSpace: 'nowrap' }}>{f.libre_desde ? fechaHora(f.libre_desde) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function LinkAdmin({ vendedorId, nombre, estadoValidacion, onCambio }) {
  const caja = useRef(null)
  const [datos, setDatos] = useState(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [link, setLink] = useState('')
  const [motivo, setMotivo] = useState('')
  const [redirigir, setRedirigir] = useState(true)
  const [reservar, setReservar] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState('')
  const { revision, revisar, mostrar } = useRevisionLink({ actual: datos?.link || '', vendedorAdmin: vendedorId })

  // { datos } o { error }. No toca el estado: lo pone quien llama.
  const leer = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/vendedores/${vendedorId}/link`, { cache: 'no-store' })
      const cuerpo = await res.json().catch(() => ({}))
      if (!res.ok) return { error: cuerpo.error || 'No pudimos cargar el link.' }
      return { datos: cuerpo }
    } catch {
      return { error: 'No pudimos cargar el link.' }
    }
  }, [vendedorId])

  const cargar = useCallback(async () => {
    const r = await leer()
    if (r.datos) setDatos(r.datos)
    setErrorCarga(r.error || '')
  }, [leer])

  useEffect(() => {
    let vigente = true
    leer().then((r) => {
      if (!vigente) return
      if (r.datos) setDatos(r.datos)
      setErrorCarga(r.error || '')
    })
    return () => { vigente = false }
  }, [leer])

  // Desde Moderación (#link): bajar hasta el bloque cuando ya cargó.
  const cargado = Boolean(datos)
  useEffect(() => {
    if (cargado && window.location.hash === '#link') caja.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [cargado])

  const elegido = limpiarFinal(link)
  const asignable = ['disponible', 'reservado'].includes(revision.estado) && revision.link === elegido
  const listo = asignable && letras(motivo) >= 3

  function escribir(valor) {
    setLink(valor)
    setError('')
    setHecho('')
    setConfirmando(false)
    revisar(limpiarFinal(valor))
  }

  async function cambiar() {
    if (!listo || guardando) return
    setGuardando(true)
    setError('')
    try {
      const res = await fetch(`/api/admin/vendedores/${vendedorId}/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ link: elegido, motivo, redirigir, reservarAnterior: reservar }),
      })
      const cuerpo = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(cuerpo.error || 'No se pudo cambiar el link.')
        if (['en_uso', 'no_disponible', 'ruta', 'mismo'].includes(cuerpo.motivo)) {
          mostrar({ estado: cuerpo.motivo === 'mismo' ? 'actual' : cuerpo.motivo, link: elegido })
        }
        setConfirmando(false)
      } else {
        setHecho(`Listo: la tienda ahora está en bahiashops.com.ar/${cuerpo.link}.`)
        setLink('')
        setMotivo('')
        setRedirigir(true)
        setReservar(false)
        setConfirmando(false)
        mostrar({ estado: 'vacio', link: '' })
        onCambio?.(cuerpo.link)
        await cargar()
      }
    } catch {
      setError('No se pudo cambiar el link.')
      setConfirmando(false)
    }
    setGuardando(false)
  }

  if (errorCarga && !datos) {
    return (
      <div style={{ padding: '12px 0' }}>
        <p style={{ ...CHICO, color: '#a01020' }}>{errorCarga}</p>
        <button type="button" onClick={cargar} style={{ ...BOTON, marginTop: '8px', border: '1px solid #0a0a0a', backgroundColor: '#ffffff', cursor: 'pointer' }}>Reintentar</button>
      </div>
    )
  }
  if (!datos) return <p style={{ ...CHICO, padding: '12px 0' }}>Cargando…</p>

  const viejo = datos.link
  const consecuencias = [
    redirigir
      ? `bahiashops.com.ar/${viejo} va a llevar a bahiashops.com.ar/${elegido} durante 30 días.`
      : `bahiashops.com.ar/${viejo} deja de funcionar ya (da «no encontrada»).`,
    reservar
      ? `bahiashops.com.ar/${viejo} queda reservado: ninguna tienda lo va a poder usar.`
      : `Pasados los 30 días, otra tienda puede usar bahiashops.com.ar/${viejo}.`,
    revision.estado === 'reservado' ? `bahiashops.com.ar/${elegido} es un nombre reservado: se lo asignás a esta tienda.` : null,
    'No cuenta para el límite de 30 días de la tienda.',
    estadoValidacion === 'necesita_cambios' ? 'La tienda está en «necesita cambios»: vuelve a «pendiente».' : null,
    'No le mandamos mail: lo ve en su panel. Queda en la bitácora con el motivo.',
  ].filter(Boolean)

  return (
    <div ref={caja} id="link" className="flex flex-col" style={{ gap: '16px', padding: '14px 0', scrollMarginTop: '96px' }}>
      <div>
        <p style={{ ...ETIQUETA, margin: 0 }}>Link actual</p>
        <a href={`${rutaTienda(viejo)}?preview=1`} target="_blank" rel="noopener noreferrer"
          style={{ fontSize: '14px', fontWeight: 500, color: '#4164fe', textDecoration: 'underline', textUnderlineOffset: '3px', overflowWrap: 'anywhere' }}>
          bahiashops.com.ar/{viejo}
        </a>
      </div>

      <div>
        <p style={{ ...ETIQUETA, margin: '0 0 4px' }}>Historial</p>
        <Historial filas={datos.historial || []} />
      </div>

      <div className="flex flex-col" style={{ gap: '10px', borderTop: '1px solid rgba(10,10,10,0.06)', paddingTop: '14px' }}>
        <p style={{ fontSize: '13px', fontWeight: 500, margin: 0 }}>Cambiar o asignar el link</p>
        <CampoLink
          id="campo-link-admin"
          etiqueta="Link nuevo"
          ayuda={null}
          vistaPrevia={false}
          textoActual="Es el link actual"
          avisos={AVISOS_ADMIN}
          link={link}
          revision={revision}
          onEscribir={escribir}
          onSalir={() => revisar(elegido, { demora: 0, siCambio: true })}
          onElegir={(s) => escribir(s)}
        />
        <label className="flex flex-col" style={{ gap: '4px' }}>
          <span style={ETIQUETA}>Motivo (queda en la bitácora)</span>
          <input type="text" value={motivo} maxLength={300} onChange={(e) => { setMotivo(e.target.value); setConfirmando(false) }} style={CAMPO} />
        </label>
        <label className="flex items-start" style={{ gap: '8px', fontSize: '13px' }}>
          <input type="checkbox" checked={redirigir} onChange={(e) => { setRedirigir(e.target.checked); setConfirmando(false) }} style={{ marginTop: '3px' }} />
          Que el link anterior lleve al nuevo durante 30 días
        </label>
        <label className="flex items-start" style={{ gap: '8px', fontSize: '13px' }}>
          <input type="checkbox" checked={reservar} onChange={(e) => { setReservar(e.target.checked); setConfirmando(false) }} style={{ marginTop: '3px' }} />
          <span>Reservar el link anterior para que nadie lo use <span style={{ color: 'rgba(10,10,10,0.45)' }}>(para links ofensivos)</span></span>
        </label>

        {error && <p role="alert" style={{ ...CHICO, color: '#a01020' }}>{error}</p>}
        {hecho && <p style={{ ...CHICO, color: '#1a7a4a' }}>{hecho}</p>}

        {confirmando ? (
          <div style={{ backgroundColor: '#fef3c7', borderRadius: '6px', padding: '12px 14px', fontSize: '13px', lineHeight: 1.5 }}>
            <p style={{ margin: '0 0 6px', fontWeight: 500, overflowWrap: 'anywhere' }}>
              ¿Cambiar el link de {nombre} de bahiashops.com.ar/{viejo} a bahiashops.com.ar/{elegido}?
            </p>
            <ul style={{ margin: '0 0 10px', paddingLeft: '18px', listStyle: 'disc' }}>
              {consecuencias.map((c) => <li key={c} style={{ overflowWrap: 'anywhere' }}>{c}</li>)}
            </ul>
            <div className="flex" style={{ gap: '8px' }}>
              <button type="button" onClick={cambiar} disabled={guardando}
                style={{ ...BOTON, border: 'none', backgroundColor: '#0a0a0a', color: '#ffffff', cursor: guardando ? 'wait' : 'pointer' }}>
                {guardando ? 'Cambiando…' : 'Sí, cambiar link'}
              </button>
              <button type="button" onClick={() => setConfirmando(false)} disabled={guardando}
                style={{ ...BOTON, border: '1px solid rgba(10,10,10,0.2)', backgroundColor: '#ffffff', color: '#0a0a0a', cursor: 'pointer' }}>
                Volver
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button type="button" onClick={() => setConfirmando(true)} disabled={!listo}
              style={{ ...BOTON, border: 'none', backgroundColor: listo ? '#0a0a0a' : 'rgba(10,10,10,0.2)', color: '#ffffff', cursor: listo ? 'pointer' : 'not-allowed' }}>
              Cambiar link
            </button>
            {!listo && asignable && <span style={{ ...CHICO, marginLeft: '10px' }}>Falta el motivo.</span>}
          </div>
        )}
      </div>
    </div>
  )
}
