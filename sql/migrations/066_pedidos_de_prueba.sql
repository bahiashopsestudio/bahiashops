-- ============================================================================
-- Bahía Shops · 066 · Cancelar pedidos de prueba con su motivo real
--
-- Correr entero. Va en transacción. Se puede correr dos veces.
--
-- Los pedidos 80 y 81 son pruebas del checkout (tandas 2 a 4), hechas con una
-- cuenta de prueba en Ludoméstica, que es una tienda real, sin pagar. Quedaron
-- pendientes: al vencer el link pasarían a «carritos abandonados» en el panel
-- de la tienda, con el botón «Recordarle».
--
--   1. Suma 'prueba' a los motivos de cancelación permitidos.
--   2. Cancela los pedidos 80 y 81 con ese motivo, solo si siguen sin pago.
--      Un cancelado que no es por 'pago_vencido' ni 'cuenta_mp_cambiada' no
--      aparece en ninguna pestaña del panel de la tienda ni cuenta para nada.
--      No se borra nada: quedan registrados, con su historia (pedido_eventos).
-- ============================================================================
begin;

alter table public.pedidos drop constraint if exists pedidos_cancelado_motivo_valido;
alter table public.pedidos add constraint pedidos_cancelado_motivo_valido
  check (cancelado_motivo is null
         or cancelado_motivo in ('pago_vencido', 'cuenta_eliminada', 'tienda_cerrada', 'cuenta_mp_cambiada', 'prueba'));

update public.pedidos
   set estado = 'cancelado', cancelado_motivo = 'prueba', actualizado_en = now()
 where id in (80, 81)
   and estado in ('pendiente', 'cancelado')
   and coalesce(nullif(btrim(mp_payment_id), ''), '') = '';

commit;

-- ============================================================================
-- Verificación. Tiene que dar 2 filas: cancelado / prueba, sin pago.
-- ============================================================================
-- select id, estado, cancelado_motivo, mp_payment_id from public.pedidos where id in (80, 81);

-- ============================================================================
-- Deshacer: update public.pedidos set estado = 'pendiente', cancelado_motivo =
-- null where id in (80, 81); y volver a crear el check sin 'prueba'.
-- ============================================================================
