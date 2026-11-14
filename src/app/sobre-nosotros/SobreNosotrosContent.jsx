'use client'

import { useState, useEffect } from 'react'
import Navbar from '@/components/Navbar'
import MenuTakeover from '@/components/MenuTakeover'
import EtiquetaEnArco from '@/components/EtiquetaEnArco'
import { estiloCuadrille } from '@/lib/cuadrille'
import { LADRILLO_BAHIA, BEIGE_BAHIA } from '@/lib/coloresBahia'

// La página va sobre el cuadrillé ladrillo, y el texto en una hoja beige con
// las esquinas redondeadas (como las tarjetas de /vender). Todo en negro.
const TINTA = '#0a0a0a'
const UI = "'Inter', system-ui, sans-serif"

const titulo = { fontFamily: "'Fraunces', Georgia, serif", fontWeight: 500, lineHeight: 1.12, letterSpacing: '-0.02em', textWrap: 'balance', color: TINTA, margin: '0 0 20px' }
// (El margen de abajo va con clases: 40 px en el celular, 60 desde md.)
const bajada = { fontFamily: "'Poppins', sans-serif", fontWeight: 300, lineHeight: 1.65, color: TINTA, marginTop: 0 }
// Los subtítulos, con la letra de los títulos de los pasos de /vender (Inter 900, tracking-tight).
const subtitulo = { fontFamily: UI, fontWeight: 900, letterSpacing: '-0.025em', lineHeight: 1.2, color: TINTA, margin: '0 0 12px' }
const fuenteTexto = { fontFamily: "'Poppins', sans-serif", fontWeight: 300, lineHeight: 1.75, color: 'rgba(10,10,10,0.85)', margin: 0 }

// Cada sección: una línea fina arriba, a 24 px del subtítulo, y 40 px (32 en el celular) antes de la línea.
const CLASE_SECCION = 'mt-8 md:mt-10'
const estiloSeccion = { borderTop: '1px solid rgba(10,10,10,0.85)', paddingTop: '24px' }
const CLASE_SUBTITULO = 'text-[18px] md:text-[20px]'
const CLASE_TEXTO = 'text-[14.5px] md:text-[16px]'

const SECCIONES = [
  {
    titulo: 'Por qué existe',
    parrafos: [
      'En Bahía Blanca hay muchos negocios, marcas y proyectos que tenemos cerca, pero que no conocemos. Algunos venden por redes sociales, otros reciben pedidos por mensaje y muchos todavía no tienen un espacio propio para mostrar todo lo que ofrecen.',
      'Bahía Shops nace para conectarlos con más personas, darles un lugar donde vender y hacer que descubrir los productos de tu ciudad sea más fácil.',
    ],
  },
  {
    titulo: 'Cómo funciona',
    parrafos: [
      'Cada negocio tiene su propia tienda dentro de Bahía Shops, con sus productos, precios y opciones de envío. Podés buscar el producto que necesitás, ubicar tiendas en distintos barrios, explorarlas, elegir lo que buscás y comprar a través de la plataforma con Mercado Pago. Cada vendedor se encarga de hacerte llegar tu compra.',
    ],
  },
]

