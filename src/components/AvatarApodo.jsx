// Avatar de una persona a partir de su apodo: un círculo azul con las
// iniciales en celeste (la primera letra de las dos primeras palabras). Es un
// marcador de lugar hasta que haya ilustraciones. Los colores son los mismos
// para todos (FONDO_AVATAR y LETRAS_AVATAR, en lib/apodos.js).

import { inicialesDeApodo, FONDO_AVATAR, LETRAS_AVATAR } from '@/lib/apodos'

// `bloque`: se dibuja como bloque en vez de en línea. Hace falta cuando
// reemplaza a un ícono SVG (que es un bloque): en línea, el renglón de texto
// le agrega alto y lo corre unos píxeles.
export default function AvatarApodo({ apodo, tamano = 40, className = '', bloque = false }) {
  const iniciales = inicialesDeApodo(apodo)
  return (
    <span
      aria-hidden="true"
      className={`${bloque ? 'flex' : 'inline-flex'} items-center justify-center rounded-full shrink-0 select-none ${className}`}
      style={{
        width: `${tamano}px`,
        height: `${tamano}px`,
        backgroundColor: FONDO_AVATAR,
        color: LETRAS_AVATAR,
        fontFamily: 'Fraunces, serif',
        fontWeight: 500,
        // Dos letras entran en el círculo con una letra más chica que una sola.
        fontSize: `${Math.round(tamano * (iniciales.length > 1 ? 0.38 : 0.46))}px`,
        letterSpacing: iniciales.length > 1 ? '-0.02em' : undefined,
        lineHeight: 1,
      }}
    >
      {iniciales}
    </span>
  )
}
