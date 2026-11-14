'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import Navbar from '@/components/Navbar'
import MenuTakeover from '@/components/MenuTakeover'
import { createClient } from '@/lib/supabase/client'
import { sesionParaContacto, precargarEmail } from '@/lib/formularioContacto'
import { emailValido, MAX_RUBRO } from '@/lib/formulariosPublicos'
import { EMAIL_CONTACTO } from '@/lib/contacto'
import Image from 'next/image'
import { CELESTE_BAHIA } from '@/lib/coloresBahia'
import { OSCURECIDO_HERO } from '@/lib/oscurecido'

const TINTA = '#0a0a0a'
const AZUL = '#4164fe'
// Respaldo detrás de la foto, para que el texto blanco se lea aunque no cargue.
const FONDO_RESPALDO = '#1d2420'
// La foto del hero (decorativa). Si se cambia, conviene usar un nombre nuevo:
// Next guarda las versiones comprimidas por nombre y seguiría mostrando la vieja.
const FOTO_HERO = '/images/hero-servicios.jpg'
// La tarjeta del formulario: celeste (el de los mapas, CELESTE_BAHIA) con el
// texto en negro. Lo «suave» va en el mismo negro pleno.
const FONDO_TARJETA = CELESTE_BAHIA
const TEXTO_TARJETA = TINTA
const TEXTO_TARJETA_SUAVE = TEXTO_TARJETA
// Los avisos de error, en un rojo oscuro que se lee sobre el celeste.
const ERROR = '#8a1209'
const UI = "'Inter', system-ui, sans-serif"
const TITULO = "'Fraunces', Georgia, serif"
const TEXTO = "'Poppins', system-ui, sans-serif"

// Solo de ejemplo: no son links ni filtran nada.
const RUBROS = ['Gasistas', 'Electricistas', 'Masajes', 'Manicura', 'Fotografía', 'Clases']

const MENSAJE_EMAIL = 'Revisá el email: parece que le falta algo.'
const MENSAJE_RUBRO = 'Contanos qué servicio ofrecés.'
const MENSAJE_ERROR = 'No pudimos anotarte. Probá de nuevo en un rato.'

