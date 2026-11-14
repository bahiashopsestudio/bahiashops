// La canónica de esta ruta vive acá (también la heredan las versiones
// anteriores, /terminos/<fecha>): el path es relativo al metadataBase del
// layout raíz, así que se sirve como https://bahiashops.com.ar/terminos

export const metadata = {
  alternates: { canonical: '/terminos' },
}

export default function TerminosLayout({ children }) {
  return children
}
