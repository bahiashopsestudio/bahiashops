// Copia de seguridad completa de Supabase, fuera del repo.
//
//   npm run backup
//
// Deja en C:\Users\fuhrr\Proyectos\bahia-shops-backups\<fecha>[-<hora>]\:
//   base.dump           toda la base (estructura y datos, todos los esquemas:
//                       public, auth, storage, privado…) en formato custom de
//                       pg_dump. Se restaura con pg_restore.
//   esquema.sql         solo la estructura, en texto (para leer o comparar).
//   storage-lista.json  cada archivo de Storage: bucket, ruta, tamaño, fecha.
//   storage\<bucket>\…  los archivos, descargados.
//   resumen.txt         qué se copió y la verificación.
//
// Necesita, en .env.local:
//   SUPABASE_DB_URL            la cadena del "Session pooler" (Connect, en el
//                              panel), con la contraseña de la base.
//   NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (ya están).
// Y pg_dump/pg_restore 17 o más nuevo (PostgreSQL, "Command Line Tools").
//
// Solo lee: no cambia nada en Supabase. Nunca imprime claves.
// Para no descargar Storage: npm run backup -- --sin-archivos

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const RAIZ = 'C:\\Users\\fuhrr\\Proyectos\\bahia-shops-backups'
const SIN_ARCHIVOS = process.argv.includes('--sin-archivos')

function fallar(mensaje) {
  console.error(`\n✗ ${mensaje}`)
  process.exit(1)
}

function carpetaDeHoy() {
  const ahora = new Date()
  const dos = (n) => String(n).padStart(2, '0')
  const fecha = `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`
  let carpeta = join(RAIZ, fecha)
  // Una copia del mismo día no se pisa: la segunda lleva la hora.
  if (existsSync(carpeta)) carpeta = join(RAIZ, `${fecha}-${dos(ahora.getHours())}${dos(ahora.getMinutes())}`)
  mkdirSync(carpeta, { recursive: true })
  return carpeta
}

// pg_dump en el PATH o en la instalación de PostgreSQL más nueva.
function binario(nombre) {
  const enPath = spawnSync(nombre, ['--version'], { encoding: 'utf8' })
  if (enPath.status === 0) return nombre
  const base = 'C:\\Program Files\\PostgreSQL'
  if (existsSync(base)) {
    const versiones = readdirSync(base).filter((v) => /^\d+$/.test(v)).sort((a, b) => b - a)
    for (const v of versiones) {
      const ruta = join(base, v, 'bin', `${nombre}.exe`)
      if (existsSync(ruta)) return ruta
    }
  }
  return null
}

function correr(bin, args, etiqueta) {
  const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 512 })
  if (r.status !== 0) {
    // El mensaje de pg_dump no incluye la contraseña, pero por las dudas se tapa.
    const error = String(r.stderr || r.error?.message || 'sin detalle').replace(/:\/\/[^@\s]*@/g, '://***@')
    fallar(`${etiqueta} falló:\n${error}`)
  }
  return r.stdout
}

