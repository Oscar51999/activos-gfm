import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Lock, ShieldCheck, Plus, Search, Eye, Download, Pencil, Trash2, FileText, History, Upload, Clock, Folder, FolderLock, FolderOpen, FolderPlus, ChevronRight, Settings2, LogOut } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLista } from '../lib/hooks'
import { Encabezado, Cargando, Vacio, Aviso, Modal, Campo } from '../components/ui'

/** Bóveda: escrituras, poderes, actas y demás documentos confidenciales.
 *  Para entrar se vuelve a escribir la contraseña; la base solo abre la bóveda 15 minutos después de escribirla. */

export const TIPOS_BOVEDA: Record<string, string> = {
  escritura: 'Escritura', poder: 'Poder notarial', acta_constitutiva: 'Acta constitutiva', asamblea: 'Acta de asamblea', contrato: 'Contrato',
  titulo_propiedad: 'Título de propiedad', identificacion: 'Identificación de representante', fiscal: 'Documento fiscal', permiso: 'Licencia o permiso', seguro: 'Póliza de seguro', otro: 'Otro',
}
const MINUTOS = 15
type Doc = { id: string; empresa_id: string; tipo: string; titulo: string; numero: string | null; otorgado_por: string | null; otorgado_a: string | null
  fecha_documento: string | null; vence: string | null; inmueble_id: string | null; notas: string | null; archivo_path: string; archivo_nombre: string | null; archivo_tamano: number | null
  carpeta_id?: string | null; created_at: string; empresas?: { nombre: string; nombre_corto: string | null } | null; inmuebles?: { codigo: string; nombre: string } | null }
type Carpeta = { id: string; nombre: string; descripcion: string | null; created_by: string | null; created_at: string }
type Acceso = { id: number; accion: string; titulo: string | null; created_at: string; perfiles: { nombre: string } | null }

