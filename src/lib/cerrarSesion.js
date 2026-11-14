// Cerrar la sesión de una cuenta recién eliminada, sin poder trabar la
// respuesta. La usan /api/cuenta/cerrar (eliminar mi cuenta) y
// /api/cuenta/rechazar-condiciones (no quiero aceptar los términos).

import { cookies } from 'next/headers';

// Cuánto se le espera a Supabase para cerrar la sesión. Es solo limpieza: la
// cuenta ya está eliminada, así que no puede frenar nada.
const TIEMPO_MAXIMO_SIGNOUT_MS = 3000;

// signOut es una llamada de red (POST /logout), y con la cuenta recién
// eliminada o bloqueada puede tardar o fallar: se le da un tiempo máximo
// corto, los errores se capturan y, pase lo que pase, las cookies de sesión se
// borran igual.
export async function cerrarSesionSinTrabar(supabase, usuarioId) {
  let reloj;
  try {
    await Promise.race([
      supabase.auth.signOut({ scope: 'local' }),
      new Promise((resolve) => {
        reloj = setTimeout(() => {
          console.warn(`Eliminar cuenta ${usuarioId}: signOut tardó más de ${TIEMPO_MAXIMO_SIGNOUT_MS} ms; se sigue sin esperarlo.`);
          resolve();
        }, TIEMPO_MAXIMO_SIGNOUT_MS);
      }),
    ]);
  } catch (err) {
    console.warn(`Eliminar cuenta ${usuarioId}: signOut falló —`, err?.message || err);
  } finally {
    clearTimeout(reloj);
  }

  // Las cookies de sesión de Supabase (y sus fragmentos), siempre.
  try {
    const almacen = await cookies();
    for (const c of almacen.getAll()) {
      if (/^sb-.+-(auth-token|code-verifier)/.test(c.name)) almacen.delete(c.name);
    }
  } catch (err) {
    console.warn(`Eliminar cuenta ${usuarioId}: no se pudieron borrar las cookies —`, err?.message || err);
  }
}
