// Los textos de cada versión (ver src/legal/versiones.js). Cada fecha del
// listado tiene que tener su entrada acá: si falta, /terminos y /privacidad
// fallan al armarse, así que el olvido no pasa desapercibido.

import { VERSIONES, PRIMERA_VERSION } from '@/legal/versiones'
import TerminosV1 from '@/legal/v1/Terminos'
import PrivacidadV1 from '@/legal/v1/Privacidad'

const TEXTOS = {
  [PRIMERA_VERSION]: { Terminos: TerminosV1, Privacidad: PrivacidadV1 },
}

for (const version of VERSIONES) {
  if (!TEXTOS[version]) throw new Error(`Falta el texto de la versión ${version} en src/legal/textos.js`)
}

// { Terminos, Privacidad } de esa versión, o null si no existe.
export function textosDe(version) {
  return TEXTOS[version] || null
}
