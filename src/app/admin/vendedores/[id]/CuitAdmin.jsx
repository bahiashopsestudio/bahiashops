'use client'

// Cargar o cambiar el CUIT de una tienda desde el admin (068), con motivo.
// Las mismas reglas que el alta. El CUIT de antes queda en el registro.

import { useState } from 'react'
import { soloNumeros } from '@/lib/identidad'

const BOTON = { fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 500, borderRadius: '4px', padding: '8px 16px' }
const CAMPO = { border: '1px solid rgba(10,10,10,0.2)', borderRadius: '6px', padding: '8px 10px', fontSize: '13px' }
const ETIQUETA = { fontSize: '12px', color: 'rgba(10,10,10,0.6)' }

export default function CuitAdmin({ vendedorId, privado, onCambio }) {
  const [abierto, setAbierto] = useState(false)
  const [cuit, setCuit] = useState(privado?.cuit || '')
  const [titular, setTitular] = useState(privado?.cuit_titular || '')
  const [nombre, setNombre] = useState(privado?.cuit_titular_nombre || '')
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  async function guardar() {
    setGuardando(true)
    setError('')
    const res = await fetch(`/api/admin/vendedores/${vendedorId}/identidad`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cuit: soloNumeros(cuit), titular: titular || null, titularNombre: titular === 'tercero' ? nombre : '', motivo }),
    })
    const datos = await res.json().catch(() => ({}))
    if (res.ok) {
      onCambio({ cuit: soloNumeros(cuit), cuit_titular: titular, cuit_titular_nombre: titular === 'tercero' ? nombre.trim() : null })
      setAbierto(false)
      setMotivo('')
    } else setError(datos.error || 'No se pudo guardar el CUIT.')
    setGuardando(false)
  }

  if (!abierto) {
    return (
      <div style={{ padding: '12px 0' }}>
        <button type="button" onClick={() => setAbierto(true)}
          style={{ ...BOTON, border: '1px solid #0a0a0a', backgroundColor: '#ffffff', color: '#0a0a0a', cursor: 'pointer' }}>
          {privado?.cuit ? 'Cambiar el CUIT' : 'Cargar el CUIT'}
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col" style={{ gap: '10px', padding: '12px 0' }}>
      <label className="flex flex-col" style={{ gap: '4px' }}>
        <span style={ETIQUETA}>CUIT o CUIL (11 números)</span>
        <input type="text" inputMode="numeric" value={cuit} maxLength={13} onChange={(e) => setCuit(soloNumeros(e.target.value))} style={CAMPO} />
      </label>
      <div className="flex flex-col" style={{ gap: '4px' }}>
        <span style={ETIQUETA}>¿A nombre de quién está?</span>
        {[['propio', 'De la dueña de la tienda'], ['tercero', 'De una empresa o de otra persona']].map(([valor, texto]) => (
          <label key={valor} className="flex items-center" style={{ gap: '6px', fontSize: '13px' }}>
            <input type="radio" name="cuit_titular_admin" checked={titular === valor} onChange={() => setTitular(valor)} /> {texto}
          </label>
        ))}
      </div>
      {titular === 'tercero' && (
        <label className="flex flex-col" style={{ gap: '4px' }}>
          <span style={ETIQUETA}>Razón social o nombre del titular</span>
          <input type="text" value={nombre} maxLength={120} onChange={(e) => setNombre(e.target.value)} style={CAMPO} />
        </label>
      )}
      <label className="flex flex-col" style={{ gap: '4px' }}>
        <span style={ETIQUETA}>Motivo del cambio (queda en el registro)</span>
        <input type="text" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} style={CAMPO} />
      </label>
      {error && <p style={{ margin: 0, fontSize: '13px', color: '#a01020' }}>{error}</p>}
      <div className="flex" style={{ gap: '8px' }}>
        <button type="button" onClick={guardar} disabled={guardando}
          style={{ ...BOTON, border: 'none', backgroundColor: '#0a0a0a', color: '#ffffff', cursor: guardando ? 'wait' : 'pointer' }}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" onClick={() => setAbierto(false)} disabled={guardando}
          style={{ ...BOTON, border: '1px solid rgba(10,10,10,0.2)', backgroundColor: '#ffffff', color: '#0a0a0a', cursor: 'pointer' }}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
