'use client';

// «Revisar titular» (067): las cuentas de Mercado Pago cuyo titular no
// coincide con el CUIT de la tienda. El admin las revisa y las marca como
// revisadas, con una nota si quiere. No se borra nada: la fila queda en el
// historial de cuentas de la tienda.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import Navbar from '@/components/Navbar';

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

const TITULAR = { propio: 'a nombre de la dueña', tercero: 'de una empresa u otra persona' };

function Dato({ etiqueta, children }) {
  return (
    <p className="m-0 text-sm">
      <span className="text-gray-500">{etiqueta}: </span>
      <span className="text-[#0a0a0a]">{children || '—'}</span>
    </p>
  );
}

export default function RevisarTitularPage() {
  const supabase = createClient();

  const [esAdmin, setEsAdmin] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [pendientes, setPendientes] = useState([]);
  const [error, setError] = useState('');
  const [notas, setNotas] = useState({});
  const [procesandoId, setProcesandoId] = useState(null);

  async function cargar() {
    const res = await fetch('/api/admin/titulares');
    if (!res.ok) { setError('No se pudo cargar la lista.'); return; }
    const datos = await res.json();
    setPendientes(datos.pendientes || []);
  }

  useEffect(() => {
    async function iniciar() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setEsAdmin(false); setCargando(false); return; }
      const { data: perfil } = await supabase.from('usuarios').select('es_admin').eq('id', user.id).single();
      if (!perfil?.es_admin) { setEsAdmin(false); setCargando(false); return; }
      setEsAdmin(true);
      await cargar();
      setCargando(false);
    }
    iniciar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function marcarRevisada(id) {
    setProcesandoId(id);
    const res = await fetch('/api/admin/titulares', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, nota: notas[id] || '' }),
    });
    if (res.ok || res.status === 409) setPendientes((prev) => prev.filter((p) => p.id !== id));
    else alert('No se pudo marcar como revisada.');
    setProcesandoId(null);
  }

  if (cargando) {
    return (<><Navbar variant="solid" /><main className="pt-28 px-6 text-center text-gray-400">Cargando...</main></>);
  }
  if (!esAdmin) {
    return (
      <>
        <Navbar variant="solid" />
        <main className="pt-28 px-6 text-center">
          <h1 className="text-2xl font-semibold text-[#0a0a0a]">Acceso restringido</h1>
          <p className="text-gray-500">Esta página es solo para administradores.</p>
        </main>
      </>
    );
  }

  return (
    <>
      <Navbar variant="solid" />
      <main className="pt-28 pb-12 px-6 max-w-[820px] w-full mx-auto">
        <Link href="/admin" className="text-sm text-gray-500 hover:text-[#0a0a0a]">← Volver al admin</Link>
        <h1 className="text-2xl font-semibold text-[#0a0a0a] mt-3 mb-0">Revisar titular</h1>
        <p className="text-gray-500 mt-1 mb-0 text-sm">
          Tiendas cuya cuenta de Mercado Pago está a nombre de otra persona o empresa que el CUIT cargado.
          Revisalas y marcalas como revisadas; quedan guardadas en el historial de la tienda.
        </p>

        {error && <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">{error}</div>}

        <div className="mt-6 flex flex-col gap-3">
          {pendientes.length === 0 ? (
            <p className="text-sm text-gray-400">No hay nada para revisar.</p>
          ) : pendientes.map((p) => {
            const privado = p.vendedor?.vendedores_privado;
            const enAccion = procesandoId === p.id;
            return (
              <div key={p.id} className="border border-gray-200 rounded-xl p-4 flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3">
                  <Link href={`/admin/vendedores/${p.vendedor_id}`} className="text-base font-medium text-[#0a0a0a] underline underline-offset-2">
                    {p.vendedor?.nombre_negocio || `Tienda ${p.vendedor_id}`}
                  </Link>
                  <span className="text-xs text-gray-500">{p.vendedor?.cerrada_en ? 'Cerrada · ' : ''}comparado {fecha(p.comparado_en)}</span>
                </div>
                <Dato etiqueta="CUIT de la tienda">
                  {p.cuit_tienda}{privado?.cuit_titular ? ` (${TITULAR[privado.cuit_titular]}${privado.cuit_titular_nombre ? `: ${privado.cuit_titular_nombre}` : ''})` : ''}
                </Dato>
                <Dato etiqueta="Cuenta de Mercado Pago">
                  {[p.mp_nickname, p.mp_user_id && `id ${p.mp_user_id}`].filter(Boolean).join(' · ')} · conectada {fecha(p.conectada_en)}
                  {p.desconectada_en ? ` · desconectada ${fecha(p.desconectada_en)}` : ''}
                </Dato>
                <Dato etiqueta="Documento en Mercado Pago">
                  {[p.doc_tipo && p.doc_numero && `${p.doc_tipo} ${p.doc_numero}`,
                    p.empresa_cuit && `empresa ${p.empresa_cuit}${p.empresa_razon_social ? ` (${p.empresa_razon_social})` : ''}`].filter(Boolean).join(' · ')}
                </Dato>
                <div className="flex gap-2 mt-1">
                  <input type="text" maxLength={500} placeholder="Nota (opcional)" value={notas[p.id] || ''}
                    onChange={(e) => setNotas((n) => ({ ...n, [p.id]: e.target.value }))}
                    className="flex-1 px-3 py-2 rounded-lg border border-gray-300 outline-none focus:border-[#0a0a0a] text-sm" />
                  <button type="button" onClick={() => marcarRevisada(p.id)} disabled={enAccion}
                    className={`px-4 py-2 border-none rounded-lg text-white text-sm ${enAccion ? 'bg-gray-300 cursor-not-allowed' : 'bg-[#0a0a0a] cursor-pointer hover:bg-[#0a0a0a]/80'}`}>
                    Marcar revisada
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </>
  );
}
