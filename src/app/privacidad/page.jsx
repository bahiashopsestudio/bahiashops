// src/app/privacidad/page.jsx
// La versión vigente de la Política de Privacidad. El texto vive en src/legal/
// (una carpeta por versión); la vigente y su fecha salen de
// src/legal/versiones.js.

import PaginaLegal from '@/components/PaginaLegal'
import { VERSION_VIGENTE, fechaDeVersion } from '@/legal/versiones'
import { textosDe } from '@/legal/textos'

export default function PrivacidadPage() {
  const { Privacidad } = textosDe(VERSION_VIGENTE)
  return (
    <PaginaLegal titulo="Política de Privacidad" actualizacion={fechaDeVersion(VERSION_VIGENTE)}>
      <Privacidad />
    </PaginaLegal>
  )
}
