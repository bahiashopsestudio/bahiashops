'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import Navbar from '@/components/Navbar'
import MenuTakeover from '@/components/MenuTakeover'

const MENU_CATEGORIAS = ['moda','belleza-y-bienestar','joyeria-y-accesorios','hogar-y-deco','artes-y-oficios','bebes-y-maternidad','juegos-y-juguetes','mascotas','libros','deporte','vintage']

function IconoTienda() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 9.5v9A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-9M2.5 9.5l1.7-4.6A1.5 1.5 0 0 1 5.6 4h12.8a1.5 1.5 0 0 1 1.4.9l1.7 4.6M2.5 9.5a2.25 2.25 0 0 0 4.35 1 2.25 2.25 0 0 0 4.15 0 2.25 2.25 0 0 0 4 0 2.25 2.25 0 0 0 4.35-1M9 20v-5.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V20" />
    </svg>
  )
}

function IconoBandera() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v1.5M3 21v-6m0 0 2.77-.693a9 9 0 0 1 6.208.682l.108.054a9 9 0 0 0 6.086.71l3.114-.732a48.524 48.524 0 0 1-.005-10.499l-3.11.732a9 9 0 0 1-6.085-.711l-.108-.054a9 9 0 0 0-6.208-.682L3 4.5M3 15V4.5" />
    </svg>
  )
}

// Los colores de las etiquetas de las tarjetas: [fondo, texto].
const BADGES = {
  rojo: ['#cc152b', '#ffffff'],
  naranja: ['#fbe8da', '#8a3410'],
  azul: ['#e8ecff', '#2a3fb8'],
  proximamente: ['rgba(10,10,10,0.06)', 'rgba(10,10,10,0.35)'],
}

function IconoCheck() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  )
}

function IconoRegalo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 11.25v8.25a1.5 1.5 0 0 1-1.5 1.5H4.5a1.5 1.5 0 0 1-1.5-1.5v-8.25M12 4.875A2.625 2.625 0 1 0 9.375 7.5H12m0-2.625V7.5m0-2.625A2.625 2.625 0 1 1 14.625 7.5H12m0 0V21m-8.625-9.75h18c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125h-18c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" />
    </svg>
  )
}

function IconoSparkles() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456Z" />
    </svg>
  )
}

function IconoCuadrados() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z" />
    </svg>
  )
}

function IconoEtiqueta() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.568 3H5.25A2.25 2.25 0 0 0 3 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 0 0 5.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 0 0 9.568 3Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6h.008v.008H6V6Z" />
    </svg>
  )
}

function IconoPin() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z" />
    </svg>
  )
}

function IconoHerramienta() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17 17.25 21A2.652 2.652 0 0 0 21 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 1 1-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 0 0 4.486-6.336l-3.276 3.277a3.004 3.004 0 0 1-2.25-2.25l3.276-3.276a4.5 4.5 0 0 0-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437 1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008Z" />
    </svg>
  )
}

function IconoBombilla() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.5.36.8.95.8 1.58V16h5.4v-.52c0-.63.3-1.22.8-1.58A6 6 0 0 0 12 3Z" />
    </svg>
  )
}

function IconoUsuario() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
    </svg>
  )
}

