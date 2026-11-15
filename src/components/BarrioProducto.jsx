// El barrio de la tienda debajo del nombre de un producto, con el ícono de
// ubicación (el mismo de /tesoros). Lo usan las tarjetas de producto del
// inicio, /valor, /categoria, /coleccion, /favoritos y /buscar. Sin barrio, deja
// el renglón vacío para que las tarjetas no cambien de alto.

function IconoUbicacion() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ flexShrink: 0 }} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z" />
    </svg>
  )
}

export default function BarrioProducto({ barrio }) {
  return (
    <p
      className="flex items-center whitespace-nowrap overflow-hidden"
      style={{ fontFamily: "'Inter', sans-serif", fontWeight: 300, fontSize: '12px', color: '#aaa', marginTop: '2px', gap: '4px', minHeight: '18px' }}
    >
      {barrio && (
        <>
          <IconoUbicacion />
          <span className="overflow-hidden text-ellipsis">{barrio}</span>
        </>
      )}
    </p>
  )
}
