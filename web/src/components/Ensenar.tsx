import { useEffect, useMemo, useState } from 'react'
import { GraduationCap, Plus, Pencil, Trash2, Check, X, MessageSquareWarning, ThumbsDown, Sparkles, Search, Eye, EyeOff } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { aprendidas, olvidarCache, type Aprendida } from '../lib/conocimiento'
import { GUIA } from '../lib/guia'
import { MODULOS_APP } from '../lib/areas'
import { Modal, Campo, Aviso, Cargando } from './ui'
import { Formato } from './Chat'

const lineas = (s: string) => s.split('\n').map(x => x.trim()).filter(Boolean)
const RUTAS = [...new Map([...GUIA.map(g => [g.ruta.split('?')[0], g.boton] as const), ...MODULOS_APP.flatMap(m => m.rutas.map(r => [r, m.t] as const))]).entries()].sort((a, b) => a[0].localeCompare(b[0]))

/** Enseñarle una respuesta al asistente (o corregir una que ya sabe). */
export function EnsenarModal({ inicial, pregunta, onCerrar, onListo }: { inicial?: Aprendida | null; pregunta?: string; onCerrar: () => void; onListo: () => void }) {
  const [f, setF] = useState({
    titulo: inicial?.titulo ?? (pregunta ? pregunta.replace(/[¿?]/g, '').trim() : ''),
    frases: inicial ? inicial.frases.join('\n') : pregunta ?? '',
    respuesta: inicial?.respuesta ?? '',
    ruta: inicial?.ruta ?? '', boton: inicial?.boton ?? '',
    sugerencias: inicial?.sugerencias?.join('\n') ?? '',
  })
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF(x => ({ ...x, [k]: e.target.value }))
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!f.titulo.trim()) return setError('Ponle un título corto.')
    if (!lineas(f.frases).length) return setError('Escribe al menos una forma de preguntar.')
    if (!f.respuesta.trim()) return setError('Escribe la respuesta.')
    setGuardando(true)
    const ruta = f.ruta.trim() ? (f.ruta.trim().startsWith('/') ? f.ruta.trim() : '/' + f.ruta.trim()) : null
    const datos = { titulo: f.titulo.trim(), frases: lineas(f.frases), respuesta: f.respuesta.trim(), ruta, boton: ruta ? f.boton.trim() || 'Ir' : null, sugerencias: lineas(f.sugerencias).slice(0, 4) }
    const r = inicial ? await supabase.from('asistente_conocimiento').update(datos).eq('id', inicial.id) : await supabase.from('asistente_conocimiento').insert(datos)
    if (r.error) { setGuardando(false); return setError(mensajeError(r.error)) }
    if (pregunta) await supabase.from('asistente_preguntas').update({ atendida: true }).eq('pregunta', pregunta).eq('atendida', false)
    olvidarCache(); setGuardando(false); onListo()
  }
  return (
    <Modal abierto titulo={inicial ? 'Corregir lo que sabe' : 'Enséñale al asistente'} onCerrar={onCerrar} ancho="max-w-3xl">
      <form onSubmit={guardar} className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <Campo label="Título *"><input className="campo" value={f.titulo} onChange={set('titulo')} placeholder="Ej. Horario de la Oficina Durango" /></Campo>
          <Campo label="Formas de preguntar * (una por renglón)"><textarea className="campo" rows={4} value={f.frases} onChange={set('frases')} placeholder={'¿A qué hora abre la oficina?\nhorario durango\n¿hasta qué hora trabajan?'} />
            <span className="mt-1 block text-[11px] text-stone-500">Entre más formas pongas, mejor la encuentra. No importan acentos ni mayúsculas, y entiende palabras parecidas (abre / abrir).</span></Campo>
          <Campo label="Respuesta *"><textarea className="campo" rows={6} value={f.respuesta} onChange={set('respuesta')} placeholder={'La Oficina Durango abre de **8:00 a 18:00**.\n- Sábados de 9:00 a 13:00\n- Ver [Inmuebles](#/inmuebles)'} />
            <span className="mt-1 block text-[11px] text-stone-500">**negritas** · renglones con "- " son lista · "1. " lista numerada · [texto](#/pantalla) es liga</span></Campo>
          <div className="grid grid-cols-2 gap-2">
            <Campo label="Botón lleva a (opcional)"><input className="campo" list="rutas-asistente" value={f.ruta} onChange={set('ruta')} placeholder="/inmuebles" /></Campo>
            <Campo label="Texto del botón"><input className="campo" value={f.boton} onChange={set('boton')} placeholder="Ir a Inmuebles" /></Campo>
          </div>
          <datalist id="rutas-asistente">{RUTAS.map(([r, t]) => <option key={r} value={r}>{t}</option>)}</datalist>
          <Campo label="Preguntas para seguir (opcional, una por renglón)"><textarea className="campo" rows={2} value={f.sugerencias} onChange={set('sugerencias')} placeholder="¿Dónde queda la Oficina Durango?" /></Campo>
        </div>
        <div className="flex min-w-0 flex-col">
          <p className="etiqueta">Así se verá</p>
          <div className="flex-1 rounded-2xl bg-stone-50 p-3 text-sm text-stone-600 ring-1 ring-stone-200">
            <p className="mb-2 ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-marca/15 px-3 py-1.5 text-tinta">{lineas(f.frases)[0] || 'Pregunta…'}</p>
            <div className="rounded-2xl rounded-tl-md bg-panel px-3 py-2 ring-1 ring-stone-200">
              {f.respuesta.trim() ? <Formato texto={f.respuesta} /> : <p className="text-stone-400">Aquí aparece la respuesta.</p>}
              {f.ruta.trim() && <span className="mt-2 inline-flex rounded-lg bg-marca px-3 py-1.5 text-xs font-semibold text-[#120D04]">{f.boton.trim() || 'Ir'} →</span>}
              {lineas(f.sugerencias).length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{lineas(f.sugerencias).slice(0, 4).map(s => <span key={s} className="rounded-full border border-marca/40 px-2.5 py-0.5 text-xs">{s}</span>)}</div>}
            </div>
          </div>
          {error && <div className="mt-3"><Aviso>{error}</Aviso></div>}
          <div className="mt-3 flex justify-end gap-2"><button type="button" className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={guardando}><GraduationCap size={16} />{guardando ? 'Guardando…' : inicial ? 'Guardar cambios' : 'Enseñar'}</button></div>
        </div>
      </form>
    </Modal>
  )
}