const fecha = (d?: string | null) => d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('es-MX', { dateStyle: 'medium' }) : '—'
const peso = (n?: number | null) => n == null ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`

/** Hasta cuándo sigue abierta (según el token): segundos de la última vez que escribió su contraseña + 15 min. */
function abiertaHasta(token?: string | null): number {
  if (!token) return 0
  try {
    const p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    const ts = ((p.amr ?? []) as { method: string; timestamp: number }[]).filter(a => a.method === 'password').map(a => a.timestamp)
    return ts.length ? (Math.max(...ts) + MINUTOS * 60) * 1000 : 0
  } catch { return 0 }
}

export default function Boveda() {
  const { session, perfil, esSuper } = useAuth()
  const puede = !!perfil?.activo && (esSuper || !!perfil?.boveda)
  const [hasta, setHasta] = useState(() => abiertaHasta(session?.access_token))
  const [cerrada, setCerrada] = useState(true)   // también se puede cerrar a mano antes de tiempo
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => { setHasta(abiertaHasta(session?.access_token)) }, [session?.access_token])
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t) }, [])
  const abierta = !cerrada && hasta > ahora

  if (!puede) return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-stone-100 text-stone-500"><Lock size={28} /></div>
      <h1 className="text-xl font-semibold">Bóveda</h1>
      <p className="mt-2 text-sm text-stone-500">No tienes acceso a la bóveda. Solo el administrador principal puede darlo desde Usuarios.</p>
    </div>
  )
  if (!abierta) return <Candado onAbrir={() => { setCerrada(false) }} correo={session?.user.email ?? null} />
  return <Contenido restante={Math.max(0, hasta - ahora)} ahora={ahora} yo={perfil?.id ?? ''} onCerrar={() => { void supabase.rpc('boveda_cerrar_carpetas'); setCerrada(true) }} esSuper={esSuper} />
}

function Candado({ onAbrir, correo }: { onAbrir: () => void; correo: string | null }) {
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [entrando, setEntrando] = useState(false)
  async function entrar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!correo) return setError('No pude confirmar tu sesión. Vuelve a entrar al sistema.')
    if (!clave) return setError('Escribe tu contraseña.')
    setEntrando(true)
    const { error: err } = await supabase.auth.signInWithPassword({ email: correo, password: clave })
    setClave('')
    if (err) { setEntrando(false); return setError('La contraseña no es correcta.') }
    await supabase.rpc('boveda_registrar', { p_accion: 'abrir_boveda' })
    setEntrando(false); onAbrir()
  }
  return (
    <div className="mx-auto max-w-md py-10 sm:py-16">
      <form onSubmit={entrar} className="tarjeta p-6 sm:p-8">
        <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-marca/10 text-marca ring-1 ring-marca/30"><Lock size={28} /></div>
        <h1 className="text-center text-2xl font-semibold">Bóveda</h1>
        <p className="mt-1 text-center text-sm text-stone-500">Escrituras, poderes, actas y documentos confidenciales.</p>
        <p className="mt-4 rounded-xl bg-stone-50 p-3 text-xs text-stone-600 ring-1 ring-stone-200">Por seguridad, escribe de nuevo la contraseña de tu cuenta. La bóveda se queda abierta {MINUTOS} minutos y cada documento que abras queda registrado.</p>
        <label className="mt-4 block"><span className="etiqueta">Contraseña</span>
          <input type="password" autoComplete="current-password" className="campo" value={clave} onChange={e => setClave(e.target.value)} autoFocus /></label>
        {error && <div className="mt-3"><Aviso>{error}</Aviso></div>}
        <button className="btn-primario mt-4 w-full justify-center" disabled={entrando}><ShieldCheck size={16} />{entrando ? 'Verificando…' : 'Abrir bóveda'}</button>
      </form>
    </div>
  )
}

function Contenido({ restante, ahora, yo, onCerrar, esSuper }: { restante: number; ahora: number; yo: string; onCerrar: () => void; esSuper: boolean }) {
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [carpetas, setCarpetas] = useState<Carpeta[]>([])
  const [actual, setActual] = useState<Carpeta | null>(null)
  const [abiertas, setAbiertas] = useState<Record<string, number>>({})   // carpeta → hasta (ms)
  const [pedirClave, setPedirClave] = useState<Carpeta | null>(null)
  const [carpetaModal, setCarpetaModal] = useState<Carpeta | 'nueva' | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [tipo, setTipo] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [editar, setEditar] = useState<Doc | 'nuevo' | null>(null)
  const [borrar, setBorrar] = useState<Doc | null>(null)
  const [ver, setVer] = useState<'docs' | 'bitacora'>('docs')
  const { items: empresas } = useLista('empresas', 'id,nombre,nombre_corto')
  const cargar = useCallback(async () => {
    let qd = supabase.from('boveda_documentos').select('*, empresas(nombre,nombre_corto), inmuebles(codigo,nombre)').order('created_at', { ascending: false })
    qd = actual ? qd.eq('carpeta_id', actual.id) : qd.is('carpeta_id', null)
    const [{ data, error: e }, c] = await Promise.all([qd, supabase.from('boveda_carpetas').select('id,nombre,descripcion,created_by,created_at').order('nombre')])
    if (e) { setError(mensajeError(e)); setDocs([]); return }
    setDocs((data as Doc[]) ?? []); setCarpetas((c.data as Carpeta[]) ?? [])
  }, [actual])
  // al vencer los 15 minutos de la carpeta se sale de ella
  useEffect(() => { if (actual && (abiertas[actual.id] ?? 0) <= ahora) { setActual(null); setDocs(null) } }, [actual, abiertas, ahora])
  function entrarCarpeta(c: Carpeta) { if ((abiertas[c.id] ?? 0) > Date.now()) { setDocs(null); setActual(c) } else setPedirClave(c) }
  useEffect(() => { cargar() }, [cargar])
  // al cerrarse se borra de la memoria lo que se veía
  useEffect(() => () => setDocs(null), [])

  const vis = useMemo(() => (docs ?? []).filter(d => (!tipo || d.tipo === tipo) && (!empresa || d.empresa_id === empresa)
    && (!q || `${d.titulo} ${d.numero ?? ''} ${d.otorgado_por ?? ''} ${d.otorgado_a ?? ''} ${d.notas ?? ''} ${d.inmuebles?.nombre ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [docs, tipo, empresa, q])

  async function abrir(d: Doc, descargar: boolean) {
    setError('')
    const { data, error: e } = await supabase.storage.from('boveda').createSignedUrl(d.archivo_path, 60, descargar ? { download: d.archivo_nombre || true } : undefined)
    if (e || !data) return setError(e ? mensajeError(e) : 'No pude abrir el archivo.')
    await supabase.rpc('boveda_registrar', { p_accion: descargar ? 'descargar' : 'ver', p_documento: d.id })
    window.open(data.signedUrl, '_blank', 'noopener')
  }
  async function confirmarBorrado() {
    if (!borrar) return
    const d = borrar; setBorrar(null)
    const { error: e } = await supabase.from('boveda_documentos').delete().eq('id', d.id)
    if (e) return setError(mensajeError(e))
    await supabase.storage.from('boveda').remove([d.archivo_path])
    cargar()
  }
  const min = Math.floor(restante / 60000), seg = Math.floor(restante / 1000) % 60

  return (
    <div>
      <Encabezado titulo="Bóveda" sub="Documentos confidenciales del grupo"
        acciones={<div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${restante < 120000 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}><Clock size={13} />Se cierra en {min}:{String(seg).padStart(2, '0')}</span>
          <button className="btn-sec" onClick={onCerrar}><Lock size={16} />Cerrar bóveda</button>
          {!actual && <button className="btn-sec" onClick={() => setCarpetaModal('nueva')}><FolderPlus size={16} />Nueva carpeta</button>}
          <button className="btn-primario" onClick={() => setEditar('nuevo')}><Plus size={16} />Agregar documento</button>
        </div>} />
      {esSuper && <div className="mb-4 flex gap-1.5">
        {([['docs', 'Documentos', FileText], ['bitacora', 'Quién entró', History]] as const).map(([k, t, I]) => (
          <button key={k} onClick={() => setVer(k)} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ring-1 ring-inset ${ver === k ? 'bg-marca/15 text-marca ring-marca/40' : 'text-stone-600 ring-stone-200'}`}><I size={14} />{t}</button>))}
      </div>}
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      {ver === 'bitacora' ? <Bitacora /> : <>
        {actual ? (() => { const r = Math.max(0, (abiertas[actual.id] ?? 0) - ahora)
          return <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-marca/5 p-3 ring-1 ring-marca/30">
            <button className="text-sm text-stone-500 hover:text-marca" onClick={() => { setDocs(null); setActual(null) }}>Bóveda</button><ChevronRight size={14} className="text-stone-400" />
            <span className="flex min-w-0 items-center gap-1.5 font-semibold"><FolderOpen size={17} className="shrink-0 text-marca" /><span className="truncate">{actual.nombre}</span></span>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs text-emerald-700">Abierta {Math.floor(r / 60000)}:{String(Math.floor(r / 1000) % 60).padStart(2, '0')}</span>
            <span className="flex-1" />
            {(esSuper || actual.created_by === yo) && <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => setCarpetaModal(actual)}><Settings2 size={14} />Carpeta</button>}
            <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => { setDocs(null); setActual(null) }}><LogOut size={14} />Salir de la carpeta</button>
            {actual.descripcion && <p className="w-full text-xs text-stone-500">{actual.descripcion}</p>}
          </div> })()
        : carpetas.length > 0 && <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {carpetas.map(c => { const ab = (abiertas[c.id] ?? 0) > ahora
            return <button key={c.id} onClick={() => entrarCarpeta(c)} className="tarjeta flex min-w-0 items-center gap-3 p-3 text-left transition hover:border-marca/60">
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${ab ? 'bg-emerald-50 text-emerald-700' : 'bg-marca/10 text-marca'}`}>{ab ? <FolderOpen size={20} /> : <FolderLock size={20} />}</span>
              <span className="min-w-0"><span className="block truncate font-medium">{c.nombre}</span><span className="block truncate text-[11px] text-stone-500">{ab ? 'Abierta' : 'Con contraseña'}{c.descripcion ? ` · ${c.descripcion}` : ''}</span></span>
            </button> })}
        </div>}
        <div className="mb-4 flex flex-wrap gap-2">
          <label className="relative min-w-0 flex-1 sm:max-w-xs"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input className="campo !pl-9" placeholder="Buscar título, número, notario…" value={q} onChange={e => setQ(e.target.value)} /></label>
          <select className="campo !w-auto" value={tipo} onChange={e => setTipo(e.target.value)} aria-label="Tipo"><option value="">Todos los tipos</option>{Object.entries(TIPOS_BOVEDA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
          <select className="campo !w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{empresas.map(e => <option key={e.id} value={e.id}>{(e.nombre_corto as string) || e.nombre}</option>)}</select>
        </div>
        {!actual && carpetas.length > 0 && <p className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-500"><Folder size={13} />Documentos sueltos</p>}
        {docs === null ? <Cargando /> : !vis.length ? <Vacio titulo={docs.length ? 'Nada coincide con el filtro' : actual ? 'La carpeta está vacía' : carpetas.length ? 'No hay documentos sueltos' : 'La bóveda está vacía'} texto={docs.length ? undefined : 'Agrega escrituras, poderes, actas constitutivas y demás documentos confidenciales.'} accion={!docs.length ? <button className="btn-primario" onClick={() => setEditar('nuevo')}><Plus size={16} />Agregar documento</button> : undefined} />
          : <div className="tarjeta overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wider text-stone-500">
                <th className="px-4 py-2.5">Documento</th><th className="px-4 py-2.5">Empresa</th><th className="px-4 py-2.5">Número</th><th className="px-4 py-2.5">Fecha</th><th className="px-4 py-2.5">Vence</th><th className="px-4 py-2.5" /></tr></thead>
              <tbody>{vis.map(d => {
                const vencido = d.vence && d.vence < new Date().toISOString().slice(0, 10)
                return <tr key={d.id} className="border-b border-stone-100 align-top last:border-0">
                  <td className="px-4 py-2.5"><p className="font-medium">{d.titulo}</p>
                    <p className="text-xs text-stone-500">{[TIPOS_BOVEDA[d.tipo], d.otorgado_por && `Ante: ${d.otorgado_por}`, d.otorgado_a && `A favor de: ${d.otorgado_a}`, d.inmuebles && `${d.inmuebles.codigo} · ${d.inmuebles.nombre}`].filter(Boolean).join(' · ')}</p></td>
                  <td className="px-4 py-2.5 text-stone-600">{d.empresas?.nombre_corto || d.empresas?.nombre}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{d.numero ?? '—'}</td>
                  <td className="cifra px-4 py-2.5 text-stone-600">{fecha(d.fecha_documento)}</td>
                  <td className="px-4 py-2.5">{d.vence ? <span className={`rounded-full px-2 py-0.5 text-xs ${vencido ? 'bg-red-50 text-red-700' : 'bg-stone-100 text-stone-600'}`}>{fecha(d.vence)}</span> : <span className="text-stone-400">—</span>}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                    <button className="btn-sec !px-2.5 !py-1.5 text-xs" onClick={() => abrir(d, false)} title="Ver"><Eye size={14} />Ver</button>
                    <button className="ml-1 rounded-lg p-1.5 text-stone-500 hover:text-marca" onClick={() => abrir(d, true)} title={`Descargar ${peso(d.archivo_tamano)}`} aria-label="Descargar"><Download size={15} /></button>
                    <button className="rounded-lg p-1.5 text-stone-500 hover:text-marca" onClick={() => setEditar(d)} aria-label="Editar"><Pencil size={15} /></button>
                    {esSuper && <button className="rounded-lg p-1.5 text-stone-500 hover:text-red-700" onClick={() => setBorrar(d)} aria-label="Borrar"><Trash2 size={15} /></button>}
                  </td>
                </tr> })}</tbody>
            </table>
          </div>}
      </>}
      {editar && <DocModal doc={editar === 'nuevo' ? null : editar} carpetaInicial={actual?.id ?? ''} carpetas={carpetas.filter(c => (abiertas[c.id] ?? 0) > ahora)} onCerrar={() => setEditar(null)} onListo={() => { setEditar(null); cargar() }} />}
      {pedirClave && <AbrirCarpeta carpeta={pedirClave} onCerrar={() => setPedirClave(null)} onAbierta={h => { const c = pedirClave; setPedirClave(null); setAbiertas(a => ({ ...a, [c.id]: h })); setDocs(null); setActual(c) }} />}
      {carpetaModal && <CarpetaModal carpeta={carpetaModal === 'nueva' ? null : carpetaModal} esSuper={esSuper}
        onCerrar={() => setCarpetaModal(null)}
        onListo={(id, nombre, borrada) => { setCarpetaModal(null)
          if (borrada) { setActual(null); setDocs(null) }
          else if (carpetaModal === 'nueva' && id) { setAbiertas(a => ({ ...a, [id]: Date.now() + MINUTOS * 60000 })); setDocs(null); setActual({ id, nombre, descripcion: null, created_by: yo, created_at: new Date().toISOString() }) }
          else if (actual && id === actual.id) setActual({ ...actual, nombre })
          cargar() }} />}
      {borrar && <Modal abierto titulo="Borrar documento" onCerrar={() => setBorrar(null)} ancho="max-w-md">
        <p className="text-sm">¿Borrar <b>{borrar.titulo}</b> y su archivo? No se puede deshacer; queda registrado en la bitácora de la bóveda.</p>
        <div className="mt-4 flex justify-end gap-2"><button className="btn-sec" onClick={() => setBorrar(null)}>Cancelar</button><button className="btn-peligro" onClick={confirmarBorrado}><Trash2 size={15} />Sí, borrar</button></div>
      </Modal>}
    </div>
  )
}

