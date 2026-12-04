'use client'

import { useEffect, useRef } from 'react'

// Barra fina arriba de todo mientras se navega entre páginas del sitio.
//
// Arranca con el aviso de src/instrumentation-client.js (evento 'bahia:navega').
// Termina cuando la dirección del navegador deja de ser la que había al
// arrancar: Next la cambia recién cuando ya puso la página nueva. Se compara
// contra la de partida y no contra el destino a propósito: así terminan
// también las redirecciones (/perfil sin sesión → /entrar, /tienda/x → /x,
// mayúsculas o acentos en el slug) y cualquier diferencia de formato.
//
// No usa loading.jsx ni Suspense: no toca los 404 de verdad. No escucha
// useSearchParams (en el layout raíz obligaría a un Suspense); mira la
// dirección en cada cuadro solo mientras hay una navegación en curso.
//
// · Aparece solo si la navegación tarda más de 150 ms.
// · Avanza rápido y se va frenando cerca del 85 %; al llegar la página va al
//   100 % y se desvanece.
// · Con "reducir movimiento" es una línea fija, sin animación.
// · No se muestra en Atrás/Adelante, en links con # a la misma página ni en
//   links a la página en la que ya se está.
// · Si algo no termina nunca, a los 10 s se completa y se va sola.
// · No se puede tocar ni enfocar (pointer-events: none, aria-hidden).

const ESPERA_MS = 150
const TOPE_MS = 10000
const FINAL_MS = 200
const LIMITE = 0.85
const COLOR = '#4164fe'

function sinAncla(href) {
  const i = href.indexOf('#')
  return i === -1 ? href : href.slice(0, i)
}

export default function BarraDeCarga() {
  const barra = useRef(null)

  useEffect(() => {
    const el = barra.current
    if (!el) return

    const movimientoReducido = window.matchMedia('(prefers-reduced-motion: reduce)')

    // Estado de la navegación en curso (fuera de React: cambia en cada cuadro).
    let inicio = null      // location.href al arrancar; null = no hay navegación
    let visible = false
    let avance = 0
    let ultimoCuadro = 0
    let cuadro = 0
    let timerEspera = 0
    let timerTope = 0
    let timerFinal = 0

    function pintar(escala, opacidad, transicion) {
      el.style.transition = transicion
      el.style.transform = `scaleX(${escala})`
      el.style.opacity = String(opacidad)
    }

    function ocultar() {
      pintar(0, 0, 'none')
      visible = false
    }

    function limpiarTimers() {
      cancelAnimationFrame(cuadro)
      clearTimeout(timerEspera)
      clearTimeout(timerTope)
      clearTimeout(timerFinal)
    }

    function terminar() {
      limpiarTimers()
      inicio = null
      if (!visible) {
        ocultar()
        return
      }
      if (movimientoReducido.matches) {
        ocultar()
        return
      }
      pintar(1, 0, `transform ${FINAL_MS}ms ease-out, opacity ${FINAL_MS}ms ease ${FINAL_MS}ms`)
      timerFinal = setTimeout(ocultar, FINAL_MS * 2)
    }

    function mostrar() {
      visible = true
      if (movimientoReducido.matches) {
        pintar(1, 0.6, 'none')
        return
      }
      avance = 0.08
      pintar(avance, 1, 'opacity 150ms ease')
    }

    // En cada cuadro: ¿ya cambió la dirección? Si no, la barra avanza.
    function seguir(ahora) {
      if (inicio === null) return
      if (window.location.href !== inicio) {
        terminar()
        return
      }
      if (visible && !movimientoReducido.matches) {
        const dt = ultimoCuadro ? ahora - ultimoCuadro : 16
        // Se acerca al 85 % cada vez más despacio, sin llegar nunca.
        avance += (LIMITE - avance) * (1 - Math.exp(-dt / 900))
        el.style.transition = 'opacity 150ms ease'
        el.style.transform = `scaleX(${avance})`
      }
      ultimoCuadro = ahora
      cuadro = requestAnimationFrame(seguir)
    }

    function alNavegar(e) {
      const { url, tipo } = e.detail || {}
      // Atrás/Adelante: la dirección cambia al instante y la página casi
      // siempre sale de lo que Next ya tiene guardado.
      if (tipo === 'traverse') return

      let destino
      try {
        destino = new URL(url, window.location.href).href
      } catch {
        return
      }
      // A la misma página, o solo cambia el #: no hay nada que esperar.
      if (sinAncla(destino) === sinAncla(window.location.href)) return

      // Ya hay una en curso (mismo link dos veces, otro clic antes de que
      // llegue): sigue la misma barra; la de partida no cambia.
      if (inicio !== null) {
        clearTimeout(timerTope)
        timerTope = setTimeout(terminar, TOPE_MS)
        return
      }

      limpiarTimers()
      ocultar()
      inicio = window.location.href
      ultimoCuadro = 0
      timerEspera = setTimeout(mostrar, ESPERA_MS)
      timerTope = setTimeout(terminar, TOPE_MS)
      cuadro = requestAnimationFrame(seguir)
    }

    // Volver a la pestaña desde la caché del navegador: sin barra colgada.
    function alVolver() {
      limpiarTimers()
      inicio = null
      ocultar()
    }

    ocultar()
    window.addEventListener('bahia:navega', alNavegar)
    window.addEventListener('pageshow', alVolver)
    return () => {
      window.removeEventListener('bahia:navega', alNavegar)
      window.removeEventListener('pageshow', alVolver)
      limpiarTimers()
    }
  }, [])

  return (
    <div
      ref={barra}
      aria-hidden="true"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        height: '3px',
        zIndex: 10000,
        pointerEvents: 'none',
        background: COLOR,
        boxShadow: `0 0 8px ${COLOR}99, 0 0 2px ${COLOR}`,
        transformOrigin: 'left center',
        transform: 'scaleX(0)',
        opacity: 0,
        willChange: 'transform, opacity',
      }}
    />
  )
}