type Pend = { id: number; pregunta: string; tema: string | null; util: boolean | null; created_at: string; perfiles: { nombre: string } | null }

/** Panel del administrador: lo que el asistente no supo, lo que no gustó y todo lo que ya aprendió. */
export function PanelEnsenar() {
  const [lista, setLista] = useState<Aprendida[] | null>(null)
  const [pend, setPend] = useState<Pend[]>([])
  const [editar, setEditar] = useState<{ a?: Aprendida | null; pregunta?: string } | null>(null)
  const [borrar, setBorrar] = useState<Aprendida | null>(null)
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [stats, setStats] = useState({ total: 0, sin: 0, mal: 0 })
  async function cargar() {
    const [a, p, t] = await Promise.all([
      aprendidas(true),
      supabase.from('asistente_preguntas').select('id,pregunta,tema,util,created_at,perfiles(nombre)').eq('atendida', false).or('tema.eq.sin_respuesta,util.eq.false').order('created_at', { ascending: false }).limit(200),
      supabase.from('asistente_preguntas').select('tema,util').gte('created_at', new Date(Date.now() - 30 * 864e5).toISOString()).limit(10000),
    ])
    setLista(a); setPend((p.data as unknown as Pend[]) ?? [])
    const ts = (t.data ?? []) as { tema: string | null; util: boolean | null }[]
    setStats({ total: ts.length, sin: ts.filter(x => x.tema === 'sin_respuesta').length, mal: ts.filter(x => x.util === false).length })
  }
  useEffect(() => { cargar() }, [])
  // las preguntas repetidas se agrupan: primero lo que más se pregunta
  const grupos = useMemo(() => {
    const g = new Map<string, { texto: string; n: number; ids: number[]; mal: boolean; quien: string; fecha: string }>()
    for (const p of pend) { const k = p.pregunta.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f¿?¡!.,]/g, '').trim()
      const x = g.get(k) ?? { texto: p.pregunta, n: 0, ids: [], mal: false, quien: p.perfiles?.nombre ?? '', fecha: p.created_at }
      x.n++; x.ids.push(p.id); x.mal ||= p.util === false; g.set(k, x) }
    return [...g.values()].sort((a, b) => b.n - a.n)
  }, [pend])
  async function descartar(ids: number[]) { await supabase.from('asistente_preguntas').update({ atendida: true }).in('id', ids); cargar() }
  async function alternar(a: Aprendida) { const { error: e } = await supabase.from('asistente_conocimiento').update({ activo: !a.activo }).eq('id', a.id); if (e) setError(mensajeError(e)); olvidarCache(); cargar() }
  async function quitar() { if (!borrar) return; const { error: e } = await supabase.from('asistente_conocimiento').delete().eq('id', borrar.id); setBorrar(null); if (e) setError(mensajeError(e)); olvidarCache(); cargar() }
  const vis = (lista ?? []).filter(a => !q || `${a.titulo} ${a.frases.join(' ')} ${a.respuesta}`.toLowerCase().includes(q.toLowerCase()))
  if (!lista) return <Cargando />
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([['Respuestas que sabe', lista.filter(a => a.activo).length, 'text-marca'], ['Preguntas (30 días)', stats.total, 'text-tinta'], ['No supo contestar', stats.sin, 'text-amber-700'], ['No gustaron', stats.mal, 'text-red-700']] as const).map(([t, v, c]) => (
          <div key={t} className="tarjeta p-4"><p className={`cifra text-2xl font-semibold ${c}`}>{v}</p><p className="text-xs text-stone-500">{t}</p></div>))}
      </div>
      {error && <Aviso>{error}</Aviso>}

      <section>
        <div className="mb-2 flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><MessageSquareWarning size={17} className="text-amber-600" />Por enseñarle</h2>
          <button className="btn-primario !py-1.5 text-sm" onClick={() => setEditar({})}><Plus size={15} />Enseñar algo nuevo</button></div>
        {!grupos.length ? <p className="tarjeta p-4 text-sm text-stone-500">Nada pendiente: todo lo que han preguntado tuvo respuesta. Puedes enseñarle cosas nuevas cuando quieras.</p>
          : <div className="tarjeta divide-y divide-stone-100">{grupos.slice(0, 40).map(g => (
            <div key={g.ids[0]} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1"><p className="text-sm font-medium">{g.texto}</p>
                <p className="text-[11px] text-stone-500">{g.n > 1 ? `${g.n} veces · ` : ''}{g.mal ? <span className="text-red-700"><ThumbsDown size={10} className="inline" /> no gustó la respuesta · </span> : 'no supo contestar · '}{g.quien} · {new Date(g.fecha).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</p></div>
              <button className="btn-primario !px-3 !py-1.5 text-xs" onClick={() => setEditar({ pregunta: g.texto })}><GraduationCap size={14} />Enseñar</button>
              <button className="rounded-lg p-1.5 text-stone-400 hover:text-red-700" title="Descartar" aria-label="Descartar" onClick={() => descartar(g.ids)}><X size={15} /></button>
            </div>))}</div>}
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><Sparkles size={17} className="text-marca" />Lo que ya aprendió · {lista.length}</h2>
          <label className="relative w-full sm:w-64"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !py-1.5 !pl-9 text-sm" placeholder="Buscar…" value={q} onChange={e => setQ(e.target.value)} /></label></div>
        {!vis.length ? <p className="tarjeta p-4 text-sm text-stone-500">{lista.length ? 'Nada coincide.' : 'Todavía no le has enseñado nada. Empieza con lo que más te preguntan: horarios, teléfonos, políticas, a quién acudir para cada cosa…'}</p>
          : <div className="grid gap-3 md:grid-cols-2">{vis.map(a => (
            <div key={a.id} className={`tarjeta p-4 ${a.activo ? '' : 'opacity-60'}`}>
              <div className="flex items-start gap-2"><p className="min-w-0 flex-1 font-medium">{a.titulo}</p>
                <span className="cifra shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-500" title="Veces que la ha usado">{a.usos} usos</span></div>
              <p className="mt-1 line-clamp-2 text-xs text-stone-500">{a.frases.join(' · ')}</p>
              <div className="mt-2 line-clamp-3 text-sm text-stone-600"><Formato texto={a.respuesta} /></div>
              <div className="mt-3 flex items-center gap-1">
                <button className="btn-sec !px-3 !py-1 text-xs" onClick={() => setEditar({ a })}><Pencil size={13} />Corregir</button>
                <button className="rounded-lg p-1.5 text-stone-500 hover:text-tinta" onClick={() => alternar(a)} title={a.activo ? 'Pausar' : 'Activar'} aria-label={a.activo ? 'Pausar' : 'Activar'}>{a.activo ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                <span className="flex-1" />
                <button className="rounded-lg p-1.5 text-stone-400 hover:text-red-700" onClick={() => setBorrar(a)} aria-label="Borrar"><Trash2 size={15} /></button>
              </div>
            </div>))}</div>}
      </section>

      {editar && <EnsenarModal inicial={editar.a} pregunta={editar.pregunta} onCerrar={() => setEditar(null)} onListo={() => { setEditar(null); cargar() }} />}
      {borrar && <Modal abierto titulo="Olvidar respuesta" onCerrar={() => setBorrar(null)} ancho="max-w-md">
        <p className="text-sm">¿Que el asistente olvide <b>{borrar.titulo}</b>?</p>
        <div className="mt-4 flex justify-end gap-2"><button className="btn-sec" onClick={() => setBorrar(null)}>Cancelar</button><button className="btn-peligro" onClick={quitar}><Check size={15} />Sí, olvidar</button></div>
      </Modal>}
    </div>
  )
}
