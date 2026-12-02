'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { activarCategoria, AVISO_CATEGORIA } from '@/lib/categorias'
import BloqueHorarios, { HORARIOS_INICIALES } from './BloqueHorarios'
import PreguntaCiudad from './PreguntaCiudad'
import ModalContacto from '@/components/ModalContacto'
import { useCasillaCondiciones, useCondicionesDeLaCuenta, registrarAceptacion } from '@/components/CasillaCondiciones'
import BloqueEmailContacto from '@/components/BloqueEmailContacto'
import { normalizarEmail } from '@/lib/emailContacto'
import { cuitValido, dniValido, soloNumeros, cuitNoCoincideConDni, esCuitDeEmpresa, MENSAJES_CUIT, MENSAJES_DNI } from '@/lib/identidad'
import { leerAltaGuardada, guardarAlta, borrarAltaGuardada, CLAVE_CODIGO_EMAIL } from '@/lib/altaGuardada'
import BloqueUbicacion, { guardarUbicacion } from '@/components/BloqueUbicacion'
import BloqueEntrega, { ENTREGA_VACIA, errorEntrega, guardarEntrega } from '@/components/BloqueEntrega'
import CampoLink, { useRevisionLink } from './CampoLink'
import { linkDesdeNombre, limpiarFinal, problemaDelLinkEnLaBase } from '@/lib/linkTienda'
import {
  inputClasses, selectClasses, fuenteTitulo, fuenteAyuda, ayudaClasses,
  btnNegro, btnNegroInactivo, btnLinea, btnAmarillo, pillActiva, pillInactiva, fuentePill,
} from '@/lib/estilosVendedor'

const EJEMPLOS_RED = {
  facebook: 'https://facebook.com/bahiashops',
  tiktok: 'https://tiktok.com/@bahiashops',
  otro: 'https://ejemplo.com/bahiashops',
}

const TITULOS_PASOS = {
  1: 'Tu emprendimiento',
  2: 'Ubicación',
  3: 'Cómo entregás',
  4: 'Disponibilidad y despacho',
}
const ULTIMO_PASO = 4

// La línea que separa las partes del formulario: la misma que separa las
// secciones de /sobre-nosotros (1 px, casi negra). El espacio arriba y abajo
// lo pone el gap del formulario.
function Separador() {
  return <div aria-hidden="true" style={{ borderTop: '1px solid rgba(10,10,10,0.85)' }} />
}

// Los estilos viven en @/lib/estilosVendedor para que el alta y "Mis datos" no se separen