//   borde  color del borde cuando hay algo pendiente
//   nota   una línea azul debajo de la descripción
function Tarjeta({ href, disabled, icono, iconoFondo, iconoColor, titulo, desc, badge, badgeTipo, flecha, borde, nota }) {
  const [hover, setHover] = useState(false)

  const contenido = (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        position: 'relative',
        backgroundColor: '#ffffff',
        borderRadius: '10px',
        padding: '28px',
        border: `1px solid ${borde || (hover && !disabled ? 'rgba(10,10,10,0.12)' : 'rgba(10,10,10,0.06)')}`,
        boxShadow: hover && !disabled ? '0 2px 12px rgba(10,10,10,0.04)' : 'none',
        minHeight: '160px',
        display: 'flex',
        flexDirection: 'column',
        opacity: disabled ? 0.55 : 1,
        cursor: disabled ? 'default' : 'pointer',
        transition: 'border-color 200ms ease, box-shadow 200ms ease',
      }}
    >
      {badge && (
        <span
          style={{
            position: 'absolute',
            top: '20px',
            right: '20px',
            borderRadius: '999px',
            fontSize: '11px',
            fontWeight: 500,
            padding: '3px 10px',
            backgroundColor: (BADGES[badgeTipo] || ['rgba(10,10,10,0.06)'])[0],
            color: (BADGES[badgeTipo] || [null, 'rgba(10,10,10,0.5)'])[1],
          }}
        >
          {badge}
        </span>
      )}

      <div
        style={{
          width: '36px',
          height: '36px',
          borderRadius: '8px',
          backgroundColor: iconoFondo,
          color: iconoColor,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '16px',
        }}
      >
        {icono}
      </div>

      <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '15px', fontWeight: 500, color: '#0a0a0a', marginBottom: '6px' }}>
        {titulo}
      </p>
      <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 300, color: 'rgba(10,10,10,0.5)', lineHeight: 1.5, flex: 1 }}>
        {desc}
      </p>
      {nota && (
        <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 500, color: '#2a3fb8', marginTop: '8px' }}>
          {nota}
        </p>
      )}
      <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 400, color: disabled ? 'rgba(10,10,10,0.25)' : 'rgba(10,10,10,0.3)', marginTop: '14px' }}>
        {flecha}
      </p>
    </div>
  )

  if (disabled) return contenido
  return <Link href={href}>{contenido}</Link>
}

function IconoVoto() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 0 1 .865-.501 48.172 48.172 0 0 0 3.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z" />
    </svg>
  )
}

// "Qué quiere la gente": los resultados de las preguntas "¿te gustaría…?".
// No lleva a otra página: los números se ven acá mismo.
function TarjetaVotos({ preguntas, error }) {
  return (
    <div
      style={{
        backgroundColor: '#ffffff',
        borderRadius: '10px',
        padding: '28px',
        border: '1px solid rgba(10,10,10,0.06)',
        minHeight: '160px',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          width: '36px', height: '36px', borderRadius: '8px',
          backgroundColor: '#e1e7ff', color: '#4164fe',
          display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '16px',
        }}
      >
        <IconoVoto />
      </div>

      <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '15px', fontWeight: 500, color: '#0a0a0a', marginBottom: '6px' }}>
        Qué quiere la gente
      </p>

      {error ? (
        <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 300, color: '#cc152b', lineHeight: 1.5 }}>
          {error}
        </p>
      ) : preguntas.length === 0 ? (
        <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 300, color: 'rgba(10,10,10,0.5)', lineHeight: 1.5 }}>
          No hay preguntas activas.
        </p>
      ) : (
        preguntas.map((p) => (
          <div key={p.id} style={{ marginTop: '10px' }}>
            <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 300, color: 'rgba(10,10,10,0.5)', lineHeight: 1.5 }}>
              {p.texto}
            </p>
            <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '13px', fontWeight: 400, color: '#0a0a0a', marginTop: '4px' }}>
              <strong style={{ fontWeight: 600 }}>{p.si}</strong> Sí
              <span style={{ color: 'rgba(10,10,10,0.25)' }}> · </span>
              <strong style={{ fontWeight: 600 }}>{p.no}</strong> No
              <span style={{ color: 'rgba(10,10,10,0.25)' }}> · </span>
              <span style={{ color: 'rgba(10,10,10,0.5)' }}>{p.total} en total</span>
            </p>
          </div>
        ))
      )}
    </div>
  )
}

function IconoRefrescar() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
    </svg>
  )
}

