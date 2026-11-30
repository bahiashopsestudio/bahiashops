'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import EditorApodo from '@/components/EditorApodo'
import CasillaCondiciones, { useCasillaCondiciones } from '@/components/CasillaCondiciones'
import { validarApodo } from '@/lib/apodos'
import { VERSION_VIGENTE } from '@/legal/versiones'

const estiloTitulo = { fontFamily: 'Fraunces, serif', fontWeight: 500, fontSize: '28px', color: '#0a0a0a', letterSpacing: '-0.02em', lineHeight: 1.15, margin: 0 }
const estiloParrafo = { fontFamily: 'Poppins, sans-serif', fontWeight: 300, fontSize: '15px', color: 'rgba(10,10,10,0.55)', lineHeight: 1.6 }
const estiloBoton = { fontFamily: "'Inter', sans-serif", fontWeight: 500, fontSize: '14px', borderRadius: '4px', padding: '14px 24px' }
const claseCampo = 'w-full px-4 py-3 rounded-xl border border-[#0a0a0a]/10 text-sm text-[#0a0a0a] focus:outline-none focus:border-[#4164fe]/60 transition bg-white'

export default function BienvenidaFormulario({ next, apodoInicial, faltantes }) {
  const router = useRouter()

  const [apodo, setApodo] = useState(apodoInicial)
  const [nombre, setNombre] = useState(faltantes?.nombre || '')
  const [apellido, setApellido] = useState(faltantes?.apellido || '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  // La aceptación de los Términos: sin tildarla, «Listo, seguir» no avanza.
  const casilla = useCasillaCondiciones()
  const [confirmandoBorrar, setConfirmandoBorrar] = useState(false)

  async function listo() {
    setError('')
    if (!casilla.exigir()) return

    // Aviso rápido antes de ir al servidor; el que decide es /api/cuenta/apodo.
    const validacion = validarApodo(apodo)
    if (!validacion.ok) {
      setError(validacion.motivo)
      return
    }

    setGuardando(true)
    try {
      const res = await fetch('/api/cuenta/apodo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apodo: validacion.apodo,
          // Por ahora la única imagen es el dibujo del apodo.
          imagen_perfil: 'dibujo',
          ...(faltantes?.pedirNombre ? { nombre } : {}),
          ...(faltantes?.pedirApellido ? { apellido } : {}),
          marcarBienvenida: true,
          // La versión que se mostró: el servidor la registra si es la vigente.
          aceptaCondiciones: VERSION_VIGENTE,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'No pudimos guardar. Probá de nuevo.')
        setGuardando(false)
        return
      }
      router.push(next)
      router.refresh()
    } catch {
      setError('No pudimos conectarnos. Revisá tu conexión y probá de nuevo.')
      setGuardando(false)
    }
  }

  const apagado = guardando || !casilla.tildada

  return (
    <div className="min-h-screen px-4 pt-16 pb-24" style={{ backgroundColor: '#faf9f7', fontFamily: "'Inter', sans-serif" }}>
      <div className="max-w-md mx-auto">
        <div className="text-center">
          {/* La misma pastilla azul que «Próximamente» en /servicios. */}
          <span
            className="inline-block whitespace-nowrap"
            style={{ fontFamily: "'Inter', sans-serif", fontSize: '11px', fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', background: '#4164fe', color: '#fff', borderRadius: '999px', padding: '6px 14px', marginBottom: '16px' }}
          >
            ¡Tu cuenta esta lista!
          </span>
          <h1 style={estiloTitulo}>¿Cómo te van a ver en Bahía Shops?</h1>
          <p style={{ ...estiloParrafo, margin: '10px 0 24px' }}>
            En reseñas y comentarios aparecés con un apodo, nunca con tu nombre real. Elegimos este para vos pero podés cambiarlo:
          </p>
        </div>

        <EditorApodo apodoInicial={apodoInicial} onCambiarApodo={setApodo} />

        {faltantes && (
          <div className="mt-6 rounded-lg border border-[#4164fe]/15 p-5" style={{ backgroundColor: '#eef3ff' }}>
            <p className="m-0 mb-4 text-sm font-medium text-[#0a0a0a]">Nos faltan tus datos</p>
            <div className={`grid gap-3 ${faltantes.pedirNombre && faltantes.pedirApellido ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {faltantes.pedirNombre && (
                <div>
                  <label htmlFor="bv-nombre" className="block text-sm text-[#0a0a0a]/50 font-light mb-1.5">Nombre</label>
                  <input id="bv-nombre" type="text" value={nombre} maxLength={60} autoComplete="given-name"
                    onChange={(e) => setNombre(e.target.value)} className={claseCampo} />
                </div>
              )}
              {faltantes.pedirApellido && (
                <div>
                  <label htmlFor="bv-apellido" className="block text-sm text-[#0a0a0a]/50 font-light mb-1.5">Apellido</label>
                  <input id="bv-apellido" type="text" value={apellido} maxLength={60} autoComplete="family-name"
                    onChange={(e) => setApellido(e.target.value)} className={claseCampo} />
                </div>
              )}
            </div>
          </div>
        )}

        <CasillaCondiciones casilla={casilla} className="mt-6" />

        {error && (
          <div className="mt-6 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">{error}</div>
        )}

        <button type="button" onClick={listo} disabled={guardando} aria-disabled={apagado}
          className={`mt-6 w-full border transition-colors ${
            guardando ? 'bg-[#0a0a0a]/20 text-white border-transparent cursor-wait'
              : !casilla.tildada ? 'bg-[#0a0a0a]/20 text-white border-transparent cursor-pointer'
                : 'bg-[#0a0a0a] text-white border-[#0a0a0a] hover:bg-[#2a2a2a] cursor-pointer'
          }`}
          style={estiloBoton}>
          {guardando ? 'Guardando...' : 'Listo, seguir'}
        </button>
        <p className="m-0 mt-3 text-center text-[12px] text-[#0a0a0a]/40 font-light">
          Lo podés cambiar cuando quieras desde tu perfil.
        </p>

        <p className="m-0 mt-8 text-center">
          <button type="button" onClick={() => setConfirmandoBorrar(true)}
            className="text-[12px] font-light text-[#0a0a0a]/45 underline underline-offset-2 hover:text-[#0a0a0a] cursor-pointer">
            No quiero aceptar: eliminar mi cuenta
          </button>
        </p>
      </div>

      {confirmandoBorrar && <ConfirmarBorrar onVolver={() => setConfirmandoBorrar(false)} />}
    </div>
  )
}

// «¿Eliminamos tu cuenta?». Al confirmar, el servidor la cierra (sus datos se
// conservan, 058) y cierra la sesión; se vuelve al inicio con una carga completa, para que no
// quede nada de la sesión en la página.
function ConfirmarBorrar({ onVolver }) {
  const [borrando, setBorrando] = useState(false)
  const [error, setError] = useState('')
  const volverRef = useRef(null)

  useEffect(() => {
    volverRef.current?.focus()
    function alTeclear(e) { if (e.key === 'Escape' && !borrando) onVolver() }
    document.addEventListener('keydown', alTeclear)
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', alTeclear)
      document.body.style.overflow = antes
    }
  }, [borrando, onVolver])

  async function borrar() {
    setBorrando(true)
    setError('')
    try {
      const res = await fetch('/api/cuenta/rechazar-condiciones', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'No pudimos eliminar tu cuenta. Probá de nuevo en unos minutos.')
        setBorrando(false)
        return
      }
      window.location.assign('/')
    } catch {
      setError('No pudimos conectarnos. Revisá tu conexión y probá de nuevo.')
      setBorrando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
      onClick={(e) => { if (e.target === e.currentTarget && !borrando) onVolver() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="bv-borrar-titulo" aria-describedby="bv-borrar-texto"
        className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="bv-borrar-titulo" style={{ ...estiloTitulo, fontSize: '22px' }}>¿Eliminamos tu cuenta?</h2>
        <p id="bv-borrar-texto" style={{ ...estiloParrafo, fontSize: '14px', margin: '10px 0 0' }}>
          Vamos a eliminar tu cuenta: deja de existir en el sitio y no se puede volver a usar. Los datos que nos dejaste se conservan en privado solo como respaldo ante un reclamo o un problema, y no se usan para ningún otro fin. Si cambiás de idea, podés registrarte de nuevo con el mismo mail cuando quieras.
        </p>

        {error && (
          <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">{error}</div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          <button type="button" onClick={borrar} disabled={borrando}
            className={`w-full border transition-colors ${borrando ? 'bg-[#0a0a0a]/20 text-white border-transparent cursor-wait' : 'bg-[#0a0a0a] text-white border-[#0a0a0a] hover:bg-[#2a2a2a] cursor-pointer'}`}
            style={estiloBoton}>
            {borrando ? 'Eliminando...' : 'Sí, eliminar mi cuenta'}
          </button>
          <button type="button" ref={volverRef} onClick={onVolver} disabled={borrando}
            className="w-full border border-[#0a0a0a] bg-white text-[#0a0a0a] hover:bg-[#0a0a0a] hover:text-white transition-colors cursor-pointer"
            style={estiloBoton}>
            Volver
          </button>
        </div>
      </div>
    </div>
  )
}
