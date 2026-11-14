'use client'

// El marco de /terminos y /privacidad (y de sus versiones anteriores): el
// navbar, «Volver», el título y la «Última actualización». El texto llega
// como children, desde src/legal/.

import { useState, useEffect } from 'react'
import Link from 'next/link'
import Navbar from '@/components/Navbar'
import MenuTakeover from '@/components/MenuTakeover'
import VolverAtras from '@/components/VolverAtras'

// anterior: { vigente: '/terminos' } cuando se muestra una versión que ya no
// es la vigente.
export default function PaginaLegal({ titulo, actualizacion, anterior = null, children }) {
  const [menuAbierto, setMenuAbierto] = useState(false)

  useEffect(() => {
    if (menuAbierto) { document.body.style.overflow = 'hidden' } else { document.body.style.overflow = '' }
    return () => { document.body.style.overflow = '' }
  }, [menuAbierto])

  return (
    <>
      <link
        href="https://fonts.googleapis.com/css2?family=Inter:wght@200;300;400;500;600;700;800;900&display=swap"
        rel="stylesheet"
      />
      <link
        href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,100..900&display=swap"
        rel="stylesheet"
      />
      <div className="min-h-screen bg-white" style={{ fontFamily: "'Inter', sans-serif" }}>
        {menuAbierto && <MenuTakeover onClose={() => setMenuAbierto(false)} />}
        <Navbar variant="solid" onToggleMenu={() => setMenuAbierto(!menuAbierto)} />

        <main className="pt-20 pb-24 px-4 md:px-8">
          <div className="max-w-3xl mx-auto">

            <VolverAtras />

            <h1
              className="text-3xl md:text-4xl mt-6 mb-2"
              style={{ fontFamily: 'Fraunces, serif', fontWeight: 500, color: '#0a0a0a', letterSpacing: '-0.02em' }}
            >
              {titulo}
            </h1>
            <p className={`text-sm text-[#0a0a0a]/40 ${anterior ? 'mb-4' : 'mb-10'}`}>
              {anterior ? 'Versión del' : 'Última actualización:'} {actualizacion}
            </p>

            {anterior && (
              <p className="mb-10 p-4 rounded-lg border border-amber-200 bg-amber-50 text-[13px] font-light leading-relaxed text-amber-900">
                Esta versión ya no está vigente. La guardamos para que se pueda consultar lo que aceptó cada persona.{' '}
                <Link href={anterior.vigente} className="underline underline-offset-2">Ver la versión vigente</Link>
              </p>
            )}

            {children}

          </div>
        </main>

      </div>
    </>
  )
}