// panel: a dónde va al terminar (con ?suscribirme=basico si vino de «Sumarme
// con el Básico» de /vender).
export default function FormularioVendedor({ userId, panel = '/vendedor/perfil' }) {
  const router = useRouter()
  const supabase = createClient()

  const [nombreNegocio, setNombreNegocio] = useState('')

  // El link de la tienda (bahiashops.com.ar/<link>, CampoLink). Se completa
  // solo desde el nombre, todo junto, hasta que la persona toca el campo.
  const [link, setLink] = useState('')
  const [linkTocado, setLinkTocado] = useState(false)
  const { revision, revisar, mostrar } = useRevisionLink()
  const campoLink = useRef(null)
  // «Siguiente» del paso 1 solo avanza con el link revisado y disponible.
  const linkListo = revision.estado === 'disponible' && revision.link === limpiarFinal(link)
  const [descripcionCorta, setDescripcionCorta] = useState('')
  const [descripcionLarga, setDescripcionLarga] = useState('')
  const [instagram, setInstagram] = useState('')
  const [plataformaSitio, setPlataformaSitio] = useState('')
  const [sitioWeb, setSitioWeb] = useState('')
  const [redSecundariaTipo, setRedSecundariaTipo] = useState('')
  const [redSecundariaUrl, setRedSecundariaUrl] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [usarOtroEmail, setUsarOtroEmail] = useState(false)
  const [modalCategoria, setModalCategoria] = useState(false)
  const [emailContacto, setEmailContacto] = useState('')

  // CUIT de la tienda y, si la cuenta no lo tiene, DNI de la dueña (064). Se
  // verifican al pasar del paso 1 y se guardan después del alta, por el
  // servidor. El DNI no se guarda en el borrador del navegador.
  const [cuit, setCuit] = useState('')
  // A nombre de quién está el CUIT (067): 'propio' | 'tercero', y la razón
  // social o el nombre del titular si es de una empresa u otra persona.
  const [titularCuit, setTitularCuit] = useState(null)
  const [titularNombre, setTitularNombre] = useState('')
  const [dni, setDni] = useState('')
  const [tieneDniCuenta, setTieneDniCuenta] = useState(null)
  const [erroresIdentidad, setErroresIdentidad] = useState({})
  const [verificandoIdentidad, setVerificandoIdentidad] = useState(false)

  // Lo que armó el bloque de ubicación (paso 2). Se guarda después del alta,
  // por /api/vendedor/ubicacion: el navegador no escribe esas columnas.
  const [ubicacion, setUbicacion] = useState(null)

  const [localidades, setLocalidades] = useState([])
  const [estadoLocalidades, setEstadoLocalidades] = useState('cargando')
  // La que eligió en la pregunta del principio: el paso 2 arranca con ella.
  const [localidadElegida, setLocalidadElegida] = useState(null)
  const [barrios, setBarrios] = useState([])
  const [categorias, setCategorias] = useState([])
  const [categoriaId, setCategoriaId] = useState('')

  // ── Sellos ──
  const [sellos, setSellos] = useState([])
  const [sellosSeleccionados, setSellosSeleccionados] = useState([])

  // ── Flujo Alimentos ──
  const [alimentosCamino, setAlimentosCamino] = useState(null)
  const [leadNombre, setLeadNombre] = useState('')
  const [leadWhatsapp, setLeadWhatsapp] = useState('')
  const [leadQueHace, setLeadQueHace] = useState('')
  const [leadEmail, setLeadEmail] = useState('')
  const [leadEnviado, setLeadEnviado] = useState(false)
  const [enviandoLead, setEnviandoLead] = useState(false)

  const esAlimentos = categoriaId === '12'

  async function enviarLeadGastronomia() {
    if (!leadNombre.trim() || !leadQueHace.trim()) {
      alert('Completá tu nombre y qué hacés.')
      return
    }
    setEnviandoLead(true)
    try {
      // Lo guarda el servidor y avisa por mail (el navegador ya no puede
      // escribir en leads_gastronomia, migración 032).
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: leadNombre.trim(),
          whatsapp: leadWhatsapp ? '+549' + leadWhatsapp.replace(/\D/g, '') : null,
          queHace: leadQueHace.trim(),
          email: leadEmail.trim() || null,
        }),
      })
      if (!res.ok) {
        const datos = await res.json().catch(() => ({}))
        throw new Error(datos.error || 'No se pudo guardar.')
      }
      setLeadEnviado(true)
    } catch (err) {
      console.error('Error enviando lead:', err)
      alert('Hubo un error. Probá de nuevo.')
    } finally {
      setEnviandoLead(false)
    }
  }

  function toggleSello(selloId) {
    setSellosSeleccionados((actuales) =>
      actuales.includes(selloId)
        ? actuales.filter((id) => id !== selloId)
        : [...actuales, selloId]
    )
  }

  const [horarios, setHorarios] = useState(HORARIOS_INICIALES)
  const [notasHorarios, setNotasHorarios] = useState('')
  const [tiempoDespacho, setTiempoDespacho] = useState('')
  // Paso 3, obligatorio: al menos una forma de entrega elegida a propósito.
  // Se guarda después del alta, por /api/vendedor/entrega.
  const [entrega, setEntrega] = useState(ENTREGA_VACIA)

  // 0 es la pregunta por la ciudad, antes de los pasos numerados.
  const [paso, setPaso] = useState(0)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)

  // La red de seguridad de los Términos (paso 0): si la cuenta no aceptó la
  // versión vigente, la casilla traba las ciudades. La base tampoco deja
  // crear la tienda sin la aceptación (migración 055, código BS412).
  const [condiciones, setCondiciones] = useCondicionesDeLaCuenta(supabase, userId)
  const casilla = useCasillaCondiciones()
  const [errorCondiciones, setErrorCondiciones] = useState(null)

  async function aceptarSiFalta() {
    if (condiciones !== 'falta') return true
    if (!casilla.exigir()) return false
    setErrorCondiciones(null)
    const resultado = await registrarAceptacion('alta_tienda')
    if (!resultado.ok) {
      setErrorCondiciones(resultado.error)
      return false
    }
    setCondiciones('ok')
    return true
  }
  // La tienda se guardó pero su categoría no se pudo abrir, o su ubicación no
  // se pudo guardar. No es motivo para deshacer nada: se avisa y se sigue.
  const [avisosAlta, setAvisosAlta] = useState([])

  // El mail de contacto que quedó confirmado con el código (migración 056).
  // Sin él, «Siguiente» del paso 1 no avanza.
  const [emailConfirmado, setEmailConfirmado] = useState(null)
  const [avisoMail, setAvisoMail] = useState(false)
  const bloqueMail = useRef(null)
  const bloqueIdentidad = useRef(null)
  const faltaConfirmarMail = usarOtroEmail && normalizarEmail(emailContacto) !== emailConfirmado

  // Lo completado se guarda en el navegador, por si la página se recarga (en
  // el celular pasa al ir a buscar el código). Se recupera una vez, al
  // entrar, y se borra cuando la tienda se crea. El código no se guarda.
  const [recuperado, setRecuperado] = useState(false)
  // Va en un efecto porque localStorage solo existe en el navegador.
  useEffect(() => {
    const g = leerAltaGuardada(userId)
    if (g) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNombreNegocio(g.nombreNegocio ?? ''); setDescripcionCorta(g.descripcionCorta ?? '')
      // El link y si la persona lo tocó. Un borrador de antes del campo del
      // link no lo trae: sale del nombre, como siempre.
      setLinkTocado(!!g.linkTocado)
      setLink(g.linkTocado && typeof g.link === 'string' ? g.link : linkDesdeNombre(g.nombreNegocio ?? ''))
      setDescripcionLarga(g.descripcionLarga ?? ''); setInstagram(g.instagram ?? '')
      setPlataformaSitio(g.plataformaSitio ?? ''); setSitioWeb(g.sitioWeb ?? '')
      setRedSecundariaTipo(g.redSecundariaTipo ?? ''); setRedSecundariaUrl(g.redSecundariaUrl ?? '')
      setWhatsapp(g.whatsapp ?? ''); setUsarOtroEmail(!!g.usarOtroEmail); setEmailContacto(g.emailContacto ?? '')
      setCuit(g.cuit ?? ''); setTitularCuit(g.titularCuit ?? null); setTitularNombre(g.titularNombre ?? '')
      setCategoriaId(g.categoriaId ?? ''); setSellosSeleccionados(Array.isArray(g.sellosSeleccionados) ? g.sellosSeleccionados : [])
      setAlimentosCamino(g.alimentosCamino ?? null)
      if (g.horarios) setHorarios(g.horarios)
      setNotasHorarios(g.notasHorarios ?? ''); setTiempoDespacho(g.tiempoDespacho ?? '')
      if (g.entrega) setEntrega(g.entrega)
      setUbicacion(g.ubicacion ?? null); setLocalidadElegida(g.localidadElegida ?? null)
      if (Number.isInteger(g.paso) && g.paso > 0) setPaso(g.paso)
    }
    setRecuperado(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  useEffect(() => {
    if (!recuperado) return
    guardarAlta(userId, {
      nombreNegocio, link, linkTocado, descripcionCorta, descripcionLarga, instagram, plataformaSitio, sitioWeb,
      redSecundariaTipo, redSecundariaUrl, whatsapp, usarOtroEmail, emailContacto, categoriaId,
      sellosSeleccionados, alimentosCamino, horarios, notasHorarios, tiempoDespacho, entrega,
      ubicacion, localidadElegida, paso, cuit, titularCuit, titularNombre,
    })
  }, [recuperado, userId, nombreNegocio, link, linkTocado, descripcionCorta, descripcionLarga, instagram, plataformaSitio, sitioWeb,
    redSecundariaTipo, redSecundariaUrl, whatsapp, usarOtroEmail, emailContacto, categoriaId, cuit, titularCuit, titularNombre,
    sellosSeleccionados, alimentosCamino, horarios, notasHorarios, tiempoDespacho, entrega,
    ubicacion, localidadElegida, paso])

  // Al llegar al paso 1 con un link sin revisar (el borrador recuperado, o al
  // volver desde la ciudad), se revisa enseguida.
  useEffect(() => {
    if (!recuperado || paso !== 1 || revision.estado !== 'vacio') return
    const actual = limpiarFinal(link)
    if (actual) revisar(actual, { nombre: nombreNegocio, demora: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recuperado, paso])

  // ¿La cuenta ya tiene DNI? (064) Si no se puede saber, se pide: si ya lo
  // tenía, el servidor no lo cambia.
  useEffect(() => {
    let vigente = true
    fetch('/api/vendedor/identidad')
      .then((res) => (res.ok ? res.json() : null))
      .then((datos) => { if (vigente) setTieneDniCuenta(!!datos?.tiene_dni) })
      .catch(() => { if (vigente) setTieneDniCuenta(false) })
    return () => { vigente = false }
  }, [userId])

  // Lo que viaja a /api/vendedor/identidad (al verificar y al guardar).
  function cuerpoIdentidad() {
    return {
      cuit: soloNumeros(cuit),
      titular: titularCuit,
      titularNombre: titularCuit === 'tercero' ? titularNombre.trim() : undefined,
      dni: tieneDniCuenta ? undefined : soloNumeros(dni),
    }
  }

  // Formato en el navegador y, si está bien, que no estén en uso (servidor).
  async function verificarIdentidad() {
    const errores = {}
    if (!cuitValido(cuit)) errores.cuit = soloNumeros(cuit) ? MENSAJES_CUIT.invalido : 'Falta el CUIT.'
    // A nombre de quién está (067).
    if (!titularCuit) errores.titular = 'Elegí a nombre de quién está el CUIT.'
    else if (titularCuit === 'tercero' && titularNombre.trim().length < 2) errores.titular = MENSAJES_CUIT.falta_titular
    else if (titularCuit === 'propio' && cuitValido(cuit) && esCuitDeEmpresa(cuit)) errores.cuit = MENSAJES_CUIT.titular_empresa
    else if (titularCuit === 'propio' && cuitNoCoincideConDni(cuit, dni)) errores.cuit = MENSAJES_CUIT.no_coincide_dni
    if (!tieneDniCuenta && !dniValido(dni)) errores.dni = soloNumeros(dni) ? MENSAJES_DNI.invalido : 'Falta tu DNI.'
    if (Object.keys(errores).length > 0) { setErroresIdentidad(errores); return false }

    setVerificandoIdentidad(true)
    try {
      const res = await fetch('/api/vendedor/identidad', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...cuerpoIdentidad(), soloVerificar: true }),
      })
      const datos = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErroresIdentidad(datos.errores || { cuit: datos.error || 'No pudimos revisar el CUIT. Probá de nuevo.' })
        return false
      }
      setErroresIdentidad({})
      return true
    } catch {
      setErroresIdentidad({ cuit: 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.' })
      return false
    } finally {
      setVerificandoIdentidad(false)
    }
  }

  useEffect(() => {
    async function cargarDatos() {
      // Solo las localidades activas (migración 017): las que no tienen
      // barrios no se ofrecen, y la base rechaza un alta en ellas.
      const { data: locs } = await supabase.from('localidades').select('id, nombre').eq('activa', true).order('nombre')
      const { data: brs } = await supabase.from('barrios').select('id, nombre, localidad_id').order('nombre')

      // TODAS las categorías, abiertas y cerradas — no filtrar por 'activa'
      // acá. Este selector es el único lugar donde una categoría cerrada se
      // puede elegir, y elegirla es lo que la abre. Si se filtrara, ninguna
      // categoría nueva podría abrirse nunca.
      const { data: cats } = await supabase
        .from('categorias')
        .select('id, nombre, activa')
        .order('orden')

      // Sellos activos
      const { data: slls } = await supabase
        .from('sellos')
        .select('id, nombre')
        .eq('activa', true)
        .order('orden')

      if (locs) setLocalidades(locs)
      setEstadoLocalidades(locs ? 'ok' : 'error')
      if (brs) setBarrios(brs)
      if (cats) setCategorias(cats)
      if (slls) setSellos(slls)
    }
    cargarDatos()
  }, [])

  // El envío de la tienda se mide desde el punto del paso 2 (el exacto, o el
  // centro del círculo).
  const tienePuntoAlta = !!ubicacion?.completo && ubicacion?.lat != null && ubicacion?.lng != null
  const tienePlataforma = plataformaSitio !== '' && plataformaSitio !== 'no_tengo'
  const tieneRedSecundaria = redSecundariaTipo !== '' && redSecundariaTipo !== 'no_tengo'
  const placeholderRed = EJEMPLOS_RED[redSecundariaTipo] || 'https://...'

  function armarTelefonoCompleto(numero) {
    if (!numero) return null
    return '+549' + numero.replace(/\D/g, '')
  }

  // Si cambia de localidad, lo cargado en el paso 2 era de la otra.
  function elegirLocalidad(id) {
    if (id !== localidadElegida) setUbicacion(null)
    setLocalidadElegida(id)
    setError(null)
    setPaso(1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function irAlAnterior() {
    setPaso((p) => p - 1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSubmit(e) {
    e.preventDefault()
    // El mapa no tiene un campo "required": la ubicación se valida acá.
    if (paso === 2 && !ubicacion?.completo) {
      setError(ubicacion?.faltante || 'Completá tu ubicación.')
      return
    }
    if (paso === 3) {
      const problema = errorEntrega(entrega, { tienePunto: tienePuntoAlta })
      if (problema) { setError(problema); return }
    }
    // El link tiene que estar revisado y disponible. Si no, «Siguiente» lleva
    // al campo (y, si todavía no se revisó o falló la conexión, lo revisa).
    if (paso === 1 && !linkListo) {
      const actual = limpiarFinal(link)
      if (actual !== link) setLink(actual)
      if (revision.link !== actual || ['vacio', 'sin_conexion', 'limite'].includes(revision.estado)) {
        revisar(actual, { nombre: nombreNegocio, demora: 0 })
      }
      campoLink.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      campoLink.current?.querySelector('input')?.focus({ preventScroll: true })
      return
    }
    // Con «Usar otro email», el mail tiene que estar confirmado con el código.
    if (paso === 1 && faltaConfirmarMail) {
      setAvisoMail(true)
      bloqueMail.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    // CUIT (y DNI si falta): formato y que no estén en uso, antes de seguir.
    if (paso === 1 && !(await verificarIdentidad())) {
      bloqueIdentidad.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    if (paso < ULTIMO_PASO) { setError(null); setAvisoMail(false); setPaso((p) => p + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); return }

    setError(null); setGuardando(true)
    // El link que la persona vio disponible en el paso 1. La base lo vuelve a
    // revisar al crear la tienda (vendedores_validar_link, 069).
    const slug = limpiarFinal(link)

    // Insertar vendedor
    const { data: vendedorNuevo, error: errorInsert } = await supabase
      .from('vendedores')
      .insert({
        usuario_id: userId, categoria_id: categoriaId ? Number(categoriaId) : null,
        nombre_negocio: nombreNegocio, slug, descripcion_corta: descripcionCorta,
        descripcion_larga: descripcionLarga || null, instagram,
        plataforma_sitio: plataformaSitio || null, sitio_web: tienePlataforma ? sitioWeb : null,
        red_social_secundaria_tipo: redSecundariaTipo || null,
        red_social_secundaria_url: tieneRedSecundaria ? redSecundariaUrl : null,
        telefono_contacto: armarTelefonoCompleto(whatsapp),
        email_contacto: usarOtroEmail ? emailContacto : null,
        horarios_estructurados: horarios,
        notas_horarios: notasHorarios || null, tiempo_despacho: tiempoDespacho || null,
      })
      .select('id')
      .single()

    // La base no deja crear la tienda sin la aceptación de los Términos
    // vigentes (055). Pasa si cambiaron con la página abierta: de vuelta a la
    // pregunta del principio, con la casilla. Lo cargado no se pierde.
    if (errorInsert?.code === 'BS412') {
      setCondiciones('falta')
      setErrorCondiciones('Para crear tu tienda, primero aceptá los Términos y condiciones y la Política de privacidad. Lo que cargaste sigue guardado: después elegí tu ciudad y seguí.')
      setGuardando(false)
      setError(null)
      setPaso(0)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    // La base no guarda un mail de contacto sin confirmar (056): pasa si la
    // confirmación venció (24 horas) mientras se completaba el alta.
    if (errorInsert?.code === 'BS422') {
      setEmailConfirmado(null)
      setAvisoMail(true)
      setGuardando(false)
      setError(null)
      setPaso(1)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    // La base rechazó el link: otra tienda lo tomó entre el paso 1 y ahora (o
    // es reservado, o no cumple el formato). De vuelta al paso 1, con el aviso
    // en el campo del link; si está en uso, se piden las sugerencias sin
    // borrar el aviso. Lo cargado no se pierde.
    const problemaLink = problemaDelLinkEnLaBase(errorInsert)
    if (problemaLink) {
      mostrar({ estado: problemaLink, link: slug })
      if (problemaLink === 'en_uso') revisar(slug, { nombre: nombreNegocio, demora: 0, silencioso: true })
      setGuardando(false)
      setError(null)
      setPaso(1)
      setTimeout(() => campoLink.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
      return
    }

    if (errorInsert) {
      // El otro índice único de vendedores es usuario_id: una tienda por cuenta.
      if (errorInsert.code === '23505') setError('Ya tenés un emprendimiento creado con esta cuenta. Por ahora cada usuario puede tener uno solo.')
      else setError(errorInsert.message)
      setGuardando(false); return
    }

    // La tienda ya existe: lo guardado en el navegador ya no hace falta.
    borrarAltaGuardada()

    // La ubicación va aparte, por el servidor: la dirección y el punto exacto
    // se guardan privados (061), y a lo público solo va lo que se muestra. Si
    // falla, la tienda queda creada sin ubicación y el panel le pide completarla.
    const resultadoUbicacion = await guardarUbicacion(ubicacion)
    const falloUbicacion = resultadoUbicacion.ok ? null : resultadoUbicacion.error

    // El CUIT (y el DNI si faltaba), por el servidor (064). Ya se verificaron
    // al pasar del paso 1; si algo cambió en el medio, se avisa.
    let falloIdentidad = null
    try {
      const res = await fetch('/api/vendedor/identidad', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpoIdentidad()),
      })
      const datos = await res.json().catch(() => ({}))
      if (!res.ok) falloIdentidad = Object.values(datos.errores || {}).filter(Boolean).join(' ') || datos.error || 'error'
    } catch {
      falloIdentidad = 'no pudimos conectarnos'
    }

    // Las formas de entrega, también por el servidor y después de la
    // ubicación: el envío de la tienda necesita el barrio ya guardado. Si
    // falla, la tienda queda sin formas de entrega y el panel se lo pide.
    const resultadoEntrega = await guardarEntrega(entrega)
    const falloEntrega = resultadoEntrega.ok ? null : resultadoEntrega.error

    // Abrir la categoría si estaba cerrada. Va por el servidor: el navegador
    // no tiene permiso de escritura sobre 'categorias'.
    let falloCategoria = null
    if (vendedorNuevo && categoriaId) {
      const catElegida = categorias.find((c) => c.id === Number(categoriaId))
      if (catElegida && !catElegida.activa) {
        const resultado = await activarCategoria(categoriaId)
        if (!resultado.ok) falloCategoria = resultado.error
      }
    }

    // Guardar sellos seleccionados
    if (vendedorNuevo && sellosSeleccionados.length > 0) {
      const filasSellos = sellosSeleccionados.map((selloId) => ({
        vendedor_id: vendedorNuevo.id,
        sello_id: selloId,
      }))

      const { error: errorSellos } = await supabase
        .from('vendedor_sellos')
        .insert(filasSellos)

      if (errorSellos) {
        console.error('Error al guardar sellos:', errorSellos.message)
        // No bloqueamos el registro por esto — el vendedor ya se creó
      }
    }

    // Si la categoría no se pudo abrir o la ubicación no se pudo guardar, la
    // persona lo ve antes de irse. La tienda quedó creada igual, pero el
    // problema no se pierde en la consola.
    const avisos = []
    if (falloUbicacion) {
      avisos.push(`No pudimos guardar tu ubicación (${falloUbicacion}). Completala desde Mi negocio → Mi ubicación.`)
    }
    if (falloEntrega) {
      avisos.push(`No pudimos guardar cómo entregás (${falloEntrega}). Completalo desde Mi negocio → Cómo entregás.`)
    }
    if (falloIdentidad) {
      avisos.push(`No pudimos guardar tu CUIT (${falloIdentidad}). Escribinos a hola@bahiashops.com.ar y lo cargamos.`)
    }
    if (falloCategoria) avisos.push(AVISO_CATEGORIA)
    if (avisos.length > 0) {
      setAvisosAlta(avisos)
      setGuardando(false)
      return
    }

    // Al panel del vendedor: ahí está el cartel con el estado de la tienda.
    router.push(panel)
  }

  // Afuera del form de los pasos: tiene su propio formulario.
  if (paso === 0) {
    return (
      <PreguntaCiudad
        localidades={localidades}
        estado={estadoLocalidades}
        onElegir={elegirLocalidad}
        condiciones={{ falta: condiciones === 'falta', casilla, antesDeSeguir: aceptarSiFalta, error: errorCondiciones }}
      />
    )
  }

  return (
    <>
      <p style={{ ...fuenteAyuda, fontSize: '14px', color: 'rgba(10,10,10,0.45)', marginBottom: '32px' }}>
        Completá estos datos para crear tu tienda en Bahía Shops.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {/* Encabezado del paso */}
      <div className="mb-2">
        {/* Inter black, como los subtítulos de /vender (tituloInter). */}
        <h2 className="text-lg md:text-xl m-0" style={{ fontFamily: "'Inter', system-ui, sans-serif", fontWeight: 900, letterSpacing: '-0.025em', color: '#0a0a0a' }}>
          {TITULOS_PASOS[paso]}
        </h2>
        <span className="text-[11px] text-[#0a0a0a]/40" style={fuenteAyuda}>Paso {paso} de {ULTIMO_PASO}</span>
      </div>

      {/* ───── PASO 1 ───── */}
      {paso === 1 && (
        <>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">Nombre del emprendimiento *</span>
            <input type="text" required maxLength={80} value={nombreNegocio}
              onChange={(e) => {
                const nombre = e.target.value
                setNombreNegocio(nombre)
                // Mientras la persona no toque el link, sigue al nombre.
                if (!linkTocado) {
                  const nuevo = linkDesdeNombre(nombre)
                  setLink(nuevo)
                  revisar(nuevo, { nombre })
                }
              }}
              // Al salir del nombre o con Enter, el link se revisa enseguida,
              // sin esperar a «Siguiente».
              onBlur={() => revisar(limpiarFinal(link), { nombre: nombreNegocio, demora: 0, siCambio: true })}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                revisar(limpiarFinal(link), { nombre: nombreNegocio, demora: 0, siCambio: true })
              }}
              className={inputClasses} />
          </label>

          <CampoLink
            ref={campoLink}
            link={link}
            revision={revision}
            onEscribir={(valor) => {
              setLinkTocado(true)
              setLink(valor)
              revisar(limpiarFinal(valor), { nombre: nombreNegocio })
            }}
            onSalir={() => {
              const actual = limpiarFinal(link)
              if (actual !== link) setLink(actual)
              revisar(actual, { nombre: nombreNegocio, demora: 0, siCambio: true })
            }}
            onElegir={(sugerencia) => {
              setLinkTocado(true)
              setLink(sugerencia)
              revisar(sugerencia, { nombre: nombreNegocio, demora: 0 })
            }}
          />

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">Categoría / rubro *</span>
            <span className={ayudaClasses} style={fuenteAyuda}>El rubro principal de tu emprendimiento.</span>
            <select required value={categoriaId} onChange={(e) => { setCategoriaId(e.target.value); setAlimentosCamino(null); setLeadEnviado(false) }} className={selectClasses}>
              <option value="">Elegí tu rubro</option>
              {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>

          <button type="button" onClick={() => setModalCategoria(true)}
            className={`self-start -mt-2 ${btnAmarillo}`}>
            ¿No encontrás tu categoría?
          </button>

          {/* ── Flujo Alimentos y bebidas ── */}
          {esAlimentos && !alimentosCamino && !leadEnviado && (
            <div className="rounded-2xl border border-[#0a0a0a]/5 p-5 flex flex-col gap-3">
              <p className="text-sm text-[#0a0a0a]/60 font-light m-0">
                ¿Qué tipo de productos alimenticios vendés?
              </p>
              <button type="button" onClick={() => setAlimentosCamino('envasados')}
                className="w-full p-4 border border-[#0a0a0a]/10 rounded-xl text-left cursor-pointer bg-white hover:border-[#0a0a0a]/30 transition-all">
                <span className="block text-sm font-medium text-[#0a0a0a]">Productos envasados y no perecederos</span>
                <span className={`block mt-1 ${ayudaClasses}`} style={fuenteAyuda}>
                  Conservas, bebidas embotelladas, snacks, especias, yerba, café, chocolates...
                </span>
              </button>
              <button type="button" onClick={() => setAlimentosCamino('cocinero')}
                className="w-full p-4 border border-[#0a0a0a]/10 rounded-xl text-left cursor-pointer bg-white hover:border-[#0a0a0a]/30 transition-all">
                <span className="block text-sm font-medium text-[#0a0a0a]">Soy cocinero/a, pastelero/a o gastronómico/a</span>
                <span className={`block mt-1 ${ayudaClasses}`} style={fuenteAyuda}>
                  Comidas preparadas, repostería, catering, tortas, viandas...
                </span>
              </button>
            </div>
          )}

          {esAlimentos && alimentosCamino === 'envasados' && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800">
              ✓ Los productos envasados y no perecederos están habilitados para la venta en Bahía Shops. Continuá con el registro.
            </div>
          )}

          {esAlimentos && alimentosCamino === 'cocinero' && !leadEnviado && (
            <div className="rounded-2xl border border-[#0a0a0a]/5 p-5 flex flex-col gap-6">
              <div>
                <p className="text-sm font-medium text-[#0a0a0a] m-0">¡Nos encanta que quieras sumarte!</p>
                <p className={`mt-1 mb-0 ${ayudaClasses}`} style={fuenteAyuda}>
                  Por ahora, en gastronomía solo se pueden vender productos envasados y no perecederos. Si hacés comida para el día, dejanos tus datos y te avisamos si eso cambia.
                </p>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-[#0a0a0a]/60 font-light">Tu nombre *</span>
                <input type="text" required value={leadNombre}
                  onChange={(e) => setLeadNombre(e.target.value)}
                  placeholder="Nombre y apellido" className={inputClasses} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-[#0a0a0a]/60 font-light">¿Qué hacés? *</span>
                <input type="text" required value={leadQueHace}
                  onChange={(e) => setLeadQueHace(e.target.value)}
                  placeholder="Ej: Pastelería artesanal, viandas saludables..." className={inputClasses} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-[#0a0a0a]/60 font-light">WhatsApp</span>
                <div className="flex gap-2 items-stretch">
                  <span className="px-3 py-2.5 border border-gray-300 rounded-lg bg-[#F5F2EC] text-[#0a0a0a]/40 flex items-center text-sm font-light">
                    +54 9
                  </span>
                  <input type="tel" value={leadWhatsapp}
                    onChange={(e) => setLeadWhatsapp(e.target.value.replace(/\D/g, ''))}
                    placeholder="291 555 1234" className={`${inputClasses} flex-1`} />
                </div>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-[#0a0a0a]/60 font-light">Email</span>
                <input type="email" value={leadEmail}
                  onChange={(e) => setLeadEmail(e.target.value)}
                  placeholder="tucorreo@ejemplo.com" className={inputClasses} />
              </label>
              <button type="button" onClick={enviarLeadGastronomia} disabled={enviandoLead}
                className={`w-full px-6 py-2.5 ${enviandoLead ? btnNegroInactivo : btnNegro}`}>
                {enviandoLead ? 'Enviando...' : 'Enviar mis datos'}
              </button>
            </div>
          )}

          {esAlimentos && leadEnviado && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
              <p className="text-lg m-0" style={{ ...fuenteTitulo, color: '#065f46' }}>¡Gracias!</p>
              <p className="text-sm text-emerald-700 mt-2 mb-0">
                Recibimos tus datos. Te avisamos si eso cambia.
              </p>
            </div>
          )}

          {/* ── Resto del formulario (oculto si eligió Camino B) ── */}
          {(!esAlimentos || alimentosCamino === 'envasados') && (
          <>

          <Separador />

          {/* ── Sellos ── */}
          <div className="flex flex-col gap-1.5 py-3">
            <span className="text-sm text-[#0a0a0a]/60 font-light">
              Sellos <span className={ayudaClasses} style={fuenteAyuda}>(opcional)</span>
            </span>
            <span className={ayudaClasses} style={fuenteAyuda}>
              ¿Tu emprendimiento tiene alguno de estos sellos? Elegí los que apliquen.
            </span>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {sellos.map((s) => {
                const activo = sellosSeleccionados.includes(s.id)
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleSello(s.id)}
                    className={activo ? pillActiva : pillInactiva}
                    style={fuentePill}
                  >
                    {s.nombre}
                  </button>
                )
              })}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">
              Descripción corta * <span className={ayudaClasses} style={fuenteAyuda}>(una línea, es lo primero que van a leer los compradores sobre tu emprendimiento)</span>
            </span>
            <input type="text" required maxLength={140} value={descripcionCorta}
              onChange={(e) => setDescripcionCorta(e.target.value)} className={inputClasses} />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">
              Descripción larga <span className={ayudaClasses} style={fuenteAyuda}>(opcional)</span>
            </span>
            <textarea rows={5} maxLength={1000} value={descripcionLarga}
              onChange={(e) => setDescripcionLarga(e.target.value)}
              className={`${inputClasses} font-[inherit]`} />
          </label>

          <Separador />

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">Instagram *</span>
            <input type="text" required placeholder="bahiashops (sin @)" value={instagram}
              onChange={(e) => setInstagram(e.target.value.replace('@', ''))} className={inputClasses} />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">Sitio web propio</span>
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
              <span className="text-sm text-[#0a0a0a]/60 font-light">URL del sitio *</span>
              <input type="url" required placeholder="https://bahiashops.com.ar" value={sitioWeb}
                onChange={(e) => setSitioWeb(e.target.value)} className={inputClasses} />
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">Otra red social</span>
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
              <span className="text-sm text-[#0a0a0a]/60 font-light">URL o usuario *</span>
              <input type="text" required placeholder={placeholderRed} value={redSecundariaUrl}
                onChange={(e) => setRedSecundariaUrl(e.target.value)} className={inputClasses} />
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">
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

          <div ref={bloqueMail}>
            <BloqueEmailContacto
              usar={usarOtroEmail}
              onUsar={(v) => { setUsarOtroEmail(v); if (!v) setAvisoMail(false) }}
              email={emailContacto}
              onEmail={setEmailContacto}
              confirmado={emailConfirmado}
              onConfirmado={(e) => { setEmailConfirmado(e); setAvisoMail(false) }}
              clave={CLAVE_CODIGO_EMAIL}
              clases={{ input: inputClasses, label: 'text-sm text-[#0a0a0a]/60 font-light' }}
            />
          </div>

          {/* CUIT de la tienda y, si la cuenta no lo tiene, DNI (064) */}
          <div ref={bloqueIdentidad} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-[#0a0a0a]/60 font-light">CUIT o CUIL *</span>
              <input type="text" inputMode="numeric" placeholder="11 números, sin guiones" value={cuit} maxLength={13}
                onChange={(e) => { setCuit(soloNumeros(e.target.value)); setErroresIdentidad((x) => ({ ...x, cuit: undefined })) }}
                className={`${inputClasses} ${erroresIdentidad.cuit ? '!border-red-400' : ''}`} />
              {erroresIdentidad.cuit && <span className="text-xs text-red-700">{erroresIdentidad.cuit}</span>}
            </label>

            {tieneDniCuenta === false && (
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-[#0a0a0a]/60 font-light">Tu DNI *</span>
                <input type="text" inputMode="numeric" placeholder="Sin puntos" value={dni} maxLength={10} autoComplete="off"
                  onChange={(e) => { setDni(soloNumeros(e.target.value)); setErroresIdentidad((x) => ({ ...x, dni: undefined })) }}
                  className={`${inputClasses} ${erroresIdentidad.dni ? '!border-red-400' : ''}`} />
                {erroresIdentidad.dni && <span className="text-xs text-red-700">{erroresIdentidad.dni}</span>}
              </label>
            )}

            {/* A nombre de quién está el CUIT (067) */}
            <div role="radiogroup" aria-labelledby="titular-cuit" className="flex flex-col gap-2">
              <span id="titular-cuit" className="text-sm text-[#0a0a0a]/60 font-light">¿A nombre de quién está el CUIT? *</span>
              {[
                { valor: 'propio', texto: 'A mi nombre' },
                { valor: 'tercero', texto: 'De una empresa o de otra persona' },
              ].map((opcion) => (
                <label key={opcion.valor} className="flex items-center gap-2 text-sm text-[#0a0a0a] font-light cursor-pointer">
                  <input type="radio" name="titular_cuit" checked={titularCuit === opcion.valor}
                    onChange={() => { setTitularCuit(opcion.valor); setErroresIdentidad((x) => ({ ...x, titular: undefined, cuit: undefined })) }} />
                  {opcion.texto}
                </label>
              ))}
              {titularCuit === 'tercero' && (
                <label className="flex flex-col gap-1.5 mt-1">
                  <span className="text-sm text-[#0a0a0a]/60 font-light">Razón social o nombre del titular *</span>
                  <input type="text" value={titularNombre} maxLength={120}
                    onChange={(e) => { setTitularNombre(e.target.value); setErroresIdentidad((x) => ({ ...x, titular: undefined })) }}
                    className={`${inputClasses} ${erroresIdentidad.titular ? '!border-red-400' : ''}`} />
                </label>
              )}
              {erroresIdentidad.titular && <span className="text-xs text-red-700">{erroresIdentidad.titular}</span>}
            </div>

            <span className={ayudaClasses} style={fuenteAyuda}>
              {tieneDniCuenta === false ? 'No se muestran en la tienda ni los ve quien compra' : 'No se muestra en la tienda ni lo ve quien compra'}: se guarda{tieneDniCuenta === false ? 'n' : ''} en privado solo como respaldo ante un reclamo o un problema.
            </span>
          </div>

          </>
          )}
        </>
      )}

      {/* ───── PASO 2 ───── */}
      {/* Al volver desde un paso posterior, el bloque arranca con lo que ya se había
          cargado (inicial). Ese punto no está guardado: el servidor lo toma
          como nuevo y detecta el barrio con él. */}
      {paso === 2 && (
        <div className="rounded-2xl border border-[#0a0a0a]/5 p-5">
          <BloqueUbicacion
            localidades={localidades}
            barrios={barrios}
            inicial={ubicacion ? {
              localidad_id: ubicacion.localidadId, direccion_visible: ubicacion.direccionVisible,
              direccion: ubicacion.direccion, latitud: ubicacion.lat, longitud: ubicacion.lng, barrio_id: ubicacion.barrioId,
              // El punto exacto que ya había encontrado la búsqueda (061).
              latitud_privada: ubicacion.latExacta, longitud_privada: ubicacion.lngExacta,
            } : { localidad_id: localidadElegida }}
            onChange={setUbicacion}
          />
        </div>
      )}

      {/* ───── PASO 3 ───── */}
      {paso === 3 && (
        <BloqueEntrega
          valor={entrega}
          onChange={(valor) => { setError(null); setEntrega(valor) }}
          tienda={{
            direccionVisible: ubicacion?.direccionVisible,
            direccion: ubicacion?.direccion,
            tienePunto: tienePuntoAlta,
          }}
        />
      )}

      {/* ───── PASO 4 ───── */}
      {paso === 4 && (
        <div className="rounded-2xl border border-[#0a0a0a]/5 p-5 flex flex-col gap-6">
          <div>
            <span className="block mb-2 text-sm text-[#0a0a0a]/60 font-light">Horarios de atención</span>
            <BloqueHorarios valor={horarios} onChange={setHorarios} notas={notasHorarios} onNotasChange={setNotasHorarios} />
          </div>

          <div className="flex flex-col gap-2.5">
            <span className="text-sm text-[#0a0a0a]/60 font-light">Tiempo de despacho *</span>
            <span className={`${ayudaClasses} mb-1`} style={fuenteAyuda}>Cuánto te lleva en general despachar un pedido.</span>
            {[
              { valor: 'mismo_dia',  label: 'Mismo día (si se compra dentro del horario)' },
              { valor: '24_48hs',    label: '24 a 48 horas hábiles' },
              { valor: '2_5_dias',   label: '2 a 5 días hábiles' },
              { valor: 'mas_5_dias', label: 'Más de 5 días / a coordinar' },
            ].map((opcion) => (
              <label key={opcion.valor} className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="tiempo_despacho" value={opcion.valor}
                  checked={tiempoDespacho === opcion.valor}
                  onChange={(e) => setTiempoDespacho(e.target.value)} required className="accent-[#0a0a0a]" />
                <span className="text-sm">{opcion.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Error */}
      {avisosAlta.length > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-sm">
          <p className="m-0">Tu tienda quedó creada.</p>
          {avisosAlta.map((aviso) => <p key={aviso} className="mt-2 mb-0">{aviso}</p>)}
          <button
            type="button"
            onClick={() => router.push(panel)}
            className="mt-3 underline cursor-pointer"
          >
            Continuar a mi panel
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-800 text-sm">
          {error}
        </div>
      )}

      {/* Navegación */}
      <div className="flex gap-3 justify-between mt-2">
        <button type="button" onClick={irAlAnterior} className={`px-5 py-2.5 ${btnLinea}`}>
          ← Anterior
        </button>

        {/* En el paso 1, apagado (pero tocable) mientras falte confirmar el
            mail o el link no esté disponible: al tocarlo, lleva a lo que falta. */}
        <button type="submit" disabled={guardando || verificandoIdentidad}
          aria-disabled={(paso === 1 && (faltaConfirmarMail || !linkListo)) || undefined}
          className={`px-6 py-2.5 ${guardando || (paso === 1 && (faltaConfirmarMail || !linkListo)) ? `${btnNegroInactivo} !cursor-pointer` : btnNegro}`}>
          {paso < ULTIMO_PASO ? 'Siguiente →' : (guardando ? 'Guardando...' : 'Sumar mi emprendimiento')}
        </button>
      </div>
      {paso === 1 && faltaConfirmarMail && avisoMail && (
        <p role="alert" className="m-0 -mt-3 text-right text-[13px]" style={{ color: '#c2361f' }}>
          Para seguir, confirmá el mail con el código.
        </p>
      )}
      </form>

      <ModalContacto
        abierto={modalCategoria}
        onClose={() => setModalCategoria(false)}
        titulo="¿No encontrás tu categoría?"
        subtitulo="Contanos cuál te falta y la evaluamos."
        contexto="Categoría faltante — alta de vendedor"
      />
    </>
  )
}