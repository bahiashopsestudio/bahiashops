'use client'

// «Usar otro email» con su confirmación por código (migración 056). Lo usan el
// alta de la tienda (paso 1) y Mis datos.
//
//   · Tildada la opción, aparece el mail con «Enviar código» al lado.
//   · Mandado el código, debajo aparece el bloque: el campo de 4 números,
//     «Confirmar», «Reenviar código» (con cuenta regresiva de un minuto) y
//     «Usar el mail de mi cuenta».
//   · Confirmado, el bloque se cierra y queda «Confirmado» en verde. Si
//     cambia el mail, vuelve a quedar sin confirmar.
//
// Quien lo usa guarda el mail y cuál está confirmado:
//   usar, onUsar(bool)          la opción tildada
//   email, onEmail(texto)       el mail escrito
//   confirmado, onConfirmado(email normalizado | null)
//                               el mail que quedó confirmado
//   guardado                    { email, confirmado } el que ya tiene la tienda
//                               (Mis datos): si es el mismo y estaba
//                               confirmado, no pide nada
//   clave                       (opcional) dónde recordar en el navegador a qué
//                               mail se mandó el código, por si la página se
//                               recarga mientras se lo busca
//   clases                      las del formulario (input, label, ayuda)

import { useEffect, useId, useRef, useState } from 'react'
import { normalizarEmail, emailValido, mensajeDeCodigo, MINUTOS_DE_VALIDEZ } from '@/lib/emailContacto'

const VERDE = '#1a7a4c'
const ROJO = '#c2361f'

function leer(clave) {
  if (!clave) return null
  try { return JSON.parse(window.localStorage.getItem(clave) || 'null') } catch { return null }
}
function escribir(clave, valor) {
  if (!clave) return
  try {
    if (valor) window.localStorage.setItem(clave, JSON.stringify(valor))
    else window.localStorage.removeItem(clave)
  } catch { /* sin almacenamiento: no se recuerda, nada más */ }
}

function cuentaRegresiva(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function IconoOk() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
    </svg>
  )
}

