-- ============================================================================
-- Bahía Shops · 062 · El navegador ya no lee la dirección de las tiendas
-- (tanda 3 del relevamiento «conservar datos», segunda parte)
--
-- Correr DESPUÉS de publicar el código de la tanda 3: Mi ubicación y Envíos
-- ya piden la dirección al servidor (/api/vendedor/datos-privados). Si se
-- corre antes, esas dos páginas dejan de cargar.
--
-- vendedores.direccion es la copia pública (solo la tienen las que muestran
-- su dirección), pero ninguna página pública la lee desde el navegador: el
-- retiro y los mails la leen desde el servidor. latitud y longitud siguen
-- abiertas: el mapa las usa (en «solo zona» son el centro del casillero).
-- ============================================================================
begin;

revoke select (direccion) on public.vendedores from anon, authenticated;

commit;

-- ============================================================================
-- Verificación. Tiene que dar: anon false, authenticated false, latitud true.
-- ============================================================================
-- select has_column_privilege('anon', 'public.vendedores', 'direccion', 'select') as anon,
--        has_column_privilege('authenticated', 'public.vendedores', 'direccion', 'select') as authenticated,
--        has_column_privilege('anon', 'public.vendedores', 'latitud', 'select') as latitud;

-- ============================================================================
-- Deshacer: grant select (direccion) on public.vendedores to anon, authenticated;
-- ============================================================================
