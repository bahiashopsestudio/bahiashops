// /terminos/<fecha>: los Términos tal como estaban en esa versión. Sirve para
// saber qué aceptó cada persona (aceptaciones_condiciones.version).

import { notFound } from 'next/navigation'
import PaginaLegal from '@/components/PaginaLegal'
import { VERSIONES, VERSION_VIGENTE, fechaDeVersion, esVersionConocida } from '@/legal/versiones'
import { textosDe } from '@/legal/textos'

export const dynamicParams = false

export function generateStaticParams() {
  return VERSIONES.map((version) => ({ version }))
}

export const metadata = {
  robots: { index: false, follow: true },
}

export default async function TerminosVersionPage({ params }) {
  const { version } = await params
  if (!esVersionConocida(version)) notFound()
  const { Terminos } = textosDe(version)
  return (
    <PaginaLegal
      titulo="Términos y Condiciones de Uso"
      actualizacion={fechaDeVersion(version)}
      anterior={version === VERSION_VIGENTE ? null : { vigente: '/terminos' }}
    >
      <Terminos />
    </PaginaLegal>
  )
}
