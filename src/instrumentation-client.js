// Next corre este archivo en el navegador antes de que arranque la página.
// Tiene que quedar mínimo: todo lo que se agregue acá pesa en la primera carga.
//
// Lo único que hace: avisar que empezó una navegación de Next (un <Link>, un
// router.push o router.replace, o Atrás/Adelante) con un evento del navegador.
// Lo escucha la barra de carga (src/components/BarraDeCarga.jsx), que decide
// si se muestra. Las recargas completas (window.location.href, <a> sueltos) no
// pasan por acá: ahí el navegador muestra su propio indicador.
export function onRouterTransitionStart(url, navigationType) {
  window.dispatchEvent(new CustomEvent('bahia:navega', { detail: { url, tipo: navigationType } }))
}