export default function BloqueEmailContacto({
  usar, onUsar, email, onEmail, confirmado, onConfirmado,
  guardado = null, clave = null,
  clases = {},
}) {
  const id = useId()
  const limpio = normalizarEmail(email)
  const estaConfirmado = !!confirmado && confirmado === limpio

  // A qué mail se mandó el último código, cuándo se puede reenviar y cuándo vence.
  const [enviado, setEnviado] = useState(null) // { email, reenviarEn, venceEn }
  const [codigo, setCodigo] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [ahora, setAhora] = useState(() => Date.now())
  const campoCodigo = useRef(null)

  // Lo recordado de antes de una recarga (si no venció).
  // Va en un efecto (y no al crear el estado) porque localStorage solo existe
  // en el navegador: leerlo antes desarmaría la página armada en el servidor.
  useEffect(() => {
    const previo = leer(clave)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (previo?.email && previo.venceEn > Date.now()) setEnviado(previo)
    else escribir(clave, null)
  }, [clave])

  // El reloj de la cuenta regresiva, solo mientras hace falta.
  useEffect(() => {
    if (!enviado || enviado.reenviarEn <= ahora) return
    const t = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [enviado, ahora])

  // ¿El mail escrito ya está confirmado? El de la tienda, sin preguntar; si
  // no, se le pregunta al servidor (por ejemplo, después de una recarga).
  useEffect(() => {
    if (!usar || !emailValido(limpio) || estaConfirmado) return
    if (guardado?.confirmado && normalizarEmail(guardado.email) === limpio) {
      onConfirmado(limpio)
      return
    }
    let vigente = true
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/cuenta/email-contacto?email=${encodeURIComponent(limpio)}`)
        const data = await res.json().catch(() => ({}))
        if (vigente && res.ok && data.confirmado) onConfirmado(limpio)
      } catch { /* sin respuesta: queda sin confirmar */ }
    }, 400)
    return () => { vigente = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usar, limpio, estaConfirmado, guardado?.email, guardado?.confirmado])

  const bloqueAbierto = !estaConfirmado && enviado && enviado.email === limpio
  const faltaParaReenviar = enviado ? enviado.reenviarEn - ahora : 0

  async function enviarCodigo() {
    setError('')
    if (!emailValido(limpio)) { setError(mensajeDeCodigo('mail_invalido')); return }
    setEnviando(true)
    try {
      const res = await fetch('/api/cuenta/email-contacto/codigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: limpio }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || mensajeDeCodigo('envio'))
        // Si hay que esperar, la cuenta regresiva lo muestra.
        if (data.motivo === 'espera' && enviado?.email === limpio) {
          setEnviado((e) => ({ ...e, reenviarEn: Date.now() + (data.espera_segundos || 60) * 1000 }))
        }
        return
      }
      const nuevo = {
        email: limpio,
        reenviarEn: Date.parse(data.reenviar_en) || Date.now() + 60_000,
        venceEn: Date.parse(data.vence_en) || Date.now() + MINUTOS_DE_VALIDEZ * 60_000,
      }
      setEnviado(nuevo)
      escribir(clave, nuevo)
      setAhora(Date.now())
      setCodigo('')
      setTimeout(() => campoCodigo.current?.focus(), 50)
    } catch {
      setError('No pudimos conectarnos. Revisá tu conexión y probá de nuevo.')
    } finally {
      setEnviando(false)
    }
  }

  async function confirmar() {
    setError('')
    if (codigo.length !== 4) { setError('El código tiene 4 números.'); return }
    setConfirmando(true)
    try {
      const res = await fetch('/api/cuenta/email-contacto/confirmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: limpio, codigo }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || mensajeDeCodigo('error'))
        setCodigo('')
        return
      }
      onConfirmado(limpio)
      setEnviado(null)
      escribir(clave, null)
      setCodigo('')
    } catch {
      setError('No pudimos conectarnos. Revisá tu conexión y probá de nuevo.')
    } finally {
      setConfirmando(false)
    }
  }

  function usarElDeMiCuenta() {
    setError('')
    setEnviado(null)
    escribir(clave, null)
    onUsar(false)
  }

  const claseInput = clases.input || 'w-full px-3 py-2.5 border border-gray-300 rounded-lg'
  const claseLabel = clases.label || 'text-sm text-[#0a0a0a]/60 font-light'
  const btnNegro = 'inline-flex items-center justify-center border rounded-[4px] text-sm font-medium transition-colors px-4 py-2.5 whitespace-nowrap'
  const linkChico = 'text-[13px] text-[#0a0a0a] underline underline-offset-2 cursor-pointer bg-transparent border-0 p-0'

  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={usar} onChange={(e) => { setError(''); onUsar(e.target.checked) }}
          className="accent-[#0a0a0a]" />
        <span className={claseLabel}>Usar otro email (diferente al del registro) para recibir las ventas y todos los avisos de tu tienda</span>
      </label>

      {usar && (
        <div className="flex flex-col gap-1.5 mt-3">
          <label htmlFor={`${id}-email`} className={claseLabel}>Email de contacto *</label>
          <div className="flex gap-2 items-stretch">
            <input id={`${id}-email`} type="email" inputMode="email" autoComplete="email"
              placeholder="tucorreo@ejemplo.com" value={email}
              onChange={(e) => { setError(''); onEmail(e.target.value) }}
              className={`${claseInput} flex-1 min-w-0`} />
            {!estaConfirmado && !bloqueAbierto && (
              <button type="button" onClick={enviarCodigo} disabled={enviando}
                aria-disabled={!emailValido(limpio) || undefined}
                className={`${btnNegro} ${enviando || !emailValido(limpio)
                  ? 'bg-[#0a0a0a]/20 border-[#0a0a0a]/20 text-white cursor-pointer'
                  : 'bg-[#0a0a0a] border-[#0a0a0a] text-white hover:bg-white hover:text-[#0a0a0a] cursor-pointer'}`}>
                {enviando ? 'Enviando...' : 'Enviar código'}
              </button>
            )}
          </div>

          {estaConfirmado && (
            <p className="m-0 mt-1 flex items-center gap-2 text-sm font-medium" style={{ color: VERDE }}>
              <IconoOk /> Confirmado
            </p>
          )}

          {bloqueAbierto && (
            <div className="mt-2 rounded-lg border border-[#0a0a0a]/12 bg-white p-4">
              <p className="m-0 text-[13px] leading-relaxed text-[#0a0a0a]">
                Te mandamos un código a <strong className="font-medium">{enviado.email}</strong>. Vence en {MINUTOS_DE_VALIDEZ} minutos.
              </p>
              <div className="flex gap-2 items-stretch mt-3">
                <input ref={campoCodigo} type="text" inputMode="numeric" autoComplete="one-time-code"
                  aria-label="Código de 4 números" maxLength={4} placeholder="0000"
                  value={codigo}
                  onChange={(e) => { setError(''); setCodigo(e.target.value.replace(/\D/g, '').slice(0, 4)) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmar() } }}
                  className={`${claseInput} !w-[120px] text-center text-xl font-semibold tracking-[0.4em]`} />
                <button type="button" onClick={confirmar} disabled={confirmando}
                  className={`${btnNegro} ${confirmando
                    ? 'bg-[#0a0a0a]/20 border-[#0a0a0a]/20 text-white cursor-wait'
                    : 'bg-[#0a0a0a] border-[#0a0a0a] text-white hover:bg-white hover:text-[#0a0a0a] cursor-pointer'}`}>
                  {confirmando ? 'Confirmando...' : 'Confirmar'}
                </button>
              </div>
              {error && <p role="alert" className="m-0 mt-2.5 text-[13px]" style={{ color: ROJO }}>{error}</p>}
              <div className="flex justify-between gap-3 mt-3 flex-wrap">
                {faltaParaReenviar > 0 ? (
                  <span className="text-[13px] text-[#0a0a0a]/45">Reenviar código en {cuentaRegresiva(faltaParaReenviar)}</span>
                ) : (
                  <button type="button" onClick={enviarCodigo} disabled={enviando} className={linkChico}>
                    {enviando ? 'Enviando...' : 'Reenviar código'}
                  </button>
                )}
                <button type="button" onClick={usarElDeMiCuenta} className={linkChico}>Usar el mail de mi cuenta</button>
              </div>
            </div>
          )}

          {!bloqueAbierto && error && <p role="alert" className="m-0 mt-1 text-[13px]" style={{ color: ROJO }}>{error}</p>}

          {!estaConfirmado && !bloqueAbierto && (
            <div className="mt-1">
              <button type="button" onClick={usarElDeMiCuenta} className={linkChico}>Usar el mail de mi cuenta</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
