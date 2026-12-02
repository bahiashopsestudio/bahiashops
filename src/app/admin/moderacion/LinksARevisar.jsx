'use client';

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
// La lista se calcula en el momento: una tienda sale cuando cambia su link.
export default function LinksARevisar({ tiendas, error, onReintentar }) {
  return (
    <>
      <p className="text-gray-500 mt-6 mb-0 text-sm">
        Links con una palabra de la lista ofensiva pegada adentro de otra. Casi siempre es una palabra honesta: miralos y, si alguno no corresponde, hablá con la tienda.
      </p>

      {error ? (
        <ErrorDeLista titulo="No pudimos cargar los links para revisar" error={error} onReintentar={onReintentar} />
      ) : tiendas.length === 0 ? (
        <div className="mt-8 px-8 py-12 text-center border border-dashed border-gray-300 rounded-xl text-gray-500">
          <p className="text-lg m-0">Ningún link para revisar.</p>
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-3">
          {tiendas.map((t) => {
            const i = t.slug.indexOf(t.palabra.replace(/\s+/g, ''));
            const fin = i === -1 ? -1 : i + t.palabra.replace(/\s+/g, '').length;
            return (
              <div key={t.id} className="border border-gray-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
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
                  </p>
                </div>
                <div className="flex gap-2 text-sm">
                  <Link href={`/admin/vendedores/${t.id}`} className="underline text-[#0a0a0a]">Ver la tienda</Link>
                  <a href={`${rutaTienda(t.slug)}?preview=1`} target="_blank" rel="noreferrer" className="underline text-gray-500">Abrir el link</a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