function tamano(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

// ── 1. La base ──
const dbUrl = process.env.SUPABASE_DB_URL
if (!dbUrl) fallar('Falta SUPABASE_DB_URL en .env.local (la cadena del Session pooler).')
const pgDump = binario('pg_dump')
const pgRestore = binario('pg_restore')
if (!pgDump || !pgRestore) fallar('No encuentro pg_dump/pg_restore. Instalá PostgreSQL 17 (alcanzan las "Command Line Tools").')

const carpeta = carpetaDeHoy()
const resumen = [`Copia de seguridad · ${new Date().toString()}`, `Carpeta: ${carpeta}`, '']
console.log(`Carpeta: ${carpeta}`)
console.log(`pg_dump: ${correr(pgDump, ['--version'], 'pg_dump --version').trim()}`)

const dump = join(carpeta, 'base.dump')
console.log('Copiando la base (estructura y datos)…')
correr(pgDump, ['--dbname', dbUrl, '--format', 'custom', '--file', dump], 'pg_dump')

const esquema = join(carpeta, 'esquema.sql')
console.log('Copiando la estructura en texto…')
correr(pgDump, ['--dbname', dbUrl, '--schema-only', '--file', esquema], 'pg_dump --schema-only')

// Verificación: que no esté vacío y que pg_restore lo pueda leer entero.
const lista = correr(pgRestore, ['--list', dump], 'pg_restore --list')
const entradas = lista.split('\n').filter((l) => /^\d+;/.test(l))
const datos = entradas.filter((l) => l.includes(' TABLE DATA '))
const tablasPublic = datos.filter((l) => l.includes(' TABLE DATA public '))
const bytesDump = statSync(dump).size
if (bytesDump < 10 * 1024 || datos.length === 0) fallar(`La copia parece vacía (${tamano(bytesDump)}, ${datos.length} tablas con datos).`)
resumen.push(
  `base.dump: ${tamano(bytesDump)} · ${entradas.length} objetos · ${datos.length} tablas con datos (${tablasPublic.length} de public)`,
  `esquema.sql: ${tamano(statSync(esquema).size)}`,
  '',
)
console.log(`✓ base.dump ${tamano(bytesDump)}, ${datos.length} tablas con datos`)

// ── 2. Storage ──
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !serviceKey) fallar('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env.local.')
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

async function listarTodo(bucket, prefijo = '') {
  const archivos = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefijo, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw new Error(`${bucket}/${prefijo}: ${error.message}`)
    for (const f of data || []) {
      const ruta = prefijo ? `${prefijo}/${f.name}` : f.name
      if (f.id === null) archivos.push(...(await listarTodo(bucket, ruta)))
      else archivos.push({ bucket, ruta, bytes: Number(f.metadata?.size ?? 0), tipo: f.metadata?.mimetype ?? null, creado: f.created_at, actualizado: f.updated_at })
    }
    if (!data || data.length < 1000) return archivos
  }
}

const { data: buckets, error: errorBuckets } = await admin.storage.listBuckets()
if (errorBuckets) fallar(`No se pudieron listar los buckets: ${errorBuckets.message}`)

const todos = []
for (const b of buckets) {
  const archivos = await listarTodo(b.name)
  todos.push(...archivos)
  const total = archivos.reduce((s, a) => s + a.bytes, 0)
  resumen.push(`Storage ${b.name} (${b.public ? 'público' : 'privado'}): ${archivos.length} archivos, ${tamano(total)}`)
  console.log(`Storage ${b.name}: ${archivos.length} archivos, ${tamano(total)}`)
}
writeFileSync(join(carpeta, 'storage-lista.json'), JSON.stringify({ buckets, archivos: todos }, null, 2))

if (!SIN_ARCHIVOS) {
  let bajados = 0
  const fallados = []
  for (const a of todos) {
    const { data, error } = await admin.storage.from(a.bucket).download(a.ruta)
    if (error || !data) { fallados.push(`${a.bucket}/${a.ruta}: ${error?.message || 'vacío'}`); continue }
    const destino = join(carpeta, 'storage', a.bucket, ...a.ruta.split('/'))
    mkdirSync(dirname(destino), { recursive: true })
    writeFileSync(destino, Buffer.from(await data.arrayBuffer()))
    bajados++
    if (bajados % 50 === 0) console.log(`  ${bajados}/${todos.length} archivos…`)
  }
  resumen.push('', `Archivos descargados: ${bajados} de ${todos.length}`)
  if (fallados.length) resumen.push('No se pudieron descargar:', ...fallados)
  console.log(`✓ ${bajados}/${todos.length} archivos descargados${fallados.length ? ` (${fallados.length} fallaron, ver resumen.txt)` : ''}`)
} else {
  resumen.push('', 'Archivos: no se descargaron (--sin-archivos).')
}

writeFileSync(join(carpeta, 'resumen.txt'), resumen.join('\n') + '\n')
console.log(`\n✓ Listo. Resumen en ${join(carpeta, 'resumen.txt')}`)
