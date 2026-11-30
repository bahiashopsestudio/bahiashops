-- ============================================================================
-- Bahía Shops · 065 · Se borra la columna vieja vendedores.cuit
-- (tanda 4 del relevamiento «conservar datos», segunda parte)
--
-- Correr DESPUÉS de publicar el código de la tanda 4: hasta entonces el admin
-- de tiendas publicado la lee (vendedor.cuit). El código nuevo lee el CUIT de
-- vendedores_privado (064).
--
-- La columna estaba vacía en todas las tiendas. Si tuviera algo, la migración
-- frena y no borra nada.
-- ============================================================================
begin;

do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'vendedores' and column_name = 'cuit') then
    if exists (select 1 from public.vendedores where nullif(btrim(cuit), '') is not null) then
      raise exception 'vendedores.cuit tiene datos: no se borra. Revisar antes de seguir.';
    end if;
    alter table public.vendedores drop column cuit;
  end if;
end;
$$;

commit;

-- ============================================================================
-- Verificación. Tiene que dar false.
-- ============================================================================
-- select exists (select 1 from information_schema.columns
--                 where table_schema = 'public' and table_name = 'vendedores' and column_name = 'cuit') as cuit_viejo;

-- ============================================================================
-- Deshacer: alter table public.vendedores add column cuit text; (vacía, como
-- estaba).
-- ============================================================================