function DocModal({ doc, carpetaInicial, carpetas, onCerrar, onListo }: { doc: Doc | null; carpetaInicial: string; carpetas: Carpeta[]; onCerrar: () => void; onListo: () => void }) {
  const { items: empresas } = useLista('empresas', 'id,nombre,nombre_corto')
  const { items: inmuebles } = useLista('inmuebles', 'id,codigo,nombre,empresa_id', 'codigo')
  const [f, setF] = useState({ empresa_id: doc?.empresa_id ?? '', tipo: doc?.tipo ?? 'escritura', titulo: doc?.titulo ?? '', numero: doc?.numero ?? '', otorgado_por: doc?.otorgado_por ?? '',
    otorgado_a: doc?.otorgado_a ?? '', fecha_documento: doc?.fecha_documento ?? '', vence: doc?.vence ?? '', inmueble_id: doc?.inmueble_id ?? '', notas: doc?.notas ?? '', carpeta_id: doc ? doc.carpeta_id ?? '' : carpetaInicial })
  const [archivo, setArchivo] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!f.empresa_id && empresas.length) setF(x => ({ ...x, empresa_id: empresas[0].id })) }, [empresas, f.empresa_id])
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF(x => ({ ...x, [k]: e.target.value }))

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!f.titulo.trim()) return setError('Escribe el título del documento.')
    if (!doc && !archivo) return setError('Adjunta el archivo (PDF o foto).')
    if (archivo && archivo.size > 25 * 1048576) return setError('El archivo pesa más de 25 MB.')
    if (archivo && !/^(application\/pdf|image\/(jpeg|png|webp))$/.test(archivo.type)) return setError('Solo PDF, JPG, PNG o WEBP.')
    setGuardando(true)
    try {
      let arch = doc ? { archivo_path: doc.archivo_path, archivo_nombre: doc.archivo_nombre, archivo_tamano: doc.archivo_tamano } : null
      if (archivo) {
        const ext = (archivo.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '')
        const path = `${f.empresa_id}/${crypto.randomUUID()}.${ext}`
        const up = await supabase.storage.from('boveda').upload(path, archivo, { contentType: archivo.type })
        if (up.error) throw up.error
        arch = { archivo_path: path, archivo_nombre: archivo.name, archivo_tamano: archivo.size }
      }
      const datos = { empresa_id: f.empresa_id, tipo: f.tipo, titulo: f.titulo.trim(), numero: f.numero.trim() || null, otorgado_por: f.otorgado_por.trim() || null, otorgado_a: f.otorgado_a.trim() || null,
        fecha_documento: f.fecha_documento || null, vence: f.vence || null, inmueble_id: f.inmueble_id || null, notas: f.notas.trim() || null, carpeta_id: f.carpeta_id || null, ...arch }
      const r = doc ? await supabase.from('boveda_documentos').update(datos).eq('id', doc.id).select('id').single() : await supabase.from('boveda_documentos').insert(datos).select('id').single()
      if (r.error) throw r.error
      if (doc && archivo && doc.archivo_path !== arch!.archivo_path) await supabase.storage.from('boveda').remove([doc.archivo_path])
      await supabase.rpc('boveda_registrar', { p_accion: doc ? 'editar' : 'subir', p_documento: (r.data as { id: string }).id })
      onListo()
    } catch (x) { setError(mensajeError(x as never)) } finally { setGuardando(false) }
  }

  return (
    <Modal abierto titulo={doc ? 'Editar documento' : 'Agregar a la bóveda'} onCerrar={onCerrar} ancho="max-w-2xl">
      <form onSubmit={guardar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Tipo"><select className="campo" value={f.tipo} onChange={set('tipo')}>{Object.entries(TIPOS_BOVEDA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
          <Campo label="Empresa"><select className="campo" value={f.empresa_id} onChange={set('empresa_id')}>{empresas.map(e => <option key={e.id} value={e.id}>{(e.nombre_corto as string) || e.nombre}</option>)}</select></Campo>
          <Campo label="Título *" className="sm:col-span-2"><input className="campo" value={f.titulo} onChange={set('titulo')} placeholder="Ej. Poder general para actos de administración" /></Campo>
          <Campo label="Número (escritura, instrumento, póliza)"><input className="campo font-mono" value={f.numero} onChange={set('numero')} /></Campo>
          <Campo label="Fecha del documento"><input className="campo" type="date" value={f.fecha_documento} onChange={set('fecha_documento')} /></Campo>
          <Campo label="Ante / otorgado por"><input className="campo" value={f.otorgado_por} onChange={set('otorgado_por')} placeholder="Notario público no. …" /></Campo>
          <Campo label="A favor de"><input className="campo" value={f.otorgado_a} onChange={set('otorgado_a')} placeholder="Apoderado, beneficiario…" /></Campo>
          <Campo label="Vence (si aplica)"><input className="campo" type="date" value={f.vence} onChange={set('vence')} /></Campo>
          <Campo label="Inmueble (opcional)"><select className="campo" value={f.inmueble_id} onChange={set('inmueble_id')}><option value="">—</option>{inmuebles.filter(i => !f.empresa_id || i.empresa_id === f.empresa_id).map(i => <option key={i.id} value={i.id}>{String(i.codigo)} · {i.nombre}</option>)}</select></Campo>
          <Campo label="Carpeta" className="sm:col-span-2"><select className="campo" value={f.carpeta_id} onChange={set('carpeta_id')}><option value="">Sin carpeta (suelto en la bóveda)</option>{carpetas.map(c => <option key={c.id} value={c.id}>{c.nombre} (abierta)</option>)}</select>
            {carpetas.length === 0 && <span className="mt-1 block text-[11px] text-stone-500">Para guardarlo en una carpeta, ábrela primero con su contraseña.</span>}</Campo>
          <Campo label="Notas" className="sm:col-span-2"><textarea className="campo" rows={2} value={f.notas} onChange={set('notas')} placeholder="Dónde está el original, folio del RPP…" /></Campo>
        </div>
        <button type="button" onClick={() => input.current?.click()} className="flex w-full items-center gap-3 rounded-xl border border-dashed border-stone-300 p-4 text-left text-sm hover:border-marca">
          <Upload size={20} className="shrink-0 text-marca" />
          <span className="min-w-0">{archivo ? <b className="block truncate">{archivo.name}</b> : doc ? <span className="block truncate">Archivo actual: {doc.archivo_nombre} · toca para reemplazarlo</span> : <b>Adjuntar archivo</b>}
            <span className="block text-xs text-stone-500">PDF, JPG, PNG o WEBP · hasta 25 MB</span></span>
        </button>
        <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={e => setArchivo(e.target.files?.[0] ?? null)} />
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={guardando}><ShieldCheck size={16} />{guardando ? 'Guardando…' : 'Guardar en la bóveda'}</button></div>
      </form>
    </Modal>
  )
}

