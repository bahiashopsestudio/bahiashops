// Las versiones de los Términos y Condiciones y la Política de Privacidad.
//
// Una versión cubre los dos documentos juntos: es lo que la persona acepta
// con la casilla. Se nombra con la fecha en que se publicó (año-mes-día).
//
// De acá sale todo:
//   · lo que muestran /terminos y /privacidad (la vigente, la última);
//   · su «Última actualización»;
//   · la versión que se guarda al aceptar (aceptaciones_condiciones);
//   · las páginas de cada versión: /terminos/<fecha> y /privacidad/<fecha>.
//
// Este archivo no importa los textos, así que lo pueden usar las pantallas
// del navegador (la casilla) sin cargarlos. Los textos de cada versión están
// en src/legal/textos.js.
//
// Para publicar una versión nueva: copiá la carpeta (v1 → v2), cambiá el
// texto, sumá la fecha al final de VERSIONES y su entrada en textos.js. Las
// versiones viejas no se tocan.

// La fecha de la primera versión. Cambiala acá cuando corrijas el texto
// antes del lanzamiento: es el único lugar.
export const PRIMERA_VERSION = '2026-11-14'

// De la más vieja a la más nueva. La última es la vigente.
export const VERSIONES = [PRIMERA_VERSION]

export const VERSION_VIGENTE = VERSIONES[VERSIONES.length - 1]

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

// '2026-11-14' → '14 de noviembre de 2026'. Se arma con el texto, sin Date:
// así no se corre un día por la zona horaria.
export function fechaDeVersion(version) {
  const [anio, mes, dia] = String(version).split('-').map(Number)
  if (!anio || !mes || !dia || mes > 12) return String(version)
  return `${dia} de ${MESES[mes - 1]} de ${anio}`
}

export function esVersionConocida(version) {
  return VERSIONES.includes(version)
}
