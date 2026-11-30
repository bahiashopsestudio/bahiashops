import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { getCuentaValida } from '@/lib/mercadopago/tokens';
import { camposDeVencimiento, vencerPreferencia, idItemMp } from '@/lib/mercadopago/preferencias';
import { calcularVencimiento, calcularVencimientoCupon } from '@/lib/vencimientoPago';
import { urlParaMercadoPago } from '@/lib/sitio';
import { calcularPedido } from '@/lib/precioPedido';
import { elegirComision } from '@/lib/comision';
import { metodoPideDireccion, normalizarMetodo, metodosConfigurados } from '@/lib/metodosEntrega';
import { zonasPara } from '@/lib/zonaEnvio';
import { codigoPostalValido, normalizarCodigoPostal } from '@/lib/direcciones';
import { normalizarTelefonoAR } from '@/lib/telefono';
import { aceptoLaVigente, MENSAJE_FALTAN_CONDICIONES } from '@/lib/condiciones';
import { datosContactoComprador } from '@/lib/contactoComprador';
import { CAMPOS_COMPRA_RECIENTE, VENTANA_COMPRA_RECIENTE_MS, compraEnCursoDeLaTienda } from '@/lib/compraReciente';
import { vendedorVendible, mensajeNoVendible, CAMPOS_VENDIBLE, MOTIVOS_NO_VENDIBLE, MENSAJE_NO_RECIBE_PEDIDOS } from '@/lib/vendedorVendible';

