// Un título numerado con su texto, en las páginas legales. Es el mismo bloque
// que tenían /terminos y /privacidad dentro de cada página.

export default function Seccion({ titulo, children }) {
  return (
    <section className="mb-10">
      <h2 className="text-lg font-bold tracking-tight text-[#0a0a0a] mb-3">
        {titulo}
      </h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-[#0a0a0a]/80">
        {children}
      </div>
    </section>
  )
}
