'use client'

import { useEffect } from 'react'
import Link from 'next/link'

// La ficha no se pudo armar porque falló la lectura del producto en la base
// (page.jsx corta con error a propósito: un 404 haría que Google saque el
// producto del índice por una caída). La respuesta sigue siendo un 500; esto
// es solo lo que ve la persona, con el diseño del sitio, en vez de la
// pantalla genérica de Next.
//
// No toca el 404: un producto que no existe sigue cayendo en notFound() y en
// src/app/not-found.jsx.
//
// «Reintentar» usa unstable_retry (Next 16.2): vuelve a pedirle la ficha al
// servidor y, si ahora sale, la muestra en lugar de este cartel.
export default function ErrorProducto({ error, unstable_retry }) {
  useEffect(() => {
    console.error('[producto/error]', error?.digest || error?.message)
  }, [error])

  function reintentar() {
    if (typeof unstable_retry === 'function') unstable_retry()
    else window.location.reload()
  }

  return (
    <>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,100..900&family=Poppins:wght@300;400;500&family=Inter:wght@200;300;400;500;600;700;800;900&display=swap" />

      <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center px-5" style={{ fontFamily: "'Inter', sans-serif" }}>
        <div className="max-w-md w-full text-center" style={{ paddingBottom: '80px' }}>
          <h1
            className="text-[26px] md:text-[34px]"
            style={{ fontFamily: 'Fraunces, serif', fontWeight: 500, color: '#0a0a0a', letterSpacing: '-0.02em', marginBottom: '12px' }}
          >
            No pudimos cargar este producto
          </h1>

          <p style={{ fontFamily: 'Poppins, sans-serif', fontWeight: 300, fontSize: '14px', color: 'rgba(10,10,10,0.45)', lineHeight: 1.7, marginBottom: '32px' }}>
            Probá de nuevo en un ratito.
          </p>

          <div className="flex gap-3 justify-center flex-wrap">
            <button
              type="button"
              onClick={reintentar}
              className="inline-flex items-center justify-center border rounded-[4px] text-sm font-medium transition-colors cursor-pointer bg-[#0a0a0a] border-[#0a0a0a] text-white hover:bg-transparent hover:text-[#0a0a0a]"
              style={{ padding: '10px 24px', fontFamily: "'Inter', sans-serif" }}
            >
              Reintentar
            </button>
            <Link
              href="/"
              className="inline-flex items-center justify-center border rounded-[4px] text-sm font-medium transition-colors no-underline bg-transparent border-[#0a0a0a] text-[#0a0a0a] hover:bg-[#0a0a0a] hover:text-white"
              style={{ padding: '10px 24px', fontFamily: "'Inter', sans-serif" }}
            >
              Volver al inicio
            </Link>
          </div>
        </div>
      </div>
    </>
  )
}
