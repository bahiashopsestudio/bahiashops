'use client';

import { useState } from 'react';
import Link from 'next/link';
import { rutaTienda } from '@/lib/linkTienda';
import { ErrorDeLista } from '@/components/admin/comun';

const ESTADO = { pendiente: 'pendiente', necesita_cambios: 'necesita cambios', aprobado: 'publicada' };

// "Links": tiendas abiertas cuyo link tiene una palabra de la lista ofensiva
// pegada adentro de otra (revisarLink, src/lib/moderacion.js). El alta no las
// frena porque casi siempre es una palabra honesta («computadora» tiene
// «puta»). Si el insulto es el link entero o una parte entre guiones, el
// alta ya lo bloqueó y no llega acá.
//
// La lista se calcula en el momento. Una tienda sale cuando cambia su link o
// cuando el admin toca «Está bien» (vale para ese link: si después cambia a
// otro que también da aviso, vuelve; 070). «Cambiar link» lleva al bloque
// «Link» del admin de la tienda.
function Fila({ t, onQuitar }) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const palabra = t.palabra.replace(/\s+/g, '');
  const i = t.slug.indexOf(palabra);
  const fin = i === -1 ? -1 : i + palabra.length;

  async function estaBien() {
    setEnviando(true);
    setError('');
    try {
      const res = await fetch('/api/admin/moderacion/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vendedorId: t.id, link: t.slug }),
      });
      const datos = await res.json().catch(() => ({}));
      if (res.ok) {
        onQuitar(t.id);
        return;
      }
      setError(datos.error || 'No se pudo guardar.');
    } catch {
      setError('No se pudo guardar.');
    }
    setEnviando(false);
  }

  return (
    <div className="border border-gray-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="m-0 font-semibold text-[#0a0a0a]">{t.nombre_negocio}</p>
        <p className="mt-1 mb-0 text-sm text-gray-600" style={{ overflowWrap: 'anywhere' }}>
          bahiashops.com.ar/
          {i === -1 ? t.slug : (
            <>
              {t.slug.slice(0, i)}
              <mark className="bg-amber-100 text-amber-900 rounded px-0.5">{t.slug.slice(i, fin)}</mark>
              {t.slug.slice(fin)}
            </>
          )}
        </p>
        <p className="mt-1 mb-0 text-xs text-gray-500">
          Tiene «{t.palabra}» · {ESTADO[t.estado_validacion] || t.estado_validacion}
          {t.bloqueado ? ' · bloqueada' : t.pausada_en ? ' · pausada' : ''}
          {' · '}
          <a href={`${rutaTienda(t.slug)}?preview=1`} target="_blank" rel="noreferrer" className="underline">Abrir el link</a>
        </p>
        {error && <p role="alert" className="mt-1 mb-0 text-xs text-red-700">{error}</p>}
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <button
          type="button"
          onClick={estaBien}
          disabled={enviando}
          className="rounded-[4px] border border-[#0a0a0a] bg-[#0a0a0a] px-3.5 py-2 text-white font-medium cursor-pointer disabled:opacity-40 disabled:cursor-wait"
        >
          {enviando ? 'Guardando…' : 'Está bien'}
        </button>
        <Link
          href={`/admin/vendedores/${t.id}#link`}
          className="rounded-[4px] border border-[#0a0a0a] bg-white px-3.5 py-2 text-[#0a0a0a] font-medium no-underline"
        >
          Cambiar link
        </Link>
      </div>
    </div>
  );
}

export default function LinksARevisar({ tiendas, error, onReintentar, onQuitar }) {
  return (
    <>
      <p className="text-gray-500 mt-6 mb-0 text-sm">
        Links con una palabra de la lista ofensiva pegada adentro de otra. Casi siempre es una palabra honesta: si está bien, tocá «Está bien» y sale de la lista; si no corresponde, cambiá el link.
      </p>

      {error ? (
        <ErrorDeLista titulo="No pudimos cargar los links para revisar" error={error} onReintentar={onReintentar} />
      ) : tiendas.length === 0 ? (
        <div className="mt-8 px-8 py-12 text-center border border-dashed border-gray-300 rounded-xl text-gray-500">
          <p className="text-lg m-0">Ningún link para revisar.</p>
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-3">
          {tiendas.map((t) => <Fila key={`${t.id}-${t.slug}`} t={t} onQuitar={onQuitar} />)}
        </div>
      )}
    </>
  );
}