// «Actualizar la home»: la home queda guardada y se rehace sola cada 5
// minutos, o al momento con lo que se hace desde la app. Esto es para lo que
// se cambia desde el panel de Supabase (destacados, barrios).
// POST /api/admin/rehacer-home.
function TarjetaRehacerHome() {
  const [estado, setEstado] = useState('listo') // listo | enviando | hecho | error
  const [hora, setHora] = useState('')

  async function rehacer() {
    setEstado('enviando')
    try {
      const res = await fetch('/api/admin/rehacer-home', { method: 'POST' })
      if (!res.ok) throw new Error(String(res.status))
      setHora(new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }))
      setEstado('hecho')
    } catch (err) {
      console.error('No se pudo actualizar la home', err?.message || err)
      setEstado('error')
    }
  }

  return (
    <div
      style={{
        backgroundColor: '#ffffff',
        borderRadius: '10px',
        padding: '28px',
        border: '1px solid rgba(10,10,10,0.06)',
        minHeight: '160px',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          width: '36px', height: '36px', borderRadius: '8px',
          backgroundColor: '#d0f0e0', color: '#1a7a4a',
          display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '16px',
        }}
      >
        <IconoRefrescar />
      </div>

      <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '15px', fontWeight: 500, color: '#0a0a0a', marginBottom: '6px' }}>
        Actualizar la home
      </p>
      <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 300, color: 'rgba(10,10,10,0.5)', lineHeight: 1.5, flex: 1 }}>
        La home se actualiza sola cada 5 minutos y al momento con lo que se hace desde la página. Usalo si cambiaste algo desde Supabase, como un destacado.
      </p>

      {estado === 'hecho' && (
        <p role="status" style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 500, color: '#1a7a4a', marginTop: '8px' }}>
          Listo ({hora}): la próxima visita ya ve la home nueva.
        </p>
      )}
      {estado === 'error' && (
        <p role="alert" style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 500, color: '#cc152b', marginTop: '8px' }}>
          No se pudo actualizar. Probá de nuevo.
        </p>
      )}

      <button
        type="button"
        onClick={rehacer}
        disabled={estado === 'enviando'}
        style={{
          alignSelf: 'flex-start',
          marginTop: '14px',
          fontFamily: "'Inter', sans-serif",
          fontSize: '12px',
          fontWeight: 500,
          color: '#ffffff',
          backgroundColor: '#0a0a0a',
          border: '1px solid #0a0a0a',
          borderRadius: '4px',
          padding: '8px 16px',
          cursor: estado === 'enviando' ? 'default' : 'pointer',
          opacity: estado === 'enviando' ? 0.6 : 1,
        }}
      >
        {estado === 'enviando' ? 'Actualizando…' : 'Actualizar ahora'}
      </button>
    </div>
  )
}

