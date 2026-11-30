'use client'

// Tienda de prueba (068), en la ficha del admin: marcarla o desmarcarla, y
// borrarla. Solo se puede borrar una tienda marcada, y solo mientras el
// interruptor privado.ajustes.borrar_tiendas_de_prueba esté encendido. Puede
// tener ventas pagadas. Todo queda en el registro de acciones del admin.

import { useState } from 'react'
import { useRouter } from 'next/navigation'

const BOTON = { fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 500, borderRadius: '4px', padding: '8px 16px' }
const TEXTO = { fontSize: '13px', fontWeight: 300, color: 'rgba(10,10,10,0.6)', margin: 0 }

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '')

export default function TiendaDePrueba({ vendedor, borradoActivo, onCambio }) {
  const router = useRouter()
  const [procesando, setProcesando] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [escrito, setEscrito] = useState('')
  const [error, setError] = useState('')
  const marcada = !!vendedor.prueba_marcada_en
  const nombre = vendedor.nombre_negocio || ''

  async function marcar(valor) {
    setProcesando(true)
    setError('')
    const res = await fetch(`/api/admin/vendedores/${vendedor.id}/prueba`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ marcar: valor }),
    })
    const datos = await res.json().catch(() => ({}))
    if (res.ok) onCambio({ prueba_marcada_en: valor ? new Date().toISOString() : null })
    else setError(datos.error || 'No se pudo guardar.')
    setProcesando(false)
  }

  async function borrar() {
    setProcesando(true)
    setError('')
    const res = await fetch(`/api/admin/vendedores/${vendedor.id}`, { method: 'DELETE' })
    const datos = await res.json().catch(() => ({}))
    if (res.ok) {
      router.replace('/admin/vendedores')
      return
    }
    setError(datos.error || 'No se pudo borrar la tienda.')
    setProcesando(false)
  }

  return (
    <div className="flex flex-col" style={{ gap: '12px', padding: '14px 0' }}>
      <p style={TEXTO}>
        {marcada
          ? `Marcada como tienda de prueba el ${fecha(vendedor.prueba_marcada_en)}. Se puede borrar antes del lanzamiento.`
          : 'No está marcada como de prueba: no se puede borrar.'}
      </p>
      {!borradoActivo && (
        <p style={{ ...TEXTO, color: '#8a3410' }}>El borrado de tiendas de prueba está apagado.</p>
      )}

      <div className="flex flex-wrap" style={{ gap: '8px' }}>
        <button type="button" onClick={() => marcar(!marcada)} disabled={procesando}
          style={{ ...BOTON, border: '1px solid #0a0a0a', backgroundColor: '#ffffff', color: '#0a0a0a', cursor: procesando ? 'wait' : 'pointer' }}>
          {marcada ? 'Desmarcar como de prueba' : 'Marcar como tienda de prueba'}
        </button>
        {marcada && borradoActivo && !confirmando && (
          <button type="button" onClick={() => { setConfirmando(true); setEscrito('') }} disabled={procesando}
            style={{ ...BOTON, border: '1px solid #a01020', backgroundColor: '#ffffff', color: '#a01020', cursor: 'pointer' }}>
            Borrar tienda de prueba
          </button>
        )}
      </div>

      {confirmando && (
        <div className="flex flex-col" style={{ gap: '8px', padding: '12px', border: '1px solid #f3c7cd', borderRadius: '8px', backgroundColor: '#fdf3f4' }}>
          <p style={{ ...TEXTO, color: '#0a0a0a' }}>
            Se borran la tienda, sus productos, sus pedidos (también los pagados), sus reseñas y sus archivos. La cuenta de la dueña no se toca.
            No se puede deshacer: queda anotado en el registro del admin, con la ficha de la tienda.
          </p>
          <label className="flex flex-col" style={{ gap: '4px' }}>
            <span style={{ fontSize: '12px', color: 'rgba(10,10,10,0.6)' }}>Para confirmar, escribí el nombre de la tienda: <strong>{nombre}</strong></span>
            <input type="text" value={escrito} onChange={(e) => setEscrito(e.target.value)} disabled={procesando}
              style={{ border: '1px solid rgba(10,10,10,0.2)', borderRadius: '6px', padding: '8px 10px', fontSize: '13px' }} />
          </label>
          <div className="flex" style={{ gap: '8px' }}>
            <button type="button" onClick={borrar} disabled={procesando || escrito.trim() !== nombre.trim()}
              style={{ ...BOTON, border: 'none', backgroundColor: escrito.trim() === nombre.trim() ? '#a01020' : 'rgba(10,10,10,0.15)', color: '#ffffff',
                cursor: procesando || escrito.trim() !== nombre.trim() ? 'not-allowed' : 'pointer' }}>
              {procesando ? 'Borrando…' : 'Sí, borrar'}
            </button>
            <button type="button" onClick={() => setConfirmando(false)} disabled={procesando}
              style={{ ...BOTON, border: '1px solid rgba(10,10,10,0.2)', backgroundColor: '#ffffff', color: '#0a0a0a', cursor: 'pointer' }}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {error && <p style={{ ...TEXTO, color: '#a01020' }}>{error}</p>}
    </div>
  )
}
