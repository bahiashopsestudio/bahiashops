'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { activarCategoria, AVISO_CATEGORIA } from '@/lib/categorias'
import Navbar from '@/components/Navbar'
import MenuTakeover from '@/components/MenuTakeover'
import VolverAtras from '@/components/VolverAtras'
import ModalContacto from '@/components/ModalContacto'
import BloqueEmailContacto from '@/components/BloqueEmailContacto'
import { normalizarEmail } from '@/lib/emailContacto'
import { CLAVE_CODIGO_EMAIL } from '@/lib/altaGuardada'
import BloqueHorarios, { HORARIOS_INICIALES } from '../nuevo/BloqueHorarios'
import TarjetaLinkNuevo, { proponerLinkNuevo } from './TarjetaLinkNuevo'
import {
  inputClasses, selectClasses, fuenteTitulo, fuenteAyuda, ayudaClasses, labelClasses,
  btnNegro, btnNegroInactivo, btnAmarillo, pillActiva, pillInactiva, fuentePill,
} from '@/lib/estilosVendedor'

const MENU_CATEGORIAS = ['moda','belleza-y-bienestar','joyeria-y-accesorios','hogar-y-deco','artes-y-oficios','bebes-y-maternidad','juegos-y-juguetes','mascotas','libros','deporte','vintage']

const EJEMPLOS_RED = {
  facebook: 'https://facebook.com/bahiashops',
  tiktok: 'https://tiktok.com/@bahiashops',
  otro: 'https://ejemplo.com/bahiashops',
}

const OPCIONES_DESPACHO = [
  { valor: 'mismo_dia',  label: 'Mismo día (si se compra dentro del horario)' },
  { valor: '24_48hs',    label: '24 a 48 horas hábiles' },
  { valor: '2_5_dias',   label: '2 a 5 días hábiles' },
  { valor: 'mas_5_dias', label: 'Más de 5 días / a coordinar' },
]

// El número se guarda como +549XXXXXXXXXX; en el campo se edita sin ese prefijo
function quitarPrefijo(telefono) {
  if (!telefono) return ''
  return telefono.replace(/\D/g, '').replace(/^549/, '')
}

function armarTelefonoCompleto(numero) {
  if (!numero) return null
  return '+549' + numero.replace(/\D/g, '')
}