export default function AdminDashboard() {
  const [esAdmin, setEsAdmin] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [menuOpen, setMenuOpen] = useState(false)
  const [categorias, setCategorias] = useState([])
  const [pendientesModeracion, setPendientesModeracion] = useState(0)
  const [revisarDespues, setRevisarDespues] = useState(0)
  const [linksARevisar, setLinksARevisar] = useState(0)
  // Cuentas de Mercado Pago cuyo titular no coincide con el CUIT (067).
  const [titularesPendientes, setTitularesPendientes] = useState(0)
  const [denunciasPendientes, setDenunciasPendientes] = useState(0)
  const [vendedoresNuevos, setVendedoresNuevos] = useState(0)
  const [errorConteo, setErrorConteo] = useState('')
  const [tesorosActivos, setTesorosActivos] = useState(0)
  const [ideasPendientes, setIdeasPendientes] = useState(0)
  const [ciudadesPedidas, setCiudadesPedidas] = useState(0)
  const [serviciosAnotados, setServiciosAnotados] = useState(0)
  const [votos, setVotos] = useState([])
  const [errorVotos, setErrorVotos] = useState('')

  const menuCats = MENU_CATEGORIAS.map((s) => categorias.find((c) => c.slug === s)).filter(Boolean)

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [menuOpen])

  useEffect(() => {
    const supabase = createClient()

    async function iniciar() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { setEsAdmin(false); setCargando(false); return }

      const { data: perfil } = await supabase
        .from('usuarios')
        .select('es_admin')
        .eq('id', user.id)
        .single()

      if (!perfil?.es_admin) { setEsAdmin(false); setCargando(false); return }

      setEsAdmin(true)

      const { data: cats } = await supabase
        .from('categorias')
        .select('id, nombre, slug')
        .eq('activa', true)
        .order('orden')
      if (cats) setCategorias(cats)

      // El mismo conteo que la cola (/api/admin/moderacion): desde el
      // navegador no se cuentan los productos de tiendas pausadas o bloqueadas.
      try {
        const resModeracion = await fetch('/api/admin/moderacion?conteo=1')
        if (resModeracion.ok) {
          const { total, revisar_despues, links } = await resModeracion.json()
          setPendientesModeracion(total || 0)
          setRevisarDespues(revisar_despues || 0)
          // Pestaña «Links»: los que todavía no tienen «Está bien».
          setLinksARevisar(links || 0)
        } else {
          console.error('No se pudo contar la cola de moderación', resModeracion.status)
        }
      } catch (err) {
        console.error('No se pudo contar la cola de moderación', err)
      }

      // «Revisar titular» (067): solo lo lee el servidor.
      try {
        const resTitulares = await fetch('/api/admin/titulares?conteo=1')
        if (resTitulares.ok) setTitularesPendientes((await resTitulares.json()).total || 0)
        else console.error('No se pudo contar «Revisar titular»', resTitulares.status)
      } catch (err) {
        console.error('No se pudo contar «Revisar titular»', err)
      }

      // Productos con denuncias pendientes + reseñas por revisar (las dos
      // tablas solo las lee el servidor). Si una cuenta falla, suma la otra.
      async function contar(url, campo, que) {
        try {
          const res = await fetch(url)
          if (res.ok) return (await res.json())[campo] || 0
          console.error(`No se pudieron contar ${que}`, res.status)
        } catch (err) {
          console.error(`No se pudieron contar ${que}`, err)
        }
        return 0
      }
      const [productosDenunciados, resenasPorRevisar] = await Promise.all([
        contar('/api/admin/denuncias?conteo=1', 'total', 'las denuncias'),
        contar('/api/admin/resenas?conteo=1', 'por_revisar', 'las reseñas por revisar'),
      ])
      setDenunciasPendientes(productosDenunciados + resenasPorRevisar)

      // El badge cuenta altas nuevas, no pendientes: desde que las tiendas se
      // publican solas ya no hay cola de revisión, y lo que interesa mirar es
      // cuánta gente se está sumando.
      //
      // El conteo NO se puede hacer desde el navegador: RLS solo deja ver las
      // tiendas publicadas y la propia. Va por la API de admin, que valida
      // admin, usa service role y devuelve el número ya contado.
      try {
        const resVendedores = await fetch('/api/admin/vendedores')
        const datosVendedores = await resVendedores.json()
        if (!resVendedores.ok) throw new Error(datosVendedores.error || 'respuesta ' + resVendedores.status)
        if (typeof datosVendedores.resumen?.nuevos !== 'number') throw new Error('respuesta sin resumen')
        setVendedoresNuevos(datosVendedores.resumen.nuevos)
      } catch (err) {
        // Que no quede en cero silencioso: si falla, se ve.
        console.error('No se pudo contar los vendedores nuevos:', err)
        setErrorConteo('No pudimos contar los vendedores nuevos.')
      }

      const { count: countTesoros } = await supabase
        .from('tesoros')
        .select('*', { count: 'exact', head: true })
        .eq('activo', true)
      setTesorosActivos(countTesoros || 0)

      const resIdeas = await fetch('/api/admin/ideas')
      if (resIdeas.ok) {
        const { ideas } = await resIdeas.json()
        setIdeasPendientes(ideas?.length || 0)
      }

      const resCiudades = await fetch('/api/admin/ciudades')
      if (resCiudades.ok) {
        const { ciudades } = await resCiudades.json()
        setCiudadesPedidas(ciudades?.length || 0)
      }

      // Anotados en /servicios: la tabla está cerrada al navegador (053).
      try {
        const resServicios = await fetch('/api/admin/servicios')
        if (resServicios.ok) {
          const { anotaciones } = await resServicios.json()
          setServiciosAnotados(anotaciones?.length || 0)
        } else {
          console.error('No se pudieron contar los anotados en Servicios', resServicios.status)
        }
      } catch (err) {
        console.error('No se pudieron contar los anotados en Servicios', err)
      }

      // Resultados de las preguntas "¿te gustaría…?". La tabla está cerrada al
      // navegador: los cuenta la API de admin con service role.
      try {
        const resVotos = await fetch('/api/admin/votos')
        const datosVotos = await resVotos.json()
        if (!resVotos.ok) throw new Error(datosVotos.error || 'respuesta ' + resVotos.status)
        setVotos(datosVotos.preguntas || [])
      } catch (err) {
        console.error('No se pudieron cargar los votos:', err)
        setErrorVotos('No pudimos cargar los votos.')
      }

      setCargando(false)
    }
    iniciar()
  }, [])

  if (cargando) {
    return (
      <>
        <Navbar variant="solid" />
        <main className="pt-28 px-6 text-center text-[#0a0a0a]/30 text-sm font-light">Cargando...</main>
      </>
    )
  }

  if (!esAdmin) {
    return (
      <>
        <Navbar variant="solid" />
        <main className="pt-28 px-6 text-center">
          <h1 className="text-2xl font-semibold text-[#0a0a0a]">Acceso restringido</h1>
          <p className="text-[#0a0a0a]/40 font-light">Esta página es solo para administradores.</p>
        </main>
      </>
    )
  }

  // La tarjeta «Moderación» lleva a la primera pestaña que tiene algo, y la
  // nota suma lo que no es «nuevo»: revisar después y links sin «Está bien».
  const hrefModeracion = pendientesModeracion > 0 ? '/admin/moderacion'
    : revisarDespues > 0 ? '/admin/moderacion?pestana=revisar'
    : linksARevisar > 0 ? '/admin/moderacion?pestana=links'
    : '/admin/moderacion'
  const notaModeracion = [
    revisarDespues > 0 && `${revisarDespues} para revisar después`,
    linksARevisar > 0 && `${linksARevisar} ${linksARevisar === 1 ? 'link' : 'links'} para revisar`,
  ].filter(Boolean).join(' · ') || null

  return (
    <>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@200;300;400;500;600;700;800;900&display=swap" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,100..900&family=Poppins:wght@300;400;500&display=swap" />

      <div className="min-h-screen bg-[#faf9f7]" style={{ fontFamily: "'Inter', sans-serif" }}>
        {menuOpen && <MenuTakeover categorias={menuCats} onClose={() => setMenuOpen(false)} />}
        <Navbar onToggleMenu={() => setMenuOpen(!menuOpen)} variant="solid" />

        <div className="pt-20">
          <div className="max-w-[900px] mx-auto px-5 md:px-8" style={{ paddingTop: '56px', paddingBottom: '40px' }}>
            <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '10px', textTransform: 'uppercase', letterSpacing: '2px', color: 'rgba(10,10,10,0.3)', marginBottom: '14px' }}>
              Administración
            </p>
            <h1 style={{ fontFamily: 'Fraunces, serif', fontWeight: 500, fontSize: '30px', color: '#0a0a0a' }}>
              Panel de Bahía Shops
            </h1>
            <p style={{ fontFamily: 'Poppins, sans-serif', fontWeight: 300, fontSize: '14px', color: 'rgba(10,10,10,0.45)', marginTop: '10px' }}>
              Todo lo que necesitás para que la plataforma funcione.
            </p>

            {errorConteo && (
              <p style={{ fontFamily: "'Inter', sans-serif", fontSize: '12px', fontWeight: 400, color: '#cc152b', backgroundColor: '#fce4e4', borderRadius: '6px', padding: '10px 14px', marginTop: '16px' }}>
                {errorConteo} Los números de las tarjetas pueden estar incompletos.
              </p>
            )}
          </div>

          <div
            className="max-w-[900px] mx-auto px-5 md:px-8 grid grid-cols-1 md:grid-cols-2"
            style={{ paddingBottom: '100px', gap: '16px' }}
          >
            {titularesPendientes > 0 && (
              <Tarjeta
                href="/admin/titulares"
                icono={<IconoBandera />}
                iconoFondo="#fce4e4"
                iconoColor="#cc152b"
                titulo="Revisar titular"
                desc="Tiendas cuya cuenta de Mercado Pago está a nombre de otra persona o empresa que el CUIT cargado."
                badge={`${titularesPendientes} para revisar`}
                badgeTipo="azul"
                flecha="Revisar →"
              />
            )}
            <Tarjeta
              href={hrefModeracion}
              icono={<IconoCheck />}
              iconoFondo="#fce4e4"
              iconoColor="#cc152b"
              titulo="Moderación"
              desc="Productos esperando tu revisión. Aprobar, rechazar, pedir cambios."
              badge={pendientesModeracion > 0 ? `${pendientesModeracion} ${pendientesModeracion === 1 ? 'nuevo' : 'nuevos'}` : null}
              badgeTipo="azul"
              nota={notaModeracion}
              flecha="Ir al panel →"
            />
            <Tarjeta
              href="/admin/denuncias"
              icono={<IconoBandera />}
              iconoFondo="#fbe8da"
              iconoColor="#8a3410"
              titulo="Denuncias"
              desc="Productos que denunció la gente y reseñas para revisar."
              badge={denunciasPendientes > 0 ? `${denunciasPendientes} ${denunciasPendientes === 1 ? 'nueva' : 'nuevas'}` : null}
              badgeTipo="naranja"
              borde={denunciasPendientes > 0 ? '#ecd2bf' : null}
              flecha="Ver denuncias →"
            />
            <Tarjeta
              href="/admin/vendedores"
              icono={<IconoTienda />}
              iconoFondo="#e8d4f0"
              iconoColor="#6b3fa0"
              titulo="Vendedores"
              desc="Vendedores registrados, estado de cada tienda, conexión con MercadoPago."
              badge={vendedoresNuevos > 0 ? `${vendedoresNuevos} ${vendedoresNuevos === 1 ? 'nuevo' : 'nuevos'}` : null}
              badgeTipo="neutro"
              flecha="Ver vendedores →"
            />
            <Tarjeta
              href="/admin/planes"
              icono={<IconoEtiqueta />}
              iconoFondo="#dcebf7"
              iconoColor="#015444"
              titulo="Planes"
              desc="Precio, tope de productos, fotos y carritos de cada plan. Se ve en /vender y en el panel de cada tienda."
              flecha="Ver planes →"
            />
            <Tarjeta
              href="/admin/colecciones"
              icono={<IconoRegalo />}
              iconoFondo="#d4e8f0"
              iconoColor="#1a6585"
              titulo="Cápsulas"
              desc="Creá colecciones temáticas e invitá vendedores a sumarse con sus productos."
              flecha="Gestionar cápsulas →"
            />
            <Tarjeta
              href="/admin/tesoros"
              icono={<IconoSparkles />}
              iconoFondo="#f1f29f"
              iconoColor="#6b6d00"
              titulo="Tesoros"
              desc="Seleccioná productos para la vitrina curada. Elegí destacados, cargá quotes de vendedores."
              badge={tesorosActivos > 0 ? tesorosActivos : null}
              badgeTipo="gris"
              flecha="Gestionar tesoros →"
            />
            <Tarjeta
              href="/admin/categorias"
              icono={<IconoCuadrados />}
              iconoFondo="#d0f0e0"
              iconoColor="#1a7a4a"
              titulo="Categorías"
              desc="Qué categorías están abiertas, cuántos vendedores tiene cada una, y abrir o cerrar a mano."
              flecha="Ver categorías →"
            />
            <Tarjeta
              href="/admin/ideas"
              icono={<IconoBombilla />}
              iconoFondo="#fef3c7"
              iconoColor="#92650a"
              titulo="Ideas pendientes"
              desc="Cosas para retomar más adelante: pestañas ocultas, funciones a medio pensar, mejoras sueltas."
              badge={ideasPendientes > 0 ? ideasPendientes : null}
              badgeTipo="gris"
              flecha="Ver ideas →"
            />
            <Tarjeta
              href="/admin/ciudades"
              icono={<IconoPin />}
              iconoFondo="#e7f6df"
              iconoColor="#015444"
              titulo="Ciudades pedidas"
              desc="Desde dónde nos piden, en el alta de tienda y en Local Shops: origen, ciudad y fecha."
              badge={ciudadesPedidas > 0 ? ciudadesPedidas : null}
              badgeTipo="gris"
              flecha="Ver ciudades →"
            />
            <Tarjeta
              href="/admin/servicios"
              icono={<IconoHerramienta />}
              iconoFondo="#f4e9e1"
              iconoColor="#015444"
              titulo="Servicios: anotados"
              desc="Quienes quieren sumarse"
              badge={serviciosAnotados > 0 ? serviciosAnotados : null}
              badgeTipo="gris"
              flecha="Ver anotados →"
            />
            <Tarjeta
              href="/admin/cuentas"
              icono={<IconoUsuario />}
              iconoFondo="#e1e7ff"
              iconoColor="#4164fe"
              titulo="Cuentas"
              desc="Buscá una cuenta por mail y eliminala. Pensado para las cuentas de prueba."
              flecha="Buscar una cuenta →"
            />
            <TarjetaVotos preguntas={votos} error={errorVotos} />
            <TarjetaRehacerHome />
          </div>
        </div>
      </div>
    </>
  )
}
