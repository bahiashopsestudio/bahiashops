// Una etiqueta de sección escrita sobre media curva: la letra de las
// etiquetas (Inter 600, 11 px, mayúsculas, 0.12em) sobre un arco, centrada.
// La usan «Cuánto cuesta» en /vender y «Bahía Shops» en /sobre-nosotros.
//
// El arco es un círculo de radio 100 con el centro abajo; el texto usa solo
// su parte de arriba, así que la caja recorta lo que no se ve. Cada arco
// tiene su propio id, por si hay más de uno en la misma página.

import { useId } from 'react'

export default function EtiquetaEnArco({ color = '#0a0a0a', children }) {
  const id = `arco-${useId().replace(/:/g, '')}`
  return (
    <svg width="200" height="32" viewBox="0 0 200 32" role="img" aria-label={children} style={{ overflow: 'visible' }}>
      <path id={id} d="M 0 110 A 100 100 0 0 1 200 110" fill="none" />
      <text
        aria-hidden="true"
        style={{ fontFamily: "'Inter', system-ui, sans-serif", fontSize: '11px', fontWeight: 600, letterSpacing: '.12em', textTransform: 'uppercase' }}
        fill={color}
      >
        <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">{children}</textPath>
      </text>
    </svg>
  )
}
