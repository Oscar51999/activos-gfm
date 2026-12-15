import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, RefreshCw, ExternalLink, Search, Image as Imagen, Trophy, Wrench } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { Encabezado, Cargando, Vacio, Aviso } from '../components/ui'
import { ESTADO_TK, fechaTk } from './Tickets'

export type FallaInm = { id: string; creado: string | null; nombre: string | null; area: string | null; empresa_txt: string | null; inmueble_txt: string | null
  zona: string | null; categoria: string | null; urgencia: string | null; contacto: string | null; descripcion: string | null; estado: string | null; notas: string | null
  causa: string | null; responsable: string | null; compromiso: string | null; costo: number | null; solucion: string | null
  fecha_atendido: string | null; fecha_resuelto: string | null; fecha_cierre: string | null; imagenes: number; inmueble_id: string | null }

export const URL_PANEL_FALLAS = 'https://inmuebles.gfmexico.mx/panel.html'
export const URL_FORM_FALLAS = 'https://inmuebles.gfmexico.mx/'
const abierta = (t: FallaInm) => t.estado === 'pendiente' || t.estado === 'en_proceso' || !t.estado
const pesos = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })

/** Fallas reportadas en oficinas, campamentos y departamentos (formulario inmuebles.gfmexico.mx), leídas cada 15 min. Se atienden en su panel. */
export default function FallasInmuebles() {
  const [lista, setLista] = useState<FallaInm[] | null>(null)
  const [f, setF] = useState({ q: '', estado: 'abiertas', inmueble: '' })
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [sinc, setSinc] = useState(false)

  const cargar = () => supabase.from('fallas_inmuebles').select('*').order('creado', { ascending: false, nullsFirst: false }).limit(3000)
    .then(({ data, error }) => { if (error) setMsg({ ok: false, t: mensajeError(error) }); setLista((data as FallaInm[]) ?? []) })
  useEffect(() => { cargar() }, [])

  async function sincronizar() {
    setSinc(true); setMsg(null)
    const { error } = await supabase.rpc('fallas_inm_sincronizar')
    if (!error) { await new Promise(r => setTimeout(r, 6000)); const r2 = await supabase.rpc('fallas_inm_sincronizar'); setMsg(r2.error ? { ok: false, t: mensajeError(r2.error) } : { ok: true, t: 'Reportes actualizados.' }) }
    else setMsg({ ok: false, t: mensajeError(error) })
    await cargar(); setSinc(false)
  }

  const inmuebles = useMemo(() => [...new Set((lista ?? []).map(t => t.inmueble_txt).filter(Boolean) as string[])].sort(), [lista])
  const vis = useMemo(() => (lista ?? []).filter(t =>
    (f.estado === 'abiertas' ? abierta(t) : !f.estado || t.estado === f.estado)
    && (!f.inmueble || t.inmueble_txt === f.inmueble)
    && (!f.q || [t.id, t.nombre, t.descripcion, t.categoria, t.zona, t.inmueble_txt, t.causa, t.responsable].some(x => x?.toLowerCase().includes(f.q.toLowerCase())))), [lista, f])

  const ranking = useMemo(() => {
    const m = new Map<string, { nombre: string; id: string | null; n: number; abiertas: number; costo: number }>()
    for (const t of lista ?? []) {
      const k = t.inmueble_txt || 'Sin inmueble'
      const x = m.get(k) ?? { nombre: k, id: t.inmueble_id, n: 0, abiertas: 0, costo: 0 }
      x.n++; if (abierta(t)) x.abiertas++; x.costo += Number(t.costo ?? 0); m.set(k, x)
    }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 10)
  }, [lista])
  const porCausa = useMemo(() => {
    const m = new Map<string, number>(); for (const t of lista ?? []) m.set(t.causa || 'Sin definir', (m.get(t.causa || 'Sin definir') ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [lista])

  if (!lista) return <Cargando />
  const abiertas = lista.filter(abierta).length
  const criticas = lista.filter(t => abierta(t) && /alta|cr[ií]tica/i.test(t.urgencia ?? '')).length
  const costo = lista.reduce((s, t) => s + Number(t.costo ?? 0), 0)
  const maxCausa = Math.max(1, ...porCausa.map(x => x[1]))

  return (
    <div>
      <Encabezado titulo="Fallas en inmuebles" sub="Reportes de oficinas, campamentos y departamentos hechos en inmuebles.gfmexico.mx. Se actualizan solos cada 15 minutos; se atienden en su panel."
        acciones={<>
          <a className="btn-sec" href={URL_FORM_FALLAS} target="_blank" rel="noreferrer"><ExternalLink size={16} />Reportar falla</a>
          <a className="btn-sec" href={URL_PANEL_FALLAS} target="_blank" rel="noreferrer"><ExternalLink size={16} />Abrir panel</a>
          <button className="btn-primario" onClick={sincronizar} disabled={sinc}><RefreshCw size={16} className={sinc ? 'animate-spin' : ''} />{sinc ? 'Actualizando…' : 'Actualizar ahora'}</button>
        </>} />
      {msg && <div className="mb-4"><Aviso tipo={msg.ok ? 'ok' : 'error'}>{msg.t}</Aviso></div>}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([['Abiertas', abiertas, 'text-amber-700'], ['Altas / críticas abiertas', criticas, criticas ? 'text-red-700' : ''], ['Total', lista.length, ''], ['Costo de reparaciones', pesos(costo), '']] as const).map(([t, v, c]) => (
          <div key={t} className="tarjeta p-4"><p className={`cifra text-3xl font-semibold ${c}`}>{v}</p><p className="text-xs text-stone-500">{t}</p></div>
        ))}
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2 *:min-w-0">
        <section className="tarjeta p-5">
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><Trophy size={17} className="text-marca" />Inmuebles con más fallas</h2>
          {ranking.length === 0 ? <p className="text-sm text-stone-500">Todavía no hay reportes.</p> : (
            <ol className="space-y-1.5">{ranking.map((r, i) => (
              <li key={r.nombre} className="flex items-center gap-3 text-sm">
                <span className="cifra w-5 text-right text-stone-400">{i + 1}</span>
                {r.id ? <Link to={`/inmuebles/${r.id}`} className="min-w-0 flex-1 truncate hover:text-marca">{r.nombre}</Link> : <span className="min-w-0 flex-1 truncate">{r.nombre}</span>}
                <span className="cifra font-semibold">{r.n}</span>{r.abiertas > 0 && <span className="rounded-full bg-amber-50 px-2 text-[11px] text-amber-800">{r.abiertas} abierta(s)</span>}
              </li>))}</ol>
          )}
        </section>
        <section className="tarjeta p-5">
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><Wrench size={17} className="text-marca" />Causas</h2>
          <ul className="space-y-2">{porCausa.slice(0, 8).map(([c, n]) => (
            <li key={c} className="text-sm"><div className="flex justify-between"><span className="truncate">{c}</span><span className="cifra">{n}</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-stone-100"><div className="h-full rounded-full bg-marca" style={{ width: `${(n / maxCausa) * 100}%` }} /></div></li>))}</ul>
        </section>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1 sm:max-w-xs"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input className="campo !pl-9" placeholder="Folio, inmueble, falla, causa…" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} /></label>
        <select className="campo !w-auto" value={f.estado} onChange={e => setF({ ...f, estado: e.target.value })}>
          <option value="abiertas">Abiertas</option><option value="">Todas</option>{Object.entries(ESTADO_TK).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}
        </select>
        <select className="campo !w-auto" value={f.inmueble} onChange={e => setF({ ...f, inmueble: e.target.value })}>
          <option value="">Todos los inmuebles</option>{inmuebles.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>

      {vis.length === 0 ? <div className="tarjeta"><Vacio titulo="Sin reportes" texto="No hay fallas con estos filtros." /></div> : (
        <div className="tarjeta divide-y divide-stone-100">{vis.map(t => <FilaFalla key={t.id} t={t} />)}</div>
      )}
    </div>
  )
}

function FilaFalla({ t, sinInmueble }: { t: FallaInm; sinInmueble?: boolean }) {
  return (
    <article className="flex flex-col gap-1 p-4">
      <p className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
        <span className="font-mono font-semibold text-tinta">{t.id}</span>{fechaTk(t.creado)}
        <span className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ring-inset ${ESTADO_TK[t.estado ?? '']?.c ?? 'bg-stone-100 ring-stone-200'}`}>{ESTADO_TK[t.estado ?? '']?.t ?? t.estado}</span>
        {t.urgencia && <span className={/alta|cr[ií]tica/i.test(t.urgencia) ? 'font-medium text-red-600' : ''}>Urgencia {t.urgencia}</span>}
        {t.imagenes > 0 && <span className="inline-flex items-center gap-1"><Imagen size={12} />{t.imagenes}</span>}
      </p>
      {!sinInmueble && <p className="flex items-center gap-1.5 text-sm font-semibold"><Building2 size={14} className="text-marca" />
        {t.inmueble_id ? <Link to={`/inmuebles/${t.inmueble_id}`} className="hover:text-marca">{t.inmueble_txt}</Link> : t.inmueble_txt}{t.zona && <span className="font-normal text-stone-500">· {t.zona}</span>}</p>}
      <p className="text-sm"><b>{t.categoria ?? 'Falla'}</b> · {t.descripcion}</p>
      {(t.causa || t.responsable || t.solucion || t.costo) && <p className="text-xs text-stone-600">
        {[t.causa && `Causa: ${t.causa}`, t.responsable && `Atiende: ${t.responsable}`, t.compromiso && `Compromiso: ${fechaTk(t.compromiso)}`, t.costo ? `Costo: ${pesos(Number(t.costo))}` : null, t.solucion && `Solución: ${t.solucion}`].filter(Boolean).join(' · ')}</p>}
      <p className="text-xs text-stone-500">{[t.nombre, t.area, t.empresa_txt, t.contacto].filter(Boolean).join(' · ')}</p>
    </article>
  )
}

/** Fallas de un inmueble, para su ficha. */
export function FallasDeInmueble({ inmuebleId }: { inmuebleId: string }) {
  const [l, setL] = useState<FallaInm[] | null>(null)
  useEffect(() => { supabase.from('fallas_inmuebles').select('*').eq('inmueble_id', inmuebleId).order('creado', { ascending: false }).limit(30).then(({ data }) => setL((data as FallaInm[]) ?? [])) }, [inmuebleId])
  if (!l || l.length === 0) return null
  return (
    <section className="tarjeta p-5">
      <h2 className="mb-1 flex items-center justify-between gap-2 font-semibold"><span className="flex items-center gap-2"><Wrench size={17} className="text-marca" />Fallas reportadas · {l.length}</span>
        <Link to="/fallas-inmuebles" className="text-xs font-normal text-marca hover:underline">Ver todas</Link></h2>
      <div className="divide-y divide-stone-100">{l.map(t => <FilaFalla key={t.id} t={t} sinInmueble />)}</div>
    </section>
  )
}