export default function SobreNosotrosContent() {
  const [menuAbierto, setMenuAbierto] = useState(false)

  useEffect(() => {
    if (menuAbierto) { document.body.style.overflow = 'hidden' } else { document.body.style.overflow = '' }
    return () => { document.body.style.overflow = '' }
  }, [menuAbierto])

  return (
    <>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@200;300;400;500;600;700;800;900&display=swap" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,100..900&family=Poppins:wght@300;400;500;700;900&display=swap" />

      {/* El cuadrillé ocupa toda la página, desde abajo del navbar (80 px) hasta el footer. */}
      <div
        className="min-h-screen"
        style={{ fontFamily: UI, ...estiloCuadrille({ fondo: LADRILLO_BAHIA, linea: 'rgba(244,233,225,0.45)' }) }}
      >
        {menuAbierto && <MenuTakeover onClose={() => setMenuAbierto(false)} />}
        <Navbar onToggleMenu={() => setMenuAbierto(!menuAbierto)} variant="solid" />

        <div className="pt-[104px] pb-10 md:pt-36 md:pb-20 px-[10px] md:px-4">
          {/* La hoja: beige, hasta 760 px, centrada. */}
          <div
            className="max-w-[760px] mx-auto rounded-[20px] md:rounded-[24px] pt-10 px-6 pb-11 md:pt-16 md:px-[72px] md:pb-[72px]"
            style={{ background: BEIGE_BAHIA }}
          >
            {/* El encabezado, centrado: la etiqueta en arco (como «Cuánto cuesta» en /vender), el título y el primer párrafo. */}
            <div className="flex flex-col items-center text-center">
              <div style={{ marginBottom: '10px' }}>
                <EtiquetaEnArco color={TINTA}>Bahía Shops</EtiquetaEnArco>
              </div>

              <h1 className="text-[28px] md:text-[42px]" style={titulo}>
                Quiénes somos
              </h1>

              <p className="text-[15px] md:text-[18px] mb-10 md:mb-[60px]" style={bajada}>
                Queremos que los productos y proyectos de Bahía Blanca sean más fáciles de descubrir. El objetivo de Bahía Shops es conectar a los comercios, emprendedores y productores de nuestra ciudad con las personas que buscan comprar de forma local. Queremos reunir en un mismo lugar la oferta de la ciudad y hacer que descubrir lo que tenemos cerca sea más fácil.
              </p>
            </div>

            {SECCIONES.map((seccion, i) => (
              // La primera sección, justo después del párrafo de arriba, va sin la
              // línea y sin margen propio: la separa el margen del párrafo (40 / 60 px).
              <section key={seccion.titulo} className={i === 0 ? undefined : CLASE_SECCION} style={i === 0 ? undefined : estiloSeccion}>
                <h2 className={CLASE_SUBTITULO} style={subtitulo}>
                  {seccion.titulo}
                </h2>
                <div className="flex flex-col gap-[14px]">
                  {seccion.parrafos.map((parrafo) => (
                    <p key={parrafo} className={CLASE_TEXTO} style={fuenteTexto}>{parrafo}</p>
                  ))}
                </div>
              </section>
            ))}

            <section className={CLASE_SECCION} style={estiloSeccion}>
              <h2 className={CLASE_SUBTITULO} style={subtitulo}>
                Quién está detrás
              </h2>
              <div className="flex flex-col gap-[14px]">
                <p className={CLASE_TEXTO} style={fuenteTexto}>
                  Soy Rosario, diseñadora industrial y creadora de Bahía Shops.
                </p>
                <p className={CLASE_TEXTO} style={fuenteTexto}>
                  Durante diez años llevé adelante una marca de calzado y marroquinería. En ella diseñábamos los productos, los fabricábamos, buscábamos proveedores, sacábamos las fotos y los vendíamos en el local, online y en ferias. Conocí de cerca todo lo que implica sostener un negocio y buscar maneras de llegar a las personas.
                </p>
                <p className={CLASE_TEXTO} style={fuenteTexto}>
                  Cuando cerramos el negocio, todavía había gente que me decía: «No las conocía». ¡Mi vecina de la esquina no sabía que mi local existía porque nunca caminaba esa cuadra!
                </p>
                <p className={CLASE_TEXTO} style={fuenteTexto}>
                  Esa experiencia me dejó algo claro: no alcanza con hacer algo bueno; también tiene que haber una manera de encontrarlo.
                </p>
                <p className={CLASE_TEXTO} style={fuenteTexto}>
                  De esa idea nació Bahía Shops: una plataforma pensada para que los negocios locales puedan llegar a más personas y para que quienes vivimos en Bahía Blanca descubramos todo lo que tenemos cerca.
                </p>
                <p className={CLASE_TEXTO} style={fuenteTexto}>
                  Lo diseño y desarrollo desde{" "}
                  <a href="https://www.instagram.com/planmaterial" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:no-underline" style={{ color: TINTA }}>
                    Plan Material
                  </a>
                  , mi estudio de diseño industrial y digital. Si tenés una duda, una idea o algo que mejorar, escribime: <span style={{ fontWeight: 500 }}>hola@bahiashops.com.ar</span>.
                  ¡Tengo muchos planes para este proyecto y me encantaría que me acompañen!
                </p>
              </div>
            </section>

          </div>
        </div>
      </div>
    </>
  )
}