const ACCION: Record<string, string> = { abrir_boveda: 'Abrió la bóveda', ver: 'Vio', descargar: 'Descargó', subir: 'Subió', editar: 'Editó', borrar: 'Borró',
  crear_carpeta: 'Creó la carpeta', abrir_carpeta: 'Abrió la carpeta', clave_incorrecta: 'Contraseña de carpeta incorrecta', cambiar_clave: 'Cambió la contraseña de', editar_carpeta: 'Editó la carpeta', borrar_carpeta: 'Borró la carpeta' }
function Bitacora() {
  const [filas, setFilas] = useState<Acceso[] | null>(null)
  useEffect(() => {
    supabase.from('boveda_accesos').select('id,accion,titulo,created_at,perfiles(nombre)').order('created_at', { ascending: false }).limit(300)
      .then(({ data }) => setFilas((data as unknown as Acceso[]) ?? []))
  }, [])
  if (!filas) return <Cargando />
  if (!filas.length) return <Vacio titulo="Sin movimientos todavía" />
  return (
    <div className="tarjeta overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead><tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wider text-stone-500"><th className="px-4 py-2.5">Cuándo</th><th className="px-4 py-2.5">Quién</th><th className="px-4 py-2.5">Qué hizo</th><th className="px-4 py-2.5">Documento</th></tr></thead>
        <tbody>{filas.map(a => <tr key={a.id} className="border-b border-stone-100 last:border-0">
          <td className="cifra whitespace-nowrap px-4 py-2 text-stone-600">{new Date(a.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</td>
          <td className="px-4 py-2">{a.perfiles?.nombre ?? '—'}</td>
          <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs ${a.accion === 'borrar' || a.accion === 'borrar_carpeta' || a.accion === 'clave_incorrecta' ? 'bg-red-50 text-red-700' : a.accion === 'descargar' ? 'bg-amber-50 text-amber-800' : 'bg-stone-100 text-stone-600'}`}>{ACCION[a.accion] ?? a.accion}</span></td>
          <td className="px-4 py-2 text-stone-600">{a.titulo ?? '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
  )
}

function AbrirCarpeta({ carpeta, onCerrar, onAbierta }: { carpeta: Carpeta; onCerrar: () => void; onAbierta: (hastaMs: number) => void }) {
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [abriendo, setAbriendo] = useState(false)
  async function abrir(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!clave) return setError('Escribe la contraseña de la carpeta.')
    setAbriendo(true)
    const { data, error: err } = await supabase.rpc('boveda_abrir_carpeta', { p_carpeta: carpeta.id, p_clave: clave })
    setClave(''); setAbriendo(false)
    if (err) return setError(mensajeError(err))
    if (!data) return setError('La contraseña no es correcta. Después de 5 intentos la carpeta se bloquea 15 minutos.')
    onAbierta(new Date(data as string).getTime())
  }
  return (
    <Modal abierto titulo="Carpeta con contraseña" onCerrar={onCerrar} ancho="max-w-sm">
      <form onSubmit={abrir} className="space-y-4">
        <div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-marca/10 text-marca"><FolderLock size={22} /></span>
          <div className="min-w-0"><p className="truncate font-semibold">{carpeta.nombre}</p>{carpeta.descripcion && <p className="truncate text-xs text-stone-500">{carpeta.descripcion}</p>}</div></div>
        <label className="block"><span className="etiqueta">Contraseña de la carpeta</span><input type="password" autoComplete="off" className="campo" value={clave} onChange={e => setClave(e.target.value)} autoFocus /></label>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={abriendo}><FolderOpen size={16} />{abriendo ? 'Abriendo…' : 'Abrir'}</button></div>
      </form>
    </Modal>
  )
}

function CarpetaModal({ carpeta, esSuper, onCerrar, onListo }: { carpeta: Carpeta | null; esSuper: boolean; onCerrar: () => void; onListo: (id: string | null, nombre: string, borrada?: boolean) => void }) {
  const [f, setF] = useState({ nombre: carpeta?.nombre ?? '', descripcion: carpeta?.descripcion ?? '', actual: '', clave: '', clave2: '' })
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [borrar, setBorrar] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(x => ({ ...x, [k]: e.target.value }))
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!f.nombre.trim()) return setError('Escribe el nombre de la carpeta.')
    if ((!carpeta || f.clave) && f.clave.length < 4) return setError('La contraseña debe tener al menos 4 caracteres.')
    if ((!carpeta || f.clave) && f.clave !== f.clave2) return setError('Las dos contraseñas no coinciden.')
    setGuardando(true)
    const r = carpeta
      ? await supabase.rpc('boveda_editar_carpeta', { p_carpeta: carpeta.id, p_nombre: f.nombre.trim(), p_descripcion: f.descripcion.trim() || null, p_clave_actual: f.actual || null, p_clave_nueva: f.clave || null })
      : await supabase.rpc('boveda_crear_carpeta', { p_nombre: f.nombre.trim(), p_clave: f.clave, p_descripcion: f.descripcion.trim() || null })
    setGuardando(false)
    if (r.error) return setError(mensajeError(r.error))
    onListo(carpeta ? carpeta.id : (r.data as string), f.nombre.trim())
  }
  async function quitar() {
    setError('')
    const { error: e } = await supabase.rpc('boveda_borrar_carpeta', { p_carpeta: carpeta!.id })
    if (e) { setBorrar(false); return setError(mensajeError(e)) }
    onListo(carpeta!.id, carpeta!.nombre, true)
  }
  return (
    <Modal abierto titulo={carpeta ? 'Carpeta' : 'Nueva carpeta con contraseña'} onCerrar={onCerrar} ancho="max-w-md">
      <form onSubmit={guardar} className="space-y-3">
        <Campo label="Nombre *"><input className="campo" value={f.nombre} onChange={set('nombre')} placeholder="Ej. Escrituras Punta Cortez" autoFocus /></Campo>
        <Campo label="Descripción (se ve sin abrirla)"><input className="campo" value={f.descripcion} onChange={set('descripcion')} /></Campo>
        <div className="rounded-xl border border-stone-200 p-3">
          <p className="mb-2 text-sm font-medium">{carpeta ? 'Cambiar contraseña (opcional)' : 'Contraseña de la carpeta *'}</p>
          <div className="grid gap-2">
            {carpeta && !esSuper && <input type="password" autoComplete="off" className="campo" value={f.actual} onChange={set('actual')} placeholder="Contraseña actual" />}
            <input type="password" autoComplete="new-password" className="campo" value={f.clave} onChange={set('clave')} placeholder={carpeta ? 'Contraseña nueva' : 'Mínimo 4 caracteres'} />
            <input type="password" autoComplete="new-password" className="campo" value={f.clave2} onChange={set('clave2')} placeholder="Repite la contraseña" />
          </div>
          <p className="mt-2 text-[11px] text-stone-500">Compártela solo con quien deba ver estos documentos. Si se olvida, el administrador principal puede poner una nueva.</p>
        </div>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {carpeta ? (borrar
            ? <span className="flex items-center gap-2 text-sm"><span className="text-red-700">¿Borrar la carpeta?</span><button type="button" className="btn-peligro !px-3 !py-1.5 text-xs" onClick={quitar}>Sí</button><button type="button" className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => setBorrar(false)}>No</button></span>
            : <button type="button" className="inline-flex items-center gap-1.5 text-sm text-stone-500 hover:text-red-700" onClick={() => setBorrar(true)}><Trash2 size={14} />Borrar carpeta</button>) : <span />}
          <div className="flex gap-2"><button type="button" className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={guardando}><FolderLock size={16} />{guardando ? 'Guardando…' : carpeta ? 'Guardar' : 'Crear carpeta'}</button></div>
        </div>
      </form>
    </Modal>
  )
}
