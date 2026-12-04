import { createClient } from '@supabase/supabase-js'

// Cliente público: lee como un visitante sin cuenta (la clave anónima, sujeto
// a RLS como cualquiera que entra sin sesión).
//
// Solo para lecturas públicas que se guardan: páginas con `revalidate` que
// Vercel sirve igual a todo el mundo (la home). Lo que se arma con este cliente
// lo puede ver cualquiera, así que nunca puede traer algo que solo ve una
// cuenta (la dueña de una tienda o el admin).
//
// Por eso:
//   · nunca la service_role key: saltearía RLS y se guardaría lo privado;
//   · nunca las cookies de la sesión: lo guardado dependería de quién disparó
//     la foto nueva;
//   · sin sesión propia (persistSession: false): no guarda ni refresca nada.
//
// Para leer con la sesión de quien mira, el de '@/lib/supabase/server'.
export function crearClientePublico() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  )
}
