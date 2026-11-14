// La canónica de esta ruta vive acá (también la heredan las versiones
// anteriores, /privacidad/<fecha>): el path es relativo al metadataBase del
// layout raíz, así que se sirve como https://bahiashops.com.ar/privacidad

export const metadata = {
  alternates: { canonical: '/privacidad' },
}

export default function PrivacidadLayout({ children }) {
  return children
}
