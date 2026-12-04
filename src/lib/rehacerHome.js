import { revalidatePath } from 'next/cache'

// La home ('/') queda guardada y se rehace sola cada 5 minutos
// (revalidate = 300 en src/app/(home)/page.js). Esta función tira la foto
// guardada para que la próxima visita ya vea la home nueva, sin esperar.
//
// Se llama después de que una escritura que cambia lo que muestra la home
// salió bien: productos (alta, edición, estado, borrado, moderación), tiendas
// (aprobar, bloquear, pausar, cerrar, borrar, ubicación), categorías, cápsulas
// y planes que pausan o reactivan productos.
//
// Nunca lanza: rehacer la home es una comodidad y no puede cortar la acción
// que ya se guardó. Fuera de Next (los scripts probar:*) revalidatePath falla;
// queda en el log y sigue.
//
// Solo Route Handlers y Server Functions: en el navegador no existe.
//
// Otras páginas guardadas, revisadas al armar esto (tanda 2 de velocidad):
//   · /vender (revalidate = 300) ya no muestra el mapa de tiendas desde
//     d30ecc1: lee solo los planes. No hace falta rehacerla acá.
//   · /sitemap.xml (revalidate = 3600) lista direcciones, no muestra datos.
//   · /mapa no se guarda: lee en cada visita.
export function rehacerHome(motivo) {
  try {
    revalidatePath('/')
  } catch (error) {
    console.warn(`[rehacer-home] no se pudo rehacer la home (${motivo}): ${error?.message}`)
  }
}

// Para lo que devuelve privado.ajustar_productos_al_plan (migración 050:
// { pausados, restaurados, caida }), directo o dentro de otra respuesta: la
// home se rehace solo si el plan pausó o devolvió algún producto. Se llama en
// cada carga del panel, así que sin cambios no se toca la home.
export function rehacerHomeSiCambioElPlan(ajuste, motivo) {
  if (Number(ajuste?.pausados) > 0 || Number(ajuste?.restaurados) > 0) rehacerHome(motivo)
}
