// src/app/terminos/page.jsx
// La versión vigente de los Términos. El texto vive en src/legal/ (una carpeta
// por versión); la vigente y su fecha salen de src/legal/versiones.js.

import PaginaLegal from '@/components/PaginaLegal'
import { VERSION_VIGENTE, fechaDeVersion } from '@/legal/versiones'
import { textosDe } from '@/legal/textos'

export default function TerminosPage() {
  const { Terminos } = textosDe(VERSION_VIGENTE)
  return (
    <PaginaLegal titulo="Términos y Condiciones de Uso" actualizacion={fechaDeVersion(VERSION_VIGENTE)}>
      <Terminos />
    </PaginaLegal>
  )
}
