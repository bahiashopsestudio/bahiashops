-- ============================================================================
-- Bahía Shops · 055 · Crear una tienda exige haber aceptado los términos
-- (14/11/2026)
-- Correr entero en el SQL Editor de Supabase. Va en transacción: si algo
-- falla, no cambia nada. Se puede correr dos veces sin romper nada.
--
-- CORRERLA DESPUÉS de la 054 y de publicar el código de la aceptación, y
-- después de probar en producción que la casilla del alta registra la
-- aceptación (consulta de abajo). Antes de eso, el alta de quien no aceptó
-- quedaría trabada sin una casilla que la destrabe.
--
-- Qué cambia: privado.vendedores_exigir_condiciones (054) deja de avisar y
-- rechaza el alta con el código BS412 ('condiciones_sin_aceptar'). El
-- formulario del alta lo reconoce y vuelve al primer paso con la casilla.
-- El resto de la 054 no cambia. Igual que en la 054, solo mira las
-- escrituras con la sesión de una persona: el servidor, el SQL Editor y los
-- scripts de prueba pasan siempre.
--
-- Antes de correrla (no cambia nada), que tu aceptación esté registrada:
--   select version, origen, aceptado_en from public.aceptaciones_condiciones
--    order by aceptado_en desc limit 5;
-- ============================================================================
begin;

create or replace function privado.vendedores_exigir_condiciones()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Solo el navegador: una escritura con la sesión de una persona.
  if auth.uid() is null then
    return new;
  end if;

  if not privado.acepto_condiciones_vigentes(new.usuario_id) then
    raise exception 'condiciones_sin_aceptar'
      using errcode = 'BS412',
            detail = 'La cuenta no aceptó la versión vigente de los Términos y la Política de Privacidad.';
  end if;

  return new;
end;
$$;

revoke all on function privado.vendedores_exigir_condiciones() from public, anon, authenticated;

commit;

-- ============================================================================
-- Verificación (una sola fila). Tiene que dar: modo 'obligatorio' y el
-- disparador en true.
-- ============================================================================
select jsonb_pretty(jsonb_build_object(
  'modo', case when position('BS412' in pg_get_functiondef('privado.vendedores_exigir_condiciones()'::regprocedure)) > 0
               then 'obligatorio' else 'tolerante' end,
  'disparador_vendedores', exists (select 1 from pg_trigger where tgrelid = 'public.vendedores'::regclass and tgname = 'vendedores_exigir_condiciones')
));

-- ============================================================================
-- Deshacer: volver al modo tolerante es correr de nuevo la 054 entera (no
-- borra nada: sus create son "if not exists" y sus funciones se reemplazan).
-- ============================================================================
