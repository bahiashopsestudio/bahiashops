'use client'

// La casilla «Leí y acepto los Términos y condiciones y la Política de
// privacidad de Bahía Shops.» Es la misma en los tres lugares donde se
// acepta: la bienvenida, el paso 1 del checkout y el paso 0 del alta.
//
//   · Siempre arranca sin tildar.
//   · Los links abren en otra pestaña, para no perder lo que se completó.
//   · El botón que traba se ve apagado pero se puede tocar (aria-disabled, no
//     disabled): al tocarlo sin tildar, la casilla se pone en rojo con
//     «Para seguir, tildá la casilla.» y la página baja hasta ella.
//
// Uso:
//   const casilla = useCasillaCondiciones()
//   <CasillaCondiciones casilla={casilla} />
//   <button aria-disabled={!casilla.tildada} onClick={() => { if (!casilla.exigir()) return; ... }}>
//
// La versión que se acepta es siempre la vigente (src/legal/versiones.js) y
// la registra el servidor.

import { useState, useRef, useEffect, useId } from 'react'
import { VERSION_VIGENTE } from '@/legal/versiones'

export function useCasillaCondiciones() {
  const [tildada, setTildada] = useState(false)
  const [enRojo, setEnRojo] = useState(false)
  const ref = useRef(null)

  function cambiar(valor) {
    setTildada(valor)
    if (valor) setEnRojo(false)
  }

  // true si está tildada. Si no, la marca en rojo, la muestra y le da el foco.
  function exigir() {
    if (tildada) return true
    setEnRojo(true)
    const caja = ref.current
    if (caja) {
      caja.scrollIntoView({ behavior: 'smooth', block: 'center' })
      caja.querySelector('input')?.focus({ preventScroll: true })
    }
    return false
  }

  return { tildada, cambiar, enRojo, exigir, ref }
}

const claseLink = 'text-[#4164fe] underline underline-offset-2 hover:text-[#0a0a0a]'

export default function CasillaCondiciones({ casilla, className = '' }) {
  const id = useId()
  const { tildada, cambiar, enRojo, ref } = casilla

  return (
    <div ref={ref} className={className}>
      <label
        htmlFor={`${id}-casilla`}
        className={`flex items-start gap-3 rounded-xl border p-4 cursor-pointer transition-colors ${
          enRojo ? 'border-red-300 bg-red-50' : 'border-[#0a0a0a]/10 bg-[#faf9f7]'
        }`}
      >
        <input
          id={`${id}-casilla`}
          type="checkbox"
          checked={tildada}
          onChange={(e) => cambiar(e.target.checked)}
          aria-invalid={enRojo || undefined}
          aria-describedby={enRojo ? `${id}-aviso` : undefined}
          className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[#0a0a0a]"
        />
        <span className="text-[14px] leading-relaxed text-[#0a0a0a]" style={{ fontFamily: "'Poppins', sans-serif", fontWeight: 300 }}>
          Leí y acepto los{' '}
          <a href="/terminos" target="_blank" rel="noopener noreferrer" className={claseLink}>Términos y condiciones</a>
          {' '}y la{' '}
          <a href="/privacidad" target="_blank" rel="noopener noreferrer" className={claseLink}>Política de privacidad</a>
          {' '}de Bahía Shops.
        </span>
      </label>
      {enRojo && (
        <p id={`${id}-aviso`} role="alert" className="m-0 mt-2 text-[13px] font-light text-red-800">
          Para seguir, tildá la casilla.
        </p>
      )}
    </div>
  )
}

// La red de seguridad (checkout y alta): ¿esta cuenta ya aceptó la versión
// vigente? 'cargando' | 'falta' | 'ok'. Se lee la propia fila (RLS). Si la
// lectura falla, 'falta': mostrar la casilla de más no traba a nadie, y el
// servidor tiene la última palabra.
export function useCondicionesDeLaCuenta(supabase, usuarioId) {
  const [estado, setEstado] = useState('cargando')

  useEffect(() => {
    if (!usuarioId) return
    let vigente = true
    async function leer() {
      const { data, error } = await supabase
        .from('aceptaciones_condiciones')
        .select('id')
        .eq('usuario_id', usuarioId)
        .eq('version', VERSION_VIGENTE)
        .limit(1)
      if (!vigente) return
      if (error) {
        console.warn('No se pudo leer la aceptación de condiciones:', error.message)
        setEstado('falta')
        return
      }
      setEstado((data || []).length > 0 ? 'ok' : 'falta')
    }
    leer()
    return () => { vigente = false }
  }, [usuarioId])

  return [estado, setEstado]
}

// Registra la aceptación desde la red de seguridad. { ok: true } o
// { ok: false, error } con el texto para mostrar.
export async function registrarAceptacion(origen) {
  try {
    const res = await fetch('/api/cuenta/condiciones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: VERSION_VIGENTE, origen }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, error: data.error || 'No pudimos guardar tu aceptación. Probá de nuevo.' }
    return { ok: true }
  } catch {
    return { ok: false, error: 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.' }
  }
}