export async function POST(request) {
  // 1. ¿Quién está comprando? (necesitamos su sesión)
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'Iniciá sesión para comprar.' },
      { status: 401 }
    );
  }

  // 2. Leer los datos que mandó el checkout.
  //
  // El navegador propone, el servidor decide: de acá se acepta SÓLO qué se
  // compra, cómo se entrega y a dónde. Los valores de plata (subtotal, total)
  // ni se leen. El precio de cada ítem y el costo de envío sí se leen, pero
  // únicamente para comparar contra lo que dice la base: son "lo que la
  // persona vio en pantalla", no lo que se cobra.
  const body = await request.json();
  const {
    vendedorId, items, metodoEnvio,
    direccionId, turnoPreferido,
    costoEnvio: costoEnvioVisto,
    // La persona vio el aviso de que ya tiene una compra en curso en esta
    // tienda y eligió seguir igual (paso 2b).
    confirmarOtraCompra,
    // Cuándo tocó el link propio de ESTA tienda (ms), o null. Lo valida
    // elegirComision (paso 4): solo baja la comisión que paga la tienda.
    linkTocadoEn,
  } = body;
  // La zona del correo ya no la elige quien compra: si una pestaña vieja la
  // manda, se ignora. La calcula el servidor (paso 3d).

  if (!vendedorId || !Array.isArray(items) || items.length === 0 || !metodoEnvio) {
    return NextResponse.json(
      { error: 'Faltan datos del pedido.' },
      { status: 400 }
    );
  }

  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // 2b. ¿Ya hay una compra en curso de esta persona en esta tienda? El checkout
  // avisa al entrar; esto es la segunda barrera (otra pestaña, otro
  // dispositivo). Puede ser una compra distinta y legítima: con
  // confirmarOtraCompra se sigue. Si la consulta falla no se frena la compra:
  // es un aviso, no un control.
  if (confirmarOtraCompra !== true) {
    const ahora = Date.now();
    const { data: recientes, error: errorRecientes } = await admin
      .from('pedidos')
      .select(CAMPOS_COMPRA_RECIENTE)
      .eq('comprador_id', user.id)
      .eq('vendedor_id', vendedorId)
      .gte('creado_en', new Date(ahora - VENTANA_COMPRA_RECIENTE_MS).toISOString());
    if (errorRecientes) {
      console.error(`Comprador ${user.id}, tienda ${vendedorId}: no se pudieron leer las compras recientes —`, errorRecientes.message);
    } else {
      const enCurso = compraEnCursoDeLaTienda(recientes, vendedorId, ahora);
      if (enCurso) {
        return NextResponse.json(
          {
            error: 'Ya tenés un pedido de esta tienda en curso.',
            codigo: 'PEDIDO_EN_CURSO',
            pedido: { id: enCurso.id, estado: enCurso.estado, creado_en: enCurso.creado_en },
          },
          { status: 409 }
        );
      }
    }
  }

  // 3. ¿Esto todavía se puede comprar?
  //
  // El carrito vive en el localStorage del comprador: puede tener adentro un
  // producto pausado hace un mes o la tienda de un vendedor bloqueado ayer.
  // Nada de lo que pasó antes en la UI cuenta como control — este cliente usa
  // service_role y se saltea RLS, así que la regla se aplica acá a mano.
  //
  // El mensaje que sale de acá no dice por qué. "No está disponible" es todo
  // lo que le corresponde saber a quien compra: el motivo es entre nosotros y
  // el vendedor.
  const NO_DISPONIBLE = {
    error: 'Algunos productos de este pedido ya no están disponibles.',
    codigo: 'NO_DISPONIBLE',
  };

  const { data: vendedor, error: errorVendedor } = await admin
    .from('vendedores')
    .select(
      `${CAMPOS_VENDIBLE}, nombre_negocio, ` +
      // Para recalcular el envío del lado del servidor.
      'latitud, longitud, metodos_entrega_default, costos_envio_zona, ' +
      // Lo que el pedido guarda congelado de la tienda (060).
      'usuario_id, email_contacto, telefono_contacto'
    )
    .eq('id', vendedorId)
    .maybeSingle();

  const { data: cuentaMp, error: errorCuentaMp } = await admin
    .from('mercadopago_cuentas')
    .select('vendedor_id')
    .eq('vendedor_id', vendedorId)
    .maybeSingle();

  // Las comisiones especiales de la tienda que no se terminaron (migración
  // 042). Cuál está vigente lo decide elegirComision. Si no se pueden leer, no
  // se cobra: cobrar el 5% a una tienda con promo sería cobrarle de más.
  const { data: especiales, error: errorEspeciales } = await admin
    .from('vendedor_comisiones')
    .select('comision_bp, desde, vence_en, terminada_en')
    .eq('vendedor_id', vendedorId)
    .is('terminada_en', null);

  if (errorVendedor || errorCuentaMp || errorEspeciales) {
    if (errorVendedor) console.error('[crear-pedido/vendedores]', errorVendedor.message);
    if (errorCuentaMp) console.error('[crear-pedido/mercadopago_cuentas]', errorCuentaMp.message);
    if (errorEspeciales) console.error('[crear-pedido/vendedor_comisiones]', errorEspeciales.message);
    return NextResponse.json(
      { error: 'No se pudo verificar el pedido.' },
      { status: 500 }
    );
  }

  // ¿La tienda puede vender? (src/lib/vendedorVendible.js). Inexistente,
  // bloqueada o despublicada son lo mismo acá: "no disponible". Pausada o
  // cerrada, igual que en la ficha: "no está recibiendo pedidos". Las dos
  // salen como NO_DISPONIBLE para que el checkout muestre la pantalla de
  // productos que ya no se pueden comprar.
  const vendible = vendedorVendible(vendedor, cuentaMp);
  if (!vendible.vendible && vendible.motivo === MOTIVOS_NO_VENDIBLE.SIN_MP) {
    return NextResponse.json(
      { error: mensajeNoVendible(vendible.motivo) },
      { status: 400 }
    );
  }
  if (!vendible.vendible) {
    const noRecibe = [MOTIVOS_NO_VENDIBLE.PAUSADA, MOTIVOS_NO_VENDIBLE.CERRADA].includes(vendible.motivo);
    return NextResponse.json(
      {
        ...NO_DISPONIBLE,
        ...(noRecibe ? { error: mensajeNoVendible(vendible.motivo) } : {}),
        productos_no_disponibles: items.map((i) => Number(i.productoId)),
      },
      { status: 409 }
    );
  }

  // Y los productos uno por uno: que sigan activos y que sigan siendo de este
  // vendedor. De la misma lectura salen el precio, el nombre y si tiene
  // variantes: nada de eso se le cree al navegador.
  const idsPedidos = [...new Set(items.map((i) => Number(i.productoId)).filter(Boolean))];

  const { data: vigentes, error: errorProductos } = await admin
    .from('productos')
    .select('id, nombre, descripcion, precio, tiene_variantes, propiedad_1_nombre')
    .in('id', idsPedidos)
    .eq('vendedor_id', vendedorId)
    .eq('estado', 'activo');

  if (errorProductos) {
    console.error('[crear-pedido/productos]', errorProductos.message);
    return NextResponse.json(
      { error: 'No se pudo verificar el pedido.' },
      { status: 500 }
    );
  }

  const disponibles = new Set((vigentes || []).map((p) => p.id));
  const caidos = idsPedidos.filter((id) => !disponibles.has(id));

  if (caidos.length > 0) {
    return NextResponse.json(
      { ...NO_DISPONIBLE, productos_no_disponibles: caidos },
      { status: 409 }
    );
  }

  // 3b. La dirección de entrega, si hay, tiene que ser de quien compra.
  //
  // ESTO NO ES DEFENSIVO, a diferencia de las lecturas del payer más abajo:
  // si no se puede confirmar el dueño, la compra se rechaza y el pedido no se
  // crea. El direccionId viene del navegador, y la pantalla del vendedor lee
  // el pedido con service_role mostrando la dirección embebida, teléfono
  // incluido. Sin esta verificación, cualquiera podía darse de alta como
  // vendedor, comprarse su propio producto pasando un direccion_id ajeno (son
  // correlativos) y leer la dirección y el teléfono de otra persona.
  //
  // Una dirección inexistente y una ajena reciben la misma respuesta, para que
  // esto no sirva para averiguar qué ids existen.
  //
  // Si el método no usa dirección (retiro, coordinar), el pedido queda con
  // direccion_id null: el vendedor no tiene por qué ver la dirección de alguien
  // que retira o coordina aparte. Hay un solo caso en que se lee igual: el
  // respaldo "coordinar" de una tienda con envío propio o correo, que se
  // ofrece porque ninguno llega a esa dirección. Ahí la dirección sirve para
  // comprobar eso, y después no se guarda.
  let direccionIdVerificada = null;
  // La fila entera sale de la misma lectura: el punto hace falta para la zona
  // del envío, y el resto para la copia de la dirección y el payer.
  let direccionVerificada = null;

  const metodoPedido = normalizarMetodo(metodoEnvio);
  const pideDireccion = metodoPideDireccion(metodoPedido);
  // Los métodos por zona que ofrece la tienda: los que necesitan la zona de
  // la dirección.
  const metodosPorZona = metodosConfigurados(vendedor).filter((m) => m === 'envio_tienda' || m === 'correo');
  const hayDireccionId = direccionId !== null && direccionId !== undefined && direccionId !== '';
  const leerDireccion = hayDireccionId &&
    (pideDireccion || (metodoPedido === 'coordinar' && metodosPorZona.length > 0));

  if (leerDireccion) {
    const idNumerico = Number(direccionId);

    if (!Number.isInteger(idNumerico) || idNumerico <= 0) {
      console.warn('Compra rechazada: direccionId inválido', { usuario: user.id, direccionId });
      return NextResponse.json(
        { error: 'La dirección de entrega no es válida.' },
        { status: 400 }
      );
    }

    const { data: direccionPropia, error: errorDueno } = await admin
      .from('direcciones')
      .select('*')
      .eq('id', idNumerico)
      .eq('usuario_id', user.id)
      .maybeSingle();

    if (errorDueno) {
      console.error('Compra rechazada: no se pudo verificar el dueño de la dirección', {
        usuario: user.id, direccionId: idNumerico, error: errorDueno.message,
      });
      return NextResponse.json(
        { error: 'No se pudo verificar la dirección de entrega. Probá de nuevo.' },
        { status: 500 }
      );
    }

    if (!direccionPropia) {
      console.warn('Compra rechazada: la dirección no es de quien compra', {
        usuario: user.id, direccionId: idNumerico,
      });
      return NextResponse.json(
        { error: 'La dirección de entrega no es válida.' },
        { status: 403 }
      );
    }

    direccionIdVerificada = idNumerico;
    direccionVerificada = direccionPropia;
  }

  // 3c. Lo que hace falta para poner los precios: variantes y fotos.
  const { data: variantes, error: errorVariantes } = await admin
    .from('producto_variantes')
    .select('producto_id, propiedad_1_valor')
    .in('producto_id', idsPedidos);

  if (errorVariantes) {
    console.error('No se pudieron leer las variantes', errorVariantes.message);
    return NextResponse.json({ error: 'No se pudo verificar el pedido.' }, { status: 500 });
  }

  const { data: medias, error: errorMedias } = await admin
    .from('producto_media')
    .select('producto_id, url, es_principal, orden')
    .in('producto_id', idsPedidos);

  if (errorMedias) {
    console.error('No se pudieron leer las fotos de los productos', errorMedias.message);
    return NextResponse.json({ error: 'No se pudo verificar el pedido.' }, { status: 500 });
  }

  // 3d. Las zonas (envío de la tienda y correo) las calcula el servidor, con
  // la misma función que usa /api/envio/cotizar: lo que se cobra es lo que se
  // mostró. undefined = no se calculó (no hace falta, o no hay dirección).
  let zonaTienda;
  let zonaCorreo;

  const metodosACalcular = metodoPedido === 'coordinar'
    ? metodosPorZona
    : metodosPorZona.filter((m) => m === metodoPedido);

  if (direccionVerificada && metodosACalcular.length > 0) {
    try {
      const zonas = await zonasPara({
        admin, vendedor, direccion: direccionVerificada, origen: 'crear', metodos: metodosACalcular,
      });
      zonaTienda = zonas.envio_tienda?.zona;
      zonaCorreo = zonas.correo?.zona;
    } catch (err) {
      console.error('No se pudo calcular la zona de envío', err.message);
      return NextResponse.json({ error: 'No se pudo calcular el costo de envío.' }, { status: 500 });
    }
  }

  // 4. La plata: toda calculada acá, con lo leído de la base.
  //
  // La comisión: 5%, 2,5% si llegó por el link de la tienda en las últimas 48
  // horas, o la especial si es más baja (src/lib/comision.js).
  const eleccion = elegirComision({
    linkTocadoEn: typeof linkTocadoEn === 'number' ? linkTocadoEn : null,
    especiales: especiales || [],
    ahoraMs: Date.now(),
  });

  const calculo = calcularPedido({
    items,
    productos: vigentes,
    variantes,
    medias,
    vendedor,
    metodoEnvio,
    hayDireccion: pideDireccion && direccionIdVerificada !== null,
    zonaTienda,
    zonaCorreo,
    codigoPostalOk: codigoPostalValido(direccionVerificada?.codigo_postal),
    costoEnvioVisto,
    comisionBp: eleccion.bp,
  });

  if (!calculo.ok) {
    const { ok, status, ...respuesta } = calculo;
    console.warn('Compra rechazada al calcular el pedido', {
      usuario: user.id, vendedorId, codigo: calculo.codigo,
    });
    return NextResponse.json(respuesta, { status });
  }

  const comision = calculo.comision;

  // 4b. Los datos de contacto de quien compra, congelados en el pedido.
  //
  // Nadie compra sin nombre, apellido y teléfono: el vendedor tiene que poder
  // escribirle.
  // Va antes del token del vendedor (que puede salir a MercadoPago a
  // renovarse) y antes del INSERT: sin datos no se toca nada. La misma lectura
  // de usuarios sirve después para el payer.
  const { data: comprador, error: errorComprador } = await admin
    .from('usuarios')
    .select('nombre, apellido, telefono')
    .eq('id', user.id)
    .maybeSingle();

  // Sin esta lectura no se puede saber si hay datos: no se crea el pedido.
  if (errorComprador) {
    console.error('Compra rechazada: no se pudieron leer los datos del comprador', user.id, errorComprador.message);
    return NextResponse.json(
      { error: 'No pudimos verificar tus datos. Probá de nuevo.' },
      { status: 500 }
    );
  }

  // En retiro y coordinar no se usa la dirección. Si la cuenta no tiene un
  // teléfono usable, se busca el número en la dirección más reciente. Esta
  // lectura sigue siendo de respaldo: si falla, el teléfono queda en null y
  // la compra se frena abajo por falta de datos.
  let direccionReciente = null;
  if (!pideDireccion && !normalizarTelefonoAR(comprador?.telefono)) {
    const { data, error: errorReciente } = await admin
      .from('direcciones')
      .select('telefono')
      .eq('usuario_id', user.id)
      .order('creada_en', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (errorReciente) {
      console.error('No se pudo leer la dirección más reciente del comprador', user.id, errorReciente.message);
    }
    direccionReciente = data || null;
  }

  const { telefonoParaCuenta, ...contactoComprador } = datosContactoComprador({
    cuenta: comprador,
    pideDireccion,
    direccionVerificada,
    direccionReciente,
  });

  if (
    !contactoComprador.comprador_nombre ||
    !contactoComprador.comprador_apellido ||
    !contactoComprador.comprador_telefono
  ) {
    console.warn('Compra rechazada: faltan datos del comprador', {
      usuario: user.id,
      nombre: !!contactoComprador.comprador_nombre,
      apellido: !!contactoComprador.comprador_apellido,
      telefono: !!contactoComprador.comprador_telefono,
    });
    return NextResponse.json(
      { codigo: 'faltan_datos', error: 'Completá tus datos para seguir.' },
      { status: 400 }
    );
  }

  // El DNI de quien compra (064): se pide en la primera compra y se copia al
  // pedido. Sin DNI no hay pedido; si no se puede leer, tampoco.
  const { data: privadoCuenta, error: errorDniCuenta } = await admin
    .from('usuarios_privado')
    .select('dni')
    .eq('usuario_id', user.id)
    .maybeSingle();
  if (errorDniCuenta) {
    console.error('[crear-pedido/dni]', user.id, errorDniCuenta.message);
    return NextResponse.json({ error: 'No se pudo crear el pedido. Probá de nuevo.' }, { status: 500 });
  }
  const dniComprador = privadoCuenta?.dni || null;
  if (!dniComprador) {
    return NextResponse.json(
      { codigo: 'faltan_datos', falta_dni: true, error: 'Para comprar necesitamos tu DNI.' },
      { status: 400 }
    );
  }

  // Sin la aceptación de los Términos vigentes (migración 054,
  // src/legal/versiones.js) no se crea el pedido, igual que sin teléfono. El
  // checkout vuelve al paso 1 con la casilla. Si no se puede leer, tampoco.
  const condiciones = await aceptoLaVigente(admin, user.id);
  if (!condiciones.ok) {
    return NextResponse.json(
      { error: 'No pudimos verificar tu cuenta. Probá de nuevo.' },
      { status: 500 }
    );
  }
  if (!condiciones.acepto) {
    console.warn('Compra rechazada: la cuenta no aceptó las condiciones vigentes', user.id);
    return NextResponse.json(
      { codigo: 'faltan_condiciones', error: MENSAJE_FALTAN_CONDICIONES },
      { status: 400 }
    );
  }

  // La cuenta no tenía teléfono y apareció uno en una dirección: se guarda
  // también en la cuenta, para la próxima.
  if (telefonoParaCuenta) {
    const { error: errorGuardarTelefono } = await admin
      .from('usuarios')
      .update({ telefono: telefonoParaCuenta })
      .eq('id', user.id);

    if (errorGuardarTelefono) {
      console.error('No se pudo guardar el teléfono en la cuenta', user.id, errorGuardarTelefono.message);
    }
  }

  // 5. Obtener un token válido del vendedor (se auto-renueva si está por vencer),
  // junto con QUÉ cuenta de MercadoPago es: el pedido guarda cuál lo cobra, y
  // "Pagar" solo ofrece el link mientras esa sea la cuenta conectada.
  let accessToken;
  let cuentaDeCobro;
  try {
    ({ accessToken, mpUserId: cuentaDeCobro } = await getCuentaValida(vendedorId, admin));
  } catch (err) {
    const mensajes = {
      VENDEDOR_SIN_MP: 'Este vendedor no tiene MercadoPago conectado.',
      TOKEN_SIN_REFRESH: 'La conexión de MercadoPago del vendedor venció y no se pudo renovar.',
      REFRESH_RECHAZADO: 'La conexión de MercadoPago del vendedor fue revocada. Tiene que reconectar.',
    };
    return NextResponse.json(
      { error: mensajes[err.message] || 'Error con la conexión de MercadoPago del vendedor.' },
      { status: 400 }
    );
  }

  if (!cuentaDeCobro) {
    console.warn(`Tienda ${vendedorId}: la cuenta de MercadoPago no tiene mp_user_id; el pedido se crea sin saber qué cuenta lo cobra.`);
  }

  // La dirección privada y el CUIT de la tienda, para congelarlos en el pedido
  // (061, 064). Si no se pueden leer, el pedido se crea igual, sin ellos (las
  // tiendas de antes de la 064 no tienen CUIT).
  const { data: privadoTienda, error: errorPrivadoTienda } = await admin
    .from('vendedores_privado')
    .select('direccion, cuit')
    .eq('vendedor_id', vendedorId)
    .maybeSingle();
  if (errorPrivadoTienda) console.error('[crear-pedido/direccion-tienda]', vendedorId, errorPrivadoTienda.message);
  const direccionPrivadaTienda = privadoTienda?.direccion || null;

  // 6. Anotar el pedido en la libreta (estado: pendiente, porque todavía no pagó).
  //
  // Dos plazos que no se pisan (src/lib/vencimientoPago.js): el link de pago
  // vence a las PLAZO_LINK_HORAS y el cupón en efectivo a los PLAZO_CUPON_DIAS.
  // La fecha del link se guarda en el pedido (vence_en) y las dos se le mandan a
  // MercadoPago en el paso 8: lo que dice vence_en es lo que de verdad vale el
  // link. La del cupón real se guarda después, cuando el webhook ve el cupón.
  const ahoraMs = Date.now();
  const venceEnMs = calcularVencimiento(ahoraMs);
  const venceCuponMs = calcularVencimientoCupon(ahoraMs);

  const { data: pedido, error: errorPedido } = await admin
    .from('pedidos')
    .insert({
      comprador_id: user.id,
      vence_en: new Date(venceEnMs).toISOString(),
      // La cuenta de MercadoPago que cobra este pedido (null si no se sabe).
      mp_user_id_cobro: cuentaDeCobro,
      // comprador_nombre, comprador_apellido, comprador_telefono y
      // direccion_copia (esta última sólo si el método pide dirección).
      ...contactoComprador,
      vendedor_id: vendedorId,
      // Copia congelada: el historial del comprador tiene que poder nombrar la
      // tienda aunque después se bloquee o cambie de nombre.
      vendedor_nombre: vendedor.nombre_negocio,
      // Lo congelado privado (mail, contacto y dirección de la tienda) va a
      // pedidos_privado, más abajo: pedidos la puede leer quien compró (063).
      // Sólo la dirección verificada en el paso 3b: es exactamente el id que se
      // comprobó, no el valor crudo que mandó el navegador. Y sólo si el
      // método la usa.
      direccion_id: pideDireccion ? direccionIdVerificada : null,
      // El id de la lista, nunca un nombre viejo.
      metodo_envio: calculo.metodo,
      // La zona cobrada (envío de la tienda o correo), o null.
      zona_envio: calculo.zonaEnvio,
      turno_preferido: turnoPreferido || null,
      subtotal_productos: calculo.subtotal,
      costo_envio: calculo.costoEnvio,
      total: calculo.total,
      comision_plataforma: comision,
      // De dónde vino la compra y qué porcentaje se aplicó (migración 041).
      // «Pagar ahora» no recalcula: usa comision_plataforma.
      origen: eleccion.origen,
      comision_bp: calculo.comisionBp,
      comision_motivo: eleccion.motivo,
      link_tocado_en: eleccion.linkTocadoEn ? new Date(eleccion.linkTocadoEn).toISOString() : null,
      estado: 'pendiente',
    })
    .select()
    .single();

  if (errorPedido) {
    // El disparador de la base rechaza pedidos a nombre de una cuenta eliminada
    // (sesión que sigue viva un rato después de eliminarla).
    if (String(errorPedido.message || '').includes('cuenta_cerrada')) {
      return NextResponse.json(
        { error: 'Esta cuenta fue eliminada.', codigo: 'cuenta_cerrada' },
        { status: 403 }
      );
    }
    // Y pedidos a una tienda que se pausó (o cerró) entre la verificación de
    // arriba y este INSERT (migración 030).
    if (String(errorPedido.message || '').includes(MENSAJE_NO_RECIBE_PEDIDOS)) {
      return NextResponse.json(
        { ...NO_DISPONIBLE, error: MENSAJE_NO_RECIBE_PEDIDOS, productos_no_disponibles: items.map((i) => Number(i.productoId)) },
        { status: 409 }
      );
    }
    console.error('[crear-pedido/insertar]', errorPedido.message);
    return NextResponse.json(
      { error: 'No se pudo crear el pedido.', detalle: errorPedido.message },
      { status: 500 }
    );
  }

  // 6b. Lo congelado que solo ven el servidor y el admin (060, 061, 063):
  // quién compró y cómo se contactaba a la tienda (y dónde estaba) al momento
  // de la compra, aunque después cambien o se cierren. Si no se puede guardar,
  // el pedido no se crea: es el registro ante un reclamo.
  const { error: errorPrivado } = await admin
    .from('pedidos_privado')
    .insert({
      pedido_id: pedido.id,
      comprador_email: user.email || null,
      vendedor_usuario_id: vendedor.usuario_id,
      vendedor_email_contacto: vendedor.email_contacto || null,
      vendedor_telefono: vendedor.telefono_contacto || null,
      vendedor_direccion: direccionPrivadaTienda,
      comprador_dni: dniComprador,
      vendedor_cuit: privadoTienda?.cuit || null,
    });

  if (errorPrivado) {
    console.error('[crear-pedido/privado]', errorPrivado.message);
    const { error: errorBorrado } = await admin.from('pedidos').delete().eq('id', pedido.id);
    if (errorBorrado) console.error('[crear-pedido/borrar-sin-privado]', errorBorrado.message);
    return NextResponse.json({ error: 'No se pudo crear el pedido.' }, { status: 500 });
  }

  // 7. Guardar la "foto" de los productos (nombre y precio de este momento).
  // Todo sale del cálculo del servidor, no del carrito.
  const itemsParaGuardar = calculo.lineas.map((linea) => ({
    pedido_id: pedido.id,
    producto_id: linea.productoId,
    // No se pone en null si después se elimina el producto (060).
    producto_id_original: linea.productoId,
    nombre: linea.nombre,
    descripcion: linea.descripcion,
    variante: linea.variante,
    precio: linea.precio,
    cantidad: linea.cantidad,
    foto_url: linea.foto,
  }));

  const { error: errorItems } = await admin
    .from('pedido_items')
    .insert(itemsParaGuardar);

  if (errorItems) {
    // El pedido no llegó a existir: primero su fila privada (RESTRICT, 063).
    const { error: errorBorradoPrivado } = await admin.from('pedidos_privado').delete().eq('pedido_id', pedido.id);
    if (errorBorradoPrivado) console.error('[crear-pedido/borrar-privado-sin-items]', errorBorradoPrivado.message);
    const { error: errorBorrado } = await admin.from('pedidos').delete().eq('id', pedido.id);
    if (errorBorrado) console.error('[crear-pedido/borrar-sin-items]', errorBorrado.message);
    return NextResponse.json(
      { error: 'No se pudieron guardar los productos.', detalle: errorItems.message },
      { status: 500 }
    );
  }

  // 8. Pedirle a MercadoPago el link de pago con el split.
  //    Usamos las llaves DEL VENDEDOR (no las nuestras) — así el pago
  //    entra a SU cuenta y MercadoPago reparte nuestra comisión solo.
  // El título, la imagen y el precio que ve la persona en MercadoPago salen
  // del cálculo del servidor: si vinieran del carrito, cualquiera podría poner
  // el nombre y la imagen que quisiera en la pantalla de pago.
  const mpItems = calculo.lineas.map((linea) => {
    const mpItem = {
      id: idItemMp(linea.productoId, linea.variante),
      title: linea.nombre + (linea.variante ? ` (${linea.variante})` : ''),
      description: linea.nombre,
      quantity: linea.cantidad,
      unit_price: linea.precio,
      currency_id: 'ARS',
      category_id: 'others',
    };
    // Sin foto no va la clave: nada de picture_url vacío.
    if (linea.foto) mpItem.picture_url = linea.foto;
    return mpItem;
  });

  // Si hay costo de envío, lo sumamos como un item más al pago.
  if (calculo.costoEnvio > 0) {
    mpItems.push({
      title: 'Envío',
      quantity: 1,
      unit_price: calculo.costoEnvio,
      currency_id: 'ARS',
      category_id: 'others',
    });
  }

  // ── Datos del comprador para la preferencia ──
  //
  // Todo lo de acá abajo es opcional: sirve para que MercadoPago muestre mejor
  // el pago, pero nada de esto puede impedir una compra. Si un dato falta, si
  // viene vacío, o si la lectura falla, se omite la CLAVE ENTERA y se sigue.
  // Nunca se manda un phone sin número ni un address a medio llenar.
  const payer = { email: user.email };

  // Nombre, apellido y teléfono son los mismos que quedaron en el pedido (paso
  // 4b): nada de volver a leerlos. Con registro por Google puede faltar el
  // apellido; el vacío ya llega como null.
  if (contactoComprador.comprador_nombre) payer.name = contactoComprador.comprador_nombre;
  if (contactoComprador.comprador_apellido) payer.surname = contactoComprador.comprador_apellido;

  // Teléfono ya normalizado a 10 dígitos. Sin area_code: no se separa la
  // característica.
  if (contactoComprador.comprador_telefono) {
    payer.phone = { number: contactoComprador.comprador_telefono };
  }

  // La dirección sólo existe si el método de entrega la pidió: es la fila que
  // se verificó en el paso 3b. El código postal va sólo si es válido (las
  // direcciones viejas pueden no tenerlo): no se inventa.
  const direccionDelPago = pideDireccion ? direccionVerificada : null;
  const calle = direccionDelPago?.calle?.trim();
  const numero = direccionDelPago?.numero?.trim();
  const codigoPostal = codigoPostalValido(direccionDelPago?.codigo_postal)
    ? normalizarCodigoPostal(direccionDelPago.codigo_postal)
    : null;
  if (calle && numero) {
    payer.address = { street_name: calle, street_number: numero };
    if (codigoPostal) payer.address.zip_code = codigoPostal;
  }

  // Nunca queda un link vivo sin fecha de vencimiento: la preferencia se crea
  // CON las cuatro fechas (camposDeVencimiento), y si MercadoPago la rechaza, o
  // la acepta sin devolver el vencimiento, el pedido se cancela en el acto.
  // Un pedido pendiente sin preferencia no se puede pagar, y uno cancelado
  // tampoco: no queda nada colgado esperando.
  async function cancelarPedidoSinLink() {
    const { error } = await admin
      .from('pedidos')
      .update({ estado: 'cancelado', cancelado_motivo: 'pago_vencido', actualizado_en: new Date().toISOString() })
      .eq('id', pedido.id)
      .eq('estado', 'pendiente');
    if (error) console.error(`Pedido ${pedido.id}: no se pudo cancelar después de la falla con MercadoPago —`, error.message);
  }

  const ERROR_MP = 'No se pudo crear el pago en MercadoPago.';

  // El sitio publicado, o el túnel hacia la máquina de quien desarrolla
  // (src/lib/sitio.js: solo fuera de producción).
  const urlMp = urlParaMercadoPago();

  let mpResponse;
  let mpData;
  try {
    mpResponse = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        items: mpItems,
        payer,
        marketplace_fee: comision,
        statement_descriptor: 'BAHIASHOPS',
        back_urls: {
          success: `${urlMp}/compra/exito?pedido=${pedido.id}`,
          failure: `${urlMp}/compra/fallo?pedido=${pedido.id}`,
          pending: `${urlMp}/compra/pendiente?pedido=${pedido.id}`,
        },
        auto_return: 'approved',
        notification_url: `${urlMp}/api/mercadopago/webhook`,
        external_reference: String(pedido.id),
        // expires, expiration_date_from y expiration_date_to (el link, 2 horas) y
        // date_of_expiration (el cupón en efectivo, 3 días).
        ...camposDeVencimiento(venceEnMs, venceCuponMs, ahoraMs),
      }),
    });
    mpData = await mpResponse.json();
  } catch (err) {
    console.error(`Pedido ${pedido.id}: falló la llamada a MercadoPago para crear la preferencia —`, err?.message || err);
    await cancelarPedidoSinLink();
    return NextResponse.json({ error: ERROR_MP }, { status: 500 });
  }

  if (!mpResponse.ok) {
    console.error(`Pedido ${pedido.id}: MercadoPago rechazó la preferencia (${mpResponse.status}) —`, mpData?.message || mpData?.error || mpData);
    await cancelarPedidoSinLink();
    return NextResponse.json(
      { error: ERROR_MP, detalle: mpData },
      { status: 500 }
    );
  }

  // MercadoPago la aceptó, pero si no devuelve el vencimiento no se puede
  // confiar en que el link venza: se intenta vencerla ya y se cancela el pedido.
  if (mpData?.expires !== true || !mpData?.expiration_date_to) {
    console.error(`Pedido ${pedido.id}: MercadoPago creó la preferencia ${mpData?.id} SIN devolver el vencimiento (expires: ${mpData?.expires}, hasta: ${mpData?.expiration_date_to}); se vence y se cancela el pedido.`);
    if (mpData?.id) await vencerPreferencia(accessToken, mpData.id, `pedido ${pedido.id}`, 'Crear pedido');
    await cancelarPedidoSinLink();
    return NextResponse.json({ error: ERROR_MP }, { status: 500 });
  }

  // Queda en el log (Vercel) lo que MercadoPago devolvió: es la forma de
  // comprobar, con un pedido real, que el link y el ticket llevan fecha.
  console.log(`Pedido ${pedido.id}: preferencia ${mpData.id} vence ${mpData.expiration_date_to}; ticket en efectivo ${mpData.date_of_expiration ?? 'sin dato en la respuesta'}.`);

  // 9. Guardar el id de la preferencia en el pedido (para rastrearlo después).
  // El link de pago ya no se guarda: dura 2 horas, y "Pagar ahora" arma uno
  // nuevo cada vez que se aprieta.
  const { error: errorPreferencia } = await admin
    .from('pedidos')
    .update({ mp_preference_id: mpData.id })
    .eq('id', pedido.id);
  if (errorPreferencia) {
    console.error(`Pedido ${pedido.id}: no se pudo guardar la preferencia —`, errorPreferencia.message);
  }

  // 10. Devolver el link de pago al checkout para que mande al comprador.
  return NextResponse.json({
    checkout_url: mpData.init_point,
    pedido_id: pedido.id,
  });
}