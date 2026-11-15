-- ============================================================================
-- Bahía Shops · 057 · Tope total de códigos de mail: de 40 a 20 por día
-- (15/11/2026)
-- Correr entero en el SQL Editor de Supabase, después de la 056. Va en
-- transacción: si algo falla, no cambia nada. Se puede correr dos veces sin
-- romper nada.
--
-- Qué deja hecho:
--   Reemplaza privado.crear_codigo_email (de la 056) con un solo cambio: el
--   tope total de códigos pedidos en un día, sumando todas las cuentas, baja
--   de 40 a 20. Todo lo demás queda igual (un código por minuto por cuenta,
--   3 por hora y 5 por día; 3 por día por mail de destino).
--   La función mantiene sus permisos (create or replace no los toca): solo
--   service_role la puede usar, a través de public.rpc_crear_codigo_email.
-- ============================================================================

begin;

create or replace function privado.crear_codigo_email(p_usuario_id uuid, p_email text, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ultimo timestamptz;
  v_sal text := gen_random_uuid()::text;
  v_vence timestamptz;
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254 then
    return jsonb_build_object('ok', false, 'motivo', 'mail_invalido');
  end if;
  if coalesce(p_codigo, '') !~ '^[0-9]{4}$' then
    raise exception 'codigo_invalido' using errcode = 'P0001';
  end if;

  -- Dos pedidos a la vez de la misma cuenta se ponen en fila.
  perform pg_advisory_xact_lock(hashtext('codigo_email:' || p_usuario_id::text));

  delete from public.codigos_email_contacto where creado_en < now() - interval '7 days';

  select max(creado_en) into v_ultimo from public.codigos_email_contacto where usuario_id = p_usuario_id;
  if v_ultimo is not null and v_ultimo > now() - interval '1 minute' then
    return jsonb_build_object('ok', false, 'motivo', 'espera',
      'espera_segundos', ceil(extract(epoch from (v_ultimo + interval '1 minute' - now())))::int);
  end if;
  if (select count(*) from public.codigos_email_contacto
       where usuario_id = p_usuario_id and creado_en > now() - interval '1 hour') >= 3 then
    return jsonb_build_object('ok', false, 'motivo', 'tope_hora');
  end if;
  if (select count(*) from public.codigos_email_contacto
       where usuario_id = p_usuario_id and creado_en > now() - interval '1 day') >= 5 then
    return jsonb_build_object('ok', false, 'motivo', 'tope_dia');
  end if;
  if (select count(*) from public.codigos_email_contacto
       where email = v_email and creado_en > now() - interval '1 day') >= 3 then
    return jsonb_build_object('ok', false, 'motivo', 'tope_destino');
  end if;
  if (select count(*) from public.codigos_email_contacto
       where creado_en > now() - interval '1 day') >= 20 then
    return jsonb_build_object('ok', false, 'motivo', 'tope_global');
  end if;

  -- El código anterior que no se usó deja de servir.
  update public.codigos_email_contacto
     set anulado_en = now()
   where usuario_id = p_usuario_id and confirmado_en is null and anulado_en is null;

  insert into public.codigos_email_contacto (usuario_id, email, codigo_hash, sal)
  values (p_usuario_id, v_email, encode(sha256(convert_to(v_sal || p_codigo, 'UTF8')), 'hex'), v_sal)
  returning vence_en into v_vence;

  return jsonb_build_object('ok', true, 'vence_en', v_vence);
end;
$$;

commit;

-- ============================================================================
-- Verificación (una sola fila). Tiene que dar: tope_20 true, tope_40 false.
-- ============================================================================
-- select position('>= 20 then' in pg_get_functiondef('privado.crear_codigo_email(uuid,text,text)'::regprocedure)) > 0 as tope_20,
--        position('>= 40 then' in pg_get_functiondef('privado.crear_codigo_email(uuid,text,text)'::regprocedure)) > 0 as tope_40;

-- ============================================================================
-- Deshacer: volver a correr la sección 2 de la 056 («Pedir un código»), que
-- deja el tope en 40.
-- ============================================================================