// Sobre la foto: azul de la marca con texto blanco, redondeada del todo.
function Pastilla({ children }) {
  return (
    <span
      className="whitespace-nowrap self-start"
      style={{ fontFamily: UI, fontSize: '11px', fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', background: AZUL, color: '#fff', borderRadius: '999px', padding: '6px 14px', marginBottom: '16px' }}
    >
      {children}
    </span>
  )
}

const estiloEtiqueta = { fontFamily: UI, fontSize: '13px', fontWeight: 500, color: TEXTO_TARJETA }
const estiloCampo = (conError) => ({
  fontFamily: UI, fontSize: '15px', padding: '12px 14px', borderRadius: '4px', width: '100%', minWidth: 0,
  border: `1px solid ${conError ? ERROR : 'rgba(10,10,10,0.25)'}`, background: '#faf9f7', color: TINTA,
})
const estiloAviso = { fontFamily: UI, fontSize: '12.5px', fontWeight: 500, color: ERROR, margin: 0 }

function Formulario({ onListo, precargar }) {
  const [email, setEmail] = useState('')
  const [rubro, setRubro] = useState('')
  // Campo trampa: las personas no lo ven; si llega lleno, el servidor no hace nada.
  const [empresaWeb, setEmpresaWeb] = useState('')
  const [errores, setErrores] = useState({})
  const [errorGeneral, setErrorGeneral] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [hover, setHover] = useState(false)

  // Con sesión, el email de la cuenta (editable). No pisa lo que ya escribieron.
  // Después de «Anotar otro email» arranca vacío.
  useEffect(() => {
    if (!precargar) return
    let vigente = true
    sesionParaContacto(createClient()).then((sesion) => {
      if (vigente) setEmail((actual) => precargarEmail(actual, sesion))
    })
    return () => { vigente = false }
  }, [precargar])

  async function enviar(e) {
    e.preventDefault()
    const nuevos = {}
    if (!emailValido(email.trim())) nuevos.email = MENSAJE_EMAIL
    if (!rubro.trim()) nuevos.rubro = MENSAJE_RUBRO
    setErrores(nuevos)
    setErrorGeneral('')
    if (Object.keys(nuevos).length) return

    setEnviando(true)
    try {
      const res = await fetch('/api/servicios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), rubro: rubro.trim(), empresa_web: empresaWeb }),
      })
      if (res.ok) {
        onListo()
        return
      }
      const datos = await res.json().catch(() => ({}))
      if (res.status === 400 && (datos.campo === 'email' || datos.campo === 'rubro')) {
        setErrores({ [datos.campo]: datos.error || (datos.campo === 'email' ? MENSAJE_EMAIL : MENSAJE_RUBRO) })
      } else if (res.status === 429) {
        setErrorGeneral(datos.error || 'Hoy recibimos muchas anotaciones. Probá de nuevo mañana.')
      } else {
        setErrorGeneral(MENSAJE_ERROR)
      }
    } catch {
      setErrorGeneral(MENSAJE_ERROR)
    }
    setEnviando(false)
  }

  const botonActivo = hover && !enviando

  return (
    <>
      <h2 className="m-0" style={{ fontFamily: TITULO, fontWeight: 500, fontSize: '28px', lineHeight: 1.15, letterSpacing: '-0.02em', color: TEXTO_TARJETA }}>
        ¿Te gustaría sumarte?
      </h2>
      <p className="m-0" style={{ fontFamily: TEXTO, fontWeight: 300, fontSize: '14.5px', color: TEXTO_TARJETA_SUAVE, marginTop: '-8px' }}>
        Dejanos tu email y qué hacés. Te avisamos apenas abramos.
      </p>

      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="servicios-email" style={estiloEtiqueta}>Tu email</label>
          <input
            id="servicios-email"
            type="email"
            autoComplete="email"
            placeholder="nombre@mail.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={enviando}
            aria-invalid={errores.email ? 'true' : undefined}
            aria-describedby={errores.email ? 'servicios-email-error' : undefined}
            style={estiloCampo(!!errores.email)}
          />
          {errores.email && <p id="servicios-email-error" style={estiloAviso}>{errores.email}</p>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="servicios-rubro" style={estiloEtiqueta}>¿Qué servicio ofrecés?</label>
          <input
            id="servicios-rubro"
            type="text"
            maxLength={MAX_RUBRO}
            placeholder="Ej.: gasista, masajes, fotografía"
            value={rubro}
            onChange={(e) => setRubro(e.target.value)}
            disabled={enviando}
            aria-invalid={errores.rubro ? 'true' : undefined}
            aria-describedby={errores.rubro ? 'servicios-rubro-error servicios-rubro-ayuda' : 'servicios-rubro-ayuda'}
            style={estiloCampo(!!errores.rubro)}
          />
          {errores.rubro && <p id="servicios-rubro-error" style={estiloAviso}>{errores.rubro}</p>}
          <p id="servicios-rubro-ayuda" className="m-0" style={{ fontFamily: UI, fontSize: '12px', color: TEXTO_TARJETA_SUAVE }}>
            Con tus palabras. Hasta {MAX_RUBRO} caracteres.
          </p>
        </div>

        <input
          type="text"
          name="empresa_web"
          value={empresaWeb}
          onChange={(e) => setEmpresaWeb(e.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px' }}
        />

        <button
          type="submit"
          disabled={enviando}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          className="self-start transition-colors"
          style={{
            fontFamily: UI, fontSize: '14px', fontWeight: 600, padding: '13px 22px', borderRadius: '4px',
            border: `1px solid ${TEXTO_TARJETA}`,
            background: botonActivo ? 'transparent' : TEXTO_TARJETA,
            // Como los botones negros de /vender: texto blanco; con el mouse encima, transparente con borde y texto negros.
            color: botonActivo ? TEXTO_TARJETA : '#fff',
            cursor: enviando ? 'not-allowed' : 'pointer',
            opacity: enviando ? 0.7 : 1,
          }}
        >
          {enviando ? 'Anotando…' : 'Anotarme'}
        </button>

        {errorGeneral && <p role="alert" style={estiloAviso}>{errorGeneral}</p>}
      </form>

      <p className="m-0" style={{ fontFamily: UI, fontSize: '12px', lineHeight: 1.5, color: TEXTO_TARJETA_SUAVE }}>
        Usamos tu email solo para avisarte cuando abramos Servicios. Podés pedirnos que lo borremos cuando quieras.{' '}
        <Link href="/privacidad" className="underline underline-offset-2" style={{ color: TEXTO_TARJETA }}>
          Política de privacidad
        </Link>
      </p>
    </>
  )
}

function Listo({ onOtro }) {
  return (
    <div role="status" className="flex flex-col gap-2.5 py-3">
      <p className="m-0" style={{ fontFamily: TITULO, fontWeight: 500, fontSize: '26px', lineHeight: 1.15, color: TEXTO_TARJETA }}>
        ¡Listo! Te avisamos cuando abramos Servicios.
      </p>
      <p className="m-0" style={{ fontFamily: TEXTO, fontWeight: 300, fontSize: '14.5px', color: TEXTO_TARJETA_SUAVE }}>
        Si querés cambiar el rubro o que borremos tu email, escribinos a{' '}
        <a href={`mailto:${EMAIL_CONTACTO}`} className="underline underline-offset-2" style={{ color: TEXTO_TARJETA }}>{EMAIL_CONTACTO}</a>.
      </p>
      <button
        type="button"
        onClick={onOtro}
        className="self-start underline underline-offset-[3px] cursor-pointer"
        style={{ background: 'none', border: 'none', padding: 0, fontFamily: UI, fontSize: '13px', color: TEXTO_TARJETA }}
      >
        Anotar otro email
      </button>
    </div>
  )
}

export default function ServiciosContent() {
  const [menuAbierto, setMenuAbierto] = useState(false)
  const [listo, setListo] = useState(false)
  // Cambia la key del formulario: vuelve a montarse vacío.
  const [vuelta, setVuelta] = useState(0)

  useEffect(() => {
    if (menuAbierto) { document.body.style.overflow = 'hidden' } else { document.body.style.overflow = '' }
    return () => { document.body.style.overflow = '' }
  }, [menuAbierto])

  return (
    <>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@200;300;400;500;600;700;800;900&display=swap" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,100..900&family=Poppins:wght@300;400;500&display=swap" />

      <div className="min-h-screen" style={{ fontFamily: UI, background: '#faf9f7' }}>
        {menuAbierto && <MenuTakeover onClose={() => setMenuAbierto(false)} />}
        {/* Transparente sobre la foto; pasa a blanco cuando el hero (100vh) sale de pantalla. */}
        <Navbar onToggleMenu={() => setMenuAbierto(!menuAbierto)} />

        {/* El hero: foto de pantalla completa con el oscurecido de /vender y los
            textos en blanco. Desde 1024 px, texto y tarjeta van juntos sobre la
            foto. En celular y tablet, la foto ocupa solo la primera pantalla
            (con el texto) y la tarjeta queda debajo, sobre el crema: es la
            misma tarjeta, que cae ahí por la grilla (un solo formulario). */}
        <div className="relative lg:min-h-screen">
          <div aria-hidden="true" className="absolute inset-x-0 top-0 h-screen lg:h-auto lg:bottom-0 overflow-hidden" style={{ background: FONDO_RESPALDO }}>
            <Image src={FOTO_HERO} alt="" fill priority sizes="100vw" className="object-cover" />
            <div className="absolute inset-0" style={{ background: OSCURECIDO_HERO }} />
          </div>

          <div className="relative px-4 md:px-8 pb-24 lg:pb-14 lg:pt-28 lg:min-h-screen lg:flex lg:items-center">
            <div className="max-w-[1040px] mx-auto w-full grid grid-cols-1 lg:grid-cols-2 lg:gap-14 lg:items-center">

              {/* En celular y tablet ocupa justo la primera pantalla, centrado en vertical (debajo del navbar). */}
              <div className="h-screen lg:h-auto pt-20 lg:pt-0 flex flex-col justify-center min-w-0">
                <Pastilla>Próximamente</Pastilla>
                <h1 className="m-0 text-[28px] md:text-[42px]" style={{ fontFamily: TITULO, fontWeight: 500, lineHeight: 1.12, letterSpacing: '-0.02em', color: '#fff', marginBottom: '16px' }}>
                  Servicios
                </h1>
                <p className="m-0 text-[13px] md:text-[15px]" style={{ fontFamily: TEXTO, fontWeight: 300, lineHeight: 1.6, color: 'rgba(255,255,255,0.9)', maxWidth: '42ch', marginBottom: '22px' }}>
                  Lo estamos desarrollando: muy pronto vas a encontrar acá oficios, profesionales y personas que ofrecen sus servicios en Bahía.
                </p>
                {/* Decorativos: no son links ni filtran nada. */}
                <div className="flex flex-wrap gap-2">
                  {RUBROS.map((r) => (
                    <span
                      key={r}
                      className="rounded-full"
                      style={{ fontFamily: UI, fontSize: '12.5px', color: 'rgba(255,255,255,0.85)', border: '1px solid rgba(255,255,255,0.35)', padding: '5px 11px' }}
                    >
                      {r}
                    </span>
                  ))}
                  <span
                    className="rounded-full"
                    style={{ fontFamily: UI, fontSize: '12.5px', fontWeight: 600, color: '#fff', border: '1px solid #fff', padding: '5px 11px' }}
                  >
                    Muchos más
                  </span>
                </div>
              </div>

              {/* La tarjeta del formulario: igual que antes por dentro. */}
              <div className="rounded-2xl flex flex-col gap-5 min-w-0 px-4 py-5 md:px-7 md:py-8 relative mt-9 lg:mt-0" style={{ background: FONDO_TARJETA, color: TEXTO_TARJETA }}>
                {listo ? (
                  <Listo onOtro={() => { setVuelta((v) => v + 1); setListo(false) }} />
                ) : (
                  <Formulario key={vuelta} precargar={vuelta === 0} onListo={() => setListo(true)} />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