export default function MisDatosVendedorPage() {
  const supabase = createClient()
  const router = useRouter()

  const [menuOpen, setMenuOpen] = useState(false)
  const [categoriasMenu, setCategoriasMenu] = useState([])

  const [cargando, setCargando] = useState(true)
  const [vendedorId, setVendedorId] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)
  const [guardado, setGuardado] = useState(false)
  const [avisoCategoria, setAvisoCategoria] = useState(null)
  const [modalCategoria, setModalCategoria] = useState(false)
  // El nombre como está en la base, y si la tienda está bloqueada: para la
  // tarjeta del link nuevo (TarjetaLinkNuevo), que aparece al guardar otro
  // nombre.
  const [nombreGuardado, setNombreGuardado] = useState('')
  const [bloqueada, setBloqueada] = useState(false)
  const [propuestaLink, setPropuestaLink] = useState(null)
  const tarjetaLink = useRef(null)

  // ── Catálogos ──
  const [categorias, setCategorias] = useState([])
  const [sellos, setSellos] = useState([])

  // ── Campos editables ──
  const [nombreNegocio, setNombreNegocio] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [sellosSeleccionados, setSellosSeleccionados] = useState([])
  const [sellosOriginales, setSellosOriginales] = useState([])
  const [descripcionCorta, setDescripcionCorta] = useState('')
  const [descripcionLarga, setDescripcionLarga] = useState('')
  const [instagram, setInstagram] = useState('')
  const [plataformaSitio, setPlataformaSitio] = useState('')
  const [sitioWeb, setSitioWeb] = useState('')
  const [redSecundariaTipo, setRedSecundariaTipo] = useState('')
  const [redSecundariaUrl, setRedSecundariaUrl] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [usarOtroEmail, setUsarOtroEmail] = useState(false)
  const [emailContacto, setEmailContacto] = useState('')
  // No se pudo leer el contacto guardado. Mientras tanto, guardar no lo toca:
  // los campos vacíos no pueden borrar lo que el vendedor ya tenía cargado.
  const [errorContacto, setErrorContacto] = useState(false)
  // El CUIT (064), enmascarado y de solo lectura: lo cambia el admin.
  const [cuitMascara, setCuitMascara] = useState(null)
  // El mail de contacto que tiene guardado la tienda, y si está confirmado
  // (migración 056). Un mail nuevo no lo reemplaza hasta confirmarlo.
  const [emailGuardado, setEmailGuardado] = useState({ email: null, confirmado: false })
  const [emailConfirmado, setEmailConfirmado] = useState(null)
  const [avisoMail, setAvisoMail] = useState(null)
  const [horarios, setHorarios] = useState(HORARIOS_INICIALES)
  const [notasHorarios, setNotasHorarios] = useState('')
  const [tiempoDespacho, setTiempoDespacho] = useState('')

  useEffect(() => {
    if (menuOpen) { document.body.style.overflow = 'hidden' } else { document.body.style.overflow = '' }
    return () => { document.body.style.overflow = '' }
  }, [menuOpen])

  useEffect(() => {
    async function cargar() {
      const { data: cats } = await supabase.from('categorias').select('id, nombre, slug, activa').order('orden')
      if (cats) {
        setCategorias(cats)
        setCategoriasMenu(cats.filter((c) => c.activa))
      }

      const { data: slls } = await supabase.from('sellos').select('id, nombre').eq('activa', true).order('orden')
      if (slls) setSellos(slls)

      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.replace('/entrar?next=%2Fvendedor%2Fdatos'); return }

      const { data: vendedor } = await supabase
        .from('vendedores')
        .select('id, nombre_negocio, categoria_id, descripcion_corta, descripcion_larga, instagram, plataforma_sitio, sitio_web, red_social_secundaria_tipo, red_social_secundaria_url, horarios_estructurados, notas_horarios, tiempo_despacho, bloqueado')
        .eq('usuario_id', user.id)
        .maybeSingle()

      if (!vendedor) { setCargando(false); return }

      setVendedorId(vendedor.id)
      setNombreNegocio(vendedor.nombre_negocio || '')
      setNombreGuardado(vendedor.nombre_negocio || '')
      setBloqueada(vendedor.bloqueado === true)
      setCategoriaId(vendedor.categoria_id ? String(vendedor.categoria_id) : '')
      setDescripcionCorta(vendedor.descripcion_corta || '')
      setDescripcionLarga(vendedor.descripcion_larga || '')
      setInstagram(vendedor.instagram || '')
      setPlataformaSitio(vendedor.plataforma_sitio || '')
      setSitioWeb(vendedor.sitio_web || '')
      setRedSecundariaTipo(vendedor.red_social_secundaria_tipo || '')
      setRedSecundariaUrl(vendedor.red_social_secundaria_url || '')
      // El contacto no se puede leer desde el navegador: va por la ruta de
      // datos privados. Si falla, la pantalla carga igual con esos campos
      // vacíos y un aviso.
      try {
        const res = await fetch('/api/vendedor/datos-privados')
        if (!res.ok) throw new Error('respuesta ' + res.status)
        const privados = await res.json()
        setWhatsapp(quitarPrefijo(privados.telefono_contacto))
        setCuitMascara(privados.cuit_enmascarado || null)
        setUsarOtroEmail(Boolean(privados.email_contacto))
        setEmailContacto(privados.email_contacto || '')
        setEmailGuardado({ email: privados.email_contacto || null, confirmado: !!privados.email_contacto_confirmado })
      } catch (err) {
        console.error('No se pudo cargar el contacto del vendedor:', err)
        setErrorContacto(true)
      }
      setHorarios(vendedor.horarios_estructurados || HORARIOS_INICIALES)
      setNotasHorarios(vendedor.notas_horarios || '')
      setTiempoDespacho(vendedor.tiempo_despacho || '')

      const { data: sellosVendedor } = await supabase
        .from('vendedor_sellos')
        .select('sello_id')
        .eq('vendedor_id', vendedor.id)
      const ids = sellosVendedor ? sellosVendedor.map((s) => s.sello_id) : []
      setSellosSeleccionados(ids)
      setSellosOriginales(ids)

      setCargando(false)
    }
    cargar()
  }, [])

  const menuCats = MENU_CATEGORIAS.map((s) => categoriasMenu.find((c) => c.slug === s)).filter(Boolean)
  const tienePlataforma = plataformaSitio !== '' && plataformaSitio !== 'no_tengo'
  const tieneRedSecundaria = redSecundariaTipo !== '' && redSecundariaTipo !== 'no_tengo'
  const placeholderRed = EJEMPLOS_RED[redSecundariaTipo] || 'https://...'

  function toggleSello(selloId) {
    setGuardado(false)
    setSellosSeleccionados((actuales) =>
      actuales.includes(selloId) ? actuales.filter((id) => id !== selloId) : [...actuales, selloId]
    )
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!vendedorId) return

    setError(null); setGuardado(false); setAvisoMail(null); setGuardando(true)

    // El mail de contacto: sin la opción, se saca; el mismo que estaba, queda;
    // uno nuevo, solo si se confirmó con el código. Si no, se guarda todo lo
    // demás y el mail anterior sigue (la base tampoco lo dejaría pasar).
    const nuevoMail = normalizarEmail(emailContacto)
    const mailAnterior = normalizarEmail(emailGuardado.email)
    let mailAGuardar
    if (!usarOtroEmail) mailAGuardar = null
    else if (nuevoMail === mailAnterior || nuevoMail === emailConfirmado) mailAGuardar = nuevoMail
    const mailSinConfirmar = usarOtroEmail && mailAGuardar === undefined

    // El slug no se regenera al renombrar: la tienda ya está publicada en /<slug>
    const { error: errorUpdate } = await supabase
      .from('vendedores')
      .update({
        nombre_negocio: nombreNegocio,
        categoria_id: categoriaId ? Number(categoriaId) : null,
        descripcion_corta: descripcionCorta,
        descripcion_larga: descripcionLarga || null,
        instagram,
        plataforma_sitio: plataformaSitio || null,
        sitio_web: tienePlataforma ? sitioWeb : null,
        red_social_secundaria_tipo: redSecundariaTipo || null,
        red_social_secundaria_url: tieneRedSecundaria ? redSecundariaUrl : null,
        // Si el contacto guardado no se pudo leer, no se manda: quedan los
        // valores que ya había.
        ...(errorContacto ? {} : {
          telefono_contacto: armarTelefonoCompleto(whatsapp),
          ...(mailAGuardar === undefined ? {} : { email_contacto: mailAGuardar }),
        }),
        horarios_estructurados: horarios,
        notas_horarios: notasHorarios || null,
        tiempo_despacho: tiempoDespacho || null,
      })
      .eq('id', vendedorId)

    if (errorUpdate) {
      // La confirmación del mail venció (24 horas) antes de guardar.
      if (errorUpdate.code === 'BS422') {
        setEmailConfirmado(null)
        setError('Para guardar ese mail, confirmalo de nuevo con el código. No se guardó ningún cambio.')
      } else {
        setError(errorUpdate.message)
      }
      setGuardando(false)
      return
    }

    if (!errorContacto && mailAGuardar !== undefined && mailAGuardar !== mailAnterior) {
      setEmailGuardado({ email: mailAGuardar, confirmado: mailAGuardar !== null })
    }
    if (mailSinConfirmar) {
      setAvisoMail(emailGuardado.email
        ? `El mail nuevo todavía no está confirmado: guardamos el resto y los avisos siguen llegando a ${emailGuardado.email}.`
        : 'El mail nuevo todavía no está confirmado: guardamos el resto y los avisos siguen llegando al mail de tu cuenta.')
    }

    // Abrir la categoría si estaba cerrada (mismo criterio que el alta). Va
    // por el servidor: el navegador no puede escribir en 'categorias'.
    setAvisoCategoria(null)
    if (categoriaId) {
      const catElegida = categorias.find((c) => c.id === Number(categoriaId))
      if (catElegida && !catElegida.activa) {
        const resultado = await activarCategoria(categoriaId)
        if (!resultado.ok) setAvisoCategoria(AVISO_CATEGORIA)
      }
    }

    // Sincronizar sellos: borrar los que sacó, insertar los que agregó
    const quitados = sellosOriginales.filter((id) => !sellosSeleccionados.includes(id))
    const agregados = sellosSeleccionados.filter((id) => !sellosOriginales.includes(id))

    if (quitados.length > 0) {
      const { error: errorBorrar } = await supabase
        .from('vendedor_sellos')
        .delete()
        .eq('vendedor_id', vendedorId)
        .in('sello_id', quitados)
      if (errorBorrar) console.error('Error al quitar sellos:', errorBorrar.message)
    }

    if (agregados.length > 0) {
      const { error: errorAgregar } = await supabase
        .from('vendedor_sellos')
        .insert(agregados.map((selloId) => ({ vendedor_id: vendedorId, sello_id: selloId })))
      if (errorAgregar) console.error('Error al agregar sellos:', errorAgregar.message)
    }

    setSellosOriginales(sellosSeleccionados)

    // Otro nombre: ¿quiere que el link también cambie? El link nunca cambia
    // solo. La tarjeta sale junto al aviso de guardado, ya revisada.
    const nombreNuevo = nombreNegocio.trim() !== nombreGuardado.trim()
    setNombreGuardado(nombreNegocio)
    const propuesta = nombreNuevo && !bloqueada ? await proponerLinkNuevo(nombreNegocio) : null
    if (propuesta || nombreNuevo) setPropuestaLink(propuesta)

    setGuardando(false)
    setGuardado(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // La pantalla baja hasta la tarjeta del link cuando aparece.
  useEffect(() => {
    if (propuestaLink) tarjetaLink.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [propuestaLink])

  // ── Render ──

  const fuentes = (
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,100..900&family=Poppins:wght@300;400;500&family=Inter:wght@200;300;400;500;600;700;800;900&display=swap" />
  )

  if (cargando) {
    return (
      <>
        {fuentes}
        <div className="min-h-screen bg-white flex items-center justify-center" style={{ fontFamily: "'Inter', sans-serif" }}>
          <span className="text-[#0a0a0a]/30 text-sm font-light">Cargando...</span>
        </div>
      </>
    )
  }

  if (!vendedorId) {
    return (
      <>
        {fuentes}
        <div className="min-h-screen bg-white flex items-center justify-center" style={{ fontFamily: "'Inter', sans-serif" }}>
          <span className="text-[#0a0a0a]/30 text-sm font-light">No encontramos tu cuenta de vendedor.</span>
        </div>
      </>
    )
  }

  return (
    <>
      {fuentes}

      <div className="min-h-screen bg-white" style={{ fontFamily: "'Inter', sans-serif" }}>
        {menuOpen && <MenuTakeover categorias={menuCats} onClose={() => setMenuOpen(false)} />}
        <Navbar onToggleMenu={() => setMenuOpen(!menuOpen)} variant="solid" />

        <div className="pt-20 pb-24 px-4 md:px-8">
          <div className="max-w-xl mx-auto">
            <VolverAtras href="/perfil" texto="Volver a Mi perfil" />

            <h1 className="text-2xl md:text-3xl mb-2" style={fuenteTitulo}>
              Mis datos
            </h1>
            <p style={{ ...fuenteAyuda, fontSize: '14px', color: 'rgba(10,10,10,0.45)', marginBottom: '32px' }}>
              Todo lo que cargaste al sumar tu emprendimiento. Podés cambiarlo cuando quieras.
            </p>

            {guardado && (
              <div className="mb-6 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800">
                ✓ Listo, guardamos tus cambios.
              </div>
            )}

            {propuestaLink && (
              <TarjetaLinkNuevo
                key={propuestaLink.sugerido}
                ref={tarjetaLink}
                propuesta={propuestaLink}
                onDejar={() => setPropuestaLink(null)}
                onCambiar={(link) => router.push(`/vendedor/perfil?nuevo-link=${encodeURIComponent(link)}`)}
              />
            )}

            {avisoMail && (
              <div className="mb-6 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
                {avisoMail}
              </div>
            )}

            {avisoCategoria && (
              <div className="mb-6 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
                {avisoCategoria}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-6" onChange={() => setGuardado(false)}>

              {/* ═══ TU EMPRENDIMIENTO ═══ */}
              <h2 className="text-lg md:text-xl m-0" style={fuenteTitulo}>Tu emprendimiento</h2>

              <label className="flex flex-col gap-1.5">
                <span className={labelClasses}>Nombre del emprendimiento *</span>
                <span className={ayudaClasses} style={fuenteAyuda}>
                  La dirección pública de tu tienda no cambia aunque cambies el nombre.
                </span>
                <input type="text" required maxLength={80} value={nombreNegocio}
                  onChange={(e) => setNombreNegocio(e.target.value)} className={inputClasses} />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className={labelClasses}>Categoría / rubro *</span>
                <span className={ayudaClasses} style={fuenteAyuda}>El rubro principal de tu emprendimiento.</span>
                <select required value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)} className={selectClasses}>
                  <option value="">Elegí tu rubro</option>
                  {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </label>

              <button type="button" onClick={() => setModalCategoria(true)}
                className={`self-start -mt-2 ${btnAmarillo}`}>
                ¿No encontrás tu categoría?
              </button>

              <div className="flex flex-col gap-1.5 py-3">
                <span className={labelClasses}>
                  Sellos <span className={ayudaClasses} style={fuenteAyuda}>(opcional)</span>
                </span>
                <span className={ayudaClasses} style={fuenteAyuda}>
                  ¿Tu emprendimiento tiene alguno de estos sellos? Elegí los que apliquen.
                </span>
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {sellos.map((s) => (
                    <button key={s.id} type="button" onClick={() => toggleSello(s.id)}
                      className={sellosSeleccionados.includes(s.id) ? pillActiva : pillInactiva}
                      style={fuentePill}>
                      {s.nombre}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className={labelClasses}>
                  Descripción corta * <span className={ayudaClasses} style={fuenteAyuda}>(una línea, es lo primero que van a leer los compradores sobre tu emprendimiento)</span>
                </span>
                <input type="text" required maxLength={140} value={descripcionCorta}
                  onChange={(e) => setDescripcionCorta(e.target.value)} className={inputClasses} />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className={labelClasses}>
                  Descripción larga <span className={ayudaClasses} style={fuenteAyuda}>(opcional)</span>
                </span>
                <textarea rows={5} maxLength={1000} value={descripcionLarga}
                  onChange={(e) => setDescripcionLarga(e.target.value)}
                  className={`${inputClasses} font-[inherit]`} />
              </label>

              {/* ═══ CONTACTO Y REDES ═══ */}
              <h2 className="text-lg md:text-xl m-0 mt-4" style={fuenteTitulo}>Contacto y redes</h2>

              <label className="flex flex-col gap-1.5">
                <span className={labelClasses}>Instagram *</span>
                <input type="text" required placeholder="bahiashops (sin @)" value={instagram}
                  onChange={(e) => setInstagram(e.target.value.replace('@', ''))} className={inputClasses} />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className={labelClasses}>Sitio web propio</span>
                <select value={plataformaSitio} onChange={(e) => setPlataformaSitio(e.target.value)} className={selectClasses}>
                  <option value="">Elegí una opción</option>
                  <option value="no_tengo">No tengo sitio web</option>
                  <option value="tienda_nube">Tienda Nube</option>
                  <option value="empretienda">Empretienda</option>
                  <option value="mercado_shops">Mercado Shops</option>
                  <option value="shopify">Shopify</option>
                  <option value="wordpress">WordPress / WooCommerce</option>
                  <option value="wix">Wix</option>
                  <option value="hecho_a_medida">Hecho a medida</option>
                  <option value="otro">Otro</option>
                </select>
              </label>

              {tienePlataforma && (
                <label className="flex flex-col gap-1.5">
                  <span className={labelClasses}>URL del sitio *</span>
                  <input type="url" required placeholder="https://bahiashops.com.ar" value={sitioWeb}
                    onChange={(e) => setSitioWeb(e.target.value)} className={inputClasses} />
                </label>
              )}

              <label className="flex flex-col gap-1.5">
                <span className={labelClasses}>Otra red social</span>
                <select value={redSecundariaTipo} onChange={(e) => setRedSecundariaTipo(e.target.value)} className={selectClasses}>
                  <option value="">Elegí una opción</option>
                  <option value="no_tengo">No tengo otra red</option>
                  <option value="facebook">Facebook</option>
                  <option value="tiktok">TikTok</option>
                  <option value="otro">Otro</option>
                </select>
              </label>

              {tieneRedSecundaria && (
                <label className="flex flex-col gap-1.5">
                  <span className={labelClasses}>URL o usuario *</span>
                  <input type="text" required placeholder={placeholderRed} value={redSecundariaUrl}
                    onChange={(e) => setRedSecundariaUrl(e.target.value)} className={inputClasses} />
                </label>
              )}

              {errorContacto && (
                <p className="m-0 text-xs text-[#0a0a0a]/40 font-light">
                  No pudimos cargar tu WhatsApp y tu email de contacto. Si guardás ahora, esos dos quedan como estaban. Recargá la página para verlos.
                </p>
              )}

              <label className="flex flex-col gap-1.5">
                <span className={labelClasses}>
                  WhatsApp <span className={ayudaClasses} style={fuenteAyuda}>(recomendado)</span>
                </span>
                <div className="flex gap-2 items-stretch">
                  <span className="px-3 py-2.5 border border-gray-300 rounded-lg bg-[#F5F2EC] text-[#0a0a0a]/40 flex items-center text-sm font-light">
                    +54 9
                  </span>
                  <input type="tel" placeholder="291 555 1234 (sin 0 y sin 15)" value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value.replace(/\D/g, ''))}
                    className={`${inputClasses} flex-1`} />
                </div>
              </label>

              <BloqueEmailContacto
                usar={usarOtroEmail}
                onUsar={setUsarOtroEmail}
                email={emailContacto}
                onEmail={setEmailContacto}
                confirmado={emailConfirmado}
                onConfirmado={setEmailConfirmado}
                guardado={emailGuardado}
                clave={CLAVE_CODIGO_EMAIL}
                clases={{ input: inputClasses, label: labelClasses }}
              />
              {usarOtroEmail && emailGuardado.email && !emailGuardado.confirmado
                && normalizarEmail(emailContacto) === normalizarEmail(emailGuardado.email) && (
                <p className="m-0 -mt-3 text-[13px] text-amber-800">
                  Este mail todavía no está confirmado: mientras tanto, los avisos llegan al mail de tu cuenta. Tocá «Enviar código» para confirmarlo.
                </p>
              )}

              {cuitMascara && (
                <p className="m-0 text-sm text-[#0a0a0a]/60 font-light">
                  CUIT {cuitMascara} · no se muestra en la tienda. Para cambiarlo, escribinos a hola@bahiashops.com.ar.
                </p>
              )}

              {/* ═══ DISPONIBILIDAD Y DESPACHO ═══ */}
              <h2 className="text-lg md:text-xl m-0 mt-4" style={fuenteTitulo}>Disponibilidad y despacho</h2>

              <div className="rounded-2xl border border-[#0a0a0a]/5 p-5 flex flex-col gap-6">
                <div>
                  <span className={`block mb-2 ${labelClasses}`}>Horarios de atención</span>
                  <BloqueHorarios valor={horarios} onChange={setHorarios} notas={notasHorarios} onNotasChange={setNotasHorarios} />
                </div>

                <div className="flex flex-col gap-2.5">
                  <span className={labelClasses}>Tiempo de despacho *</span>
                  <span className={`${ayudaClasses} mb-1`} style={fuenteAyuda}>Cuánto te lleva en general despachar un pedido.</span>
                  {OPCIONES_DESPACHO.map((opcion) => (
                    <label key={opcion.valor} className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name="tiempo_despacho" value={opcion.valor}
                        checked={tiempoDespacho === opcion.valor}
                        onChange={(e) => setTiempoDespacho(e.target.value)} required className="accent-[#0a0a0a]" />
                      <span className="text-sm">{opcion.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Formas de entrega: viven en su propia página, con los precios */}
              <Link href="/vendedor/envios"
                className="flex items-center gap-3 px-5 py-4 rounded-2xl border border-[#0a0a0a]/5 hover:bg-[#F5F2EC] transition-colors no-underline">
                <span className="text-lg">🚚</span>
                <div className="flex-1">
                  <span className="block text-sm text-[#0a0a0a]">Cómo entregás</span>
                  <span className={ayudaClasses} style={fuenteAyuda}>
                    Retiro, envío de la tienda, correo o coordinar: se eligen acá, con sus precios.
                  </span>
                </div>
                <svg className="w-4 h-4 text-[#0a0a0a]/15 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                </svg>
              </Link>

              {/* Ubicación: vive en su propia página porque necesita el mapa */}
              <Link href="/vendedor/ubicacion"
                className="flex items-center gap-3 px-5 py-4 rounded-2xl border border-[#0a0a0a]/5 hover:bg-[#F5F2EC] transition-colors no-underline">
                <span className="text-lg">📍</span>
                <div className="flex-1">
                  <span className="block text-sm text-[#0a0a0a]">Mi ubicación</span>
                  <span className={ayudaClasses} style={fuenteAyuda}>
                    Localidad, dirección y barrio se editan acá, con el mapa.
                  </span>
                </div>
                <svg className="w-4 h-4 text-[#0a0a0a]/15 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                </svg>
              </Link>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-800 text-sm">
                  {error}
                </div>
              )}

              <div className="flex justify-end mt-2">
                <button type="submit" disabled={guardando}
                  className={`px-6 py-2.5 ${guardando ? btnNegroInactivo : btnNegro}`}>
                  {guardando ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <ModalContacto
        abierto={modalCategoria}
        onClose={() => setModalCategoria(false)}
        titulo="¿No encontrás tu categoría?"
        subtitulo="Contanos cuál te falta y la evaluamos."
        contexto="Categoría faltante — datos del vendedor"
      />
    </>
  )
}
