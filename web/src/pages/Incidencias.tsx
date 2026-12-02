import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarOff, RefreshCw, ExternalLink, Search, Check, X, Loader2, Clock3, CircleAlert, Paperclip, UserRound } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Encabezado, Cargando, Vacio, Aviso, Modal, Campo } from '../components/ui'
import type { Decision } from '../lib/compras'

export type Incidencia = {
  folio: string; estado: string; fecha_registro: string | null; fecha_solicitud: string | null
  empresa_txt: string | null; empresa_id: string | null; empleado_id: string | null; nombre: string | null; puesto: string | null; area: string | null; jefe_nombre: string | null
  total_dias_horas: string | null; fecha_inicio: string | null; hora_inicio: string | null; fecha_fin: string | null; hora_fin: string | null; fecha_reincorporacion: string | null
  categoria: string | null; tipo: string | null; especificar: string | null; vac_dias: string | null; motivo: string | null; justificacion: string | null
  jefe_decision: string | null; jefe_fecha: string | null; jefe_comentario: string | null
  rh_usuario: string | null; rh_fecha: string | null; rh_comentario: string | null; notas_rh: string | null
  adjuntos: number; historial: { fecha?: string; evento?: string; por?: string }[]; sincronizado_at: string
}

export const URL_PANEL_RH = 'https://incidencias.gfmexico.mx/panel.html'
const amb = 'bg-amber-50 text-amber-800 ring-amber-200', ver = 'bg-emerald-50 text-emerald-700 ring-emerald-200', roj = 'bg-red-50 text-red-700 ring-red-200', gri = 'bg-stone-100 text-stone-600 ring-stone-200', azu = 'bg-sky-50 text-sky-700 ring-sky-200'
export const ESTADO_INC: Record<string, { t: string; c: string }> = {
  pendiente_jefe: { t: 'Con el jefe', c: azu }, autorizada_jefe: { t: 'Autorizada · falta RH', c: amb }, rechazada_jefe: { t: 'Rechazada por el jefe', c: roj },
  registrada: { t: 'Registrada por RH', c: ver }, cancelada: { t: 'Cancelada', c: gri },
}
export const Chip = ({ e }: { e?: { t: string; c: string } }) => e ? <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${e.c}`}>{e.t}</span> : null
const f = (s: string | null | undefined) => {
  if (!s) return '—'
  const d = new Date(s.length === 10 ? s + 'T12:00:00' : s)
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' })
}
export const periodo = (i: Incidencia) => {
  const a = f(i.fecha_inicio) + (i.hora_inicio ? ` ${i.hora_inicio}` : ''), b = f(i.fecha_fin) + (i.hora_fin ? ` ${i.hora_fin}` : '')
  return i.fecha_fin && i.fecha_fin !== i.fecha_inicio ? `${a} → ${b}` : a
}
const mes = (s: string | null) => s ? s.slice(0, 7) : ''

/** Incidencias de RH (permisos, vacaciones, faltas…) leídas de su app. Se registran aquí o en el panel de RH, da igual. */
export default function Incidencias() {
  const { compras } = useAuth()
  const puede = compras('rh_registrar')
  const [lista, setLista] = useState<Incidencia[] | null>(null)
  const [decs, setDecs] = useState<Decision[]>([])
  const [q, setQ] = useState(''); const [estado, setEstado] = useState('abiertas'); const [m, setM] = useState('')
  const [ver, setVer] = useState<Incidencia | null>(null)
  const [sinc, setSinc] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)

  const cargar = useCallback(async () => {
    const [a, d] = await Promise.all([
      supabase.from('rh_incidencias').select('*').order('fecha_registro', { ascending: false, nullsFirst: false }).limit(5000),
      supabase.from('compras_decisiones').select('*').eq('sistema', 'incidencia').order('created_at', { ascending: false }).limit(300),
    ])
    if (a.error) setMsg({ ok: false, t: mensajeError(a.error) })
    setLista((a.data as Incidencia[]) ?? []); setDecs((d.data as Decision[]) ?? [])
  }, [])
  useEffect(() => { void cargar() }, [cargar])

  async function sincronizar() {
    setSinc(true); setMsg(null)
    const r1 = await supabase.rpc('compras_sincronizar')
    if (r1.error) { setMsg({ ok: false, t: mensajeError(r1.error) }); setSinc(false); return }
    await new Promise(r => setTimeout(r, 9000))
    const r2 = await supabase.rpc('compras_sincronizar')
    setMsg(r2.error ? { ok: false, t: mensajeError(r2.error) } : { ok: true, t: 'Incidencias actualizadas desde la app de RH.' })
    await cargar(); setSinc(false)
  }

  const meses = useMemo(() => [...new Set((lista ?? []).map(i => mes(i.fecha_inicio)).filter(Boolean))].sort().reverse(), [lista])
  const vis = useMemo(() => (lista ?? []).filter(i => (estado === 'abiertas' ? ['pendiente_jefe', 'autorizada_jefe'].includes(i.estado) : !estado || i.estado === estado)
    && (!m || mes(i.fecha_inicio) === m)
    && (!q || [i.folio, i.nombre, i.puesto, i.area, i.tipo, i.categoria, i.motivo, i.empresa_txt, i.jefe_nombre].some(x => x?.toLowerCase().includes(q.toLowerCase())))), [lista, estado, m, q])

  if (!lista) return <Cargando />
  const porRegistrar = lista.filter(i => i.estado === 'autorizada_jefe').length, conJefe = lista.filter(i => i.estado === 'pendiente_jefe').length
  const hoy = new Date().toISOString().slice(0, 10)
  const fueraHoy = lista.filter(i => ['autorizada_jefe', 'registrada'].includes(i.estado) && i.fecha_inicio && i.fecha_inicio <= hoy && (i.fecha_fin ?? i.fecha_inicio) >= hoy)
  const ult = lista.map(x => x.sincronizado_at).sort().pop()

  return (
    <div>
      <Encabezado titulo="Incidencias de RH"
        sub={`Permisos, vacaciones, faltas y demás solicitudes de su app (se leen solas cada 10 minutos; el formulario, la liga del jefe, el panel de RH y los correos siguen igual).${ult ? ` Última lectura: ${new Date(ult).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}.` : ''}`}
        acciones={<>
          <a className="btn-sec" href={URL_PANEL_RH} target="_blank" rel="noreferrer"><ExternalLink size={16} />Panel de RH</a>
          <button className="btn-primario" onClick={sincronizar} disabled={sinc}><RefreshCw size={16} className={sinc ? 'animate-spin' : ''} />{sinc ? 'Actualizando…' : 'Actualizar ahora'}</button>
        </>} />
      {msg && <div className="mb-4"><Aviso tipo={msg.ok ? 'ok' : 'error'}>{msg.t}</Aviso></div>}

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {[{ k: porRegistrar, t: 'Autorizadas, falta registrar', e: 'autorizada_jefe', c: 'text-amber-700' }, { k: conJefe, t: 'Esperando al jefe', e: 'pendiente_jefe', c: 'text-sky-700' }, { k: fueraHoy.length, t: 'Personas fuera hoy', e: '', c: 'text-tinta' }].map(x => (
          <button key={x.t} onClick={() => x.e ? setEstado(x.e) : setEstado('')} className="tarjeta p-4 text-left transition hover:ring-1 hover:ring-marca/40">
            <span className={`cifra block text-3xl font-semibold ${x.c}`}>{x.k}</span><span className="text-sm text-stone-500">{x.t}</span>
            {!x.e && fueraHoy.length > 0 && <span className="mt-1 block truncate text-xs text-stone-500">{fueraHoy.slice(0, 4).map(i => i.nombre).join(', ')}{fueraHoy.length > 4 ? '…' : ''}</span>}
          </button>))}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" placeholder="Folio, persona, tipo, motivo, jefe…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select className="campo !w-auto" value={estado} onChange={e => setEstado(e.target.value)}><option value="abiertas">Por atender</option><option value="">Todas</option>{Object.entries(ESTADO_INC).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select>
        <select className="campo !w-auto" value={m} onChange={e => setM(e.target.value)}><option value="">Todos los meses</option>{meses.map(x => <option key={x} value={x}>{new Date(x + '-15').toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })}</option>)}</select>
      </div>

      {vis.length === 0 ? <Vacio titulo={lista.length ? 'Nada con esos filtros' : 'Todavía no hay incidencias leídas'} texto={lista.length ? undefined : 'Toca “Actualizar ahora”.'} /> : (
        <div className="tarjeta overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wide text-stone-500">
              <th className="px-4 py-2.5">Folio</th><th className="px-3">Persona</th><th className="px-3">Tipo</th><th className="px-3">Cuándo</th><th className="px-3">Días / horas</th><th className="px-3">Estado</th></tr></thead>
            <tbody>{vis.slice(0, 600).map(i => { const d = decs.find(x => x.folio === i.folio); return (
              <tr key={i.folio} onClick={() => setVer(i)} className="cursor-pointer border-b border-stone-100 hover:bg-stone-50">
                <td className="px-4 py-2.5 font-mono text-xs font-semibold">{i.folio}</td>
                <td className="max-w-[220px] truncate px-3">{i.nombre}<span className="block truncate text-xs text-stone-400">{[i.puesto, i.empresa_txt].filter(Boolean).join(' · ')}</span></td>
                <td className="max-w-[200px] truncate px-3">{i.tipo || i.categoria}<span className="block truncate text-xs text-stone-400">{i.categoria !== i.tipo ? i.categoria : ''}</span></td>
                <td className="whitespace-nowrap px-3 text-stone-600">{periodo(i)}</td>
                <td className="px-3 text-stone-600">{i.total_dias_horas || '—'}</td>
                <td className="px-3"><Chip e={ESTADO_INC[i.estado] ?? { t: i.estado, c: gri }} />{d?.estado === 'enviando' && <Clock3 size={13} className="ml-1 inline text-sky-600" />}</td>
              </tr>) })}</tbody>
          </table>
          <p className="px-4 py-2.5 text-xs text-stone-500">{vis.length} incidencia(s){vis.length > 600 ? ' · se muestran 600' : ''}</p>
        </div>
      )}
      {ver && <DetalleIncidencia i={ver} decs={decs.filter(x => x.folio === ver.folio)} puede={puede} onCerrar={() => setVer(null)} onCambio={async () => { await cargar(); setVer(null) }} />}
    </div>
  )
}

function Dato({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-[11px] uppercase tracking-wide text-stone-400">{k}</dt><dd className="text-sm">{v || '—'}</dd></div>
}

export function DetalleIncidencia({ i, decs, puede, onCerrar, onCambio }: { i: Incidencia; decs: Decision[]; puede: boolean; onCerrar: () => void; onCambio: () => Promise<void> }) {
  const [com, setCom] = useState(''); const [env, setEnv] = useState<string | null>(null); const [err, setErr] = useState('')
  const ultima = decs[0]
  const enCamino = ultima?.estado === 'enviando' && Date.now() - new Date(ultima.created_at).getTime() < 10 * 60_000
  async function mandar(v: 'registrar' | 'cancelar') {
    setErr('')
    if (v === 'cancelar' && !com.trim()) { setErr('Escribe el motivo: le llega al colaborador.'); return }
    setEnv(v)
    const { error } = await supabase.rpc('compras_decidir', { p_sistema: 'incidencia', p_folio: i.folio, p_decision: v, p_comentario: com.trim() || null })
    if (error) { setErr(mensajeError(error)); setEnv(null); return }
    await new Promise(r => setTimeout(r, 7000)); await supabase.rpc('compras_sincronizar')
    setEnv(null); await onCambio()
  }
  return (
    <Modal abierto titulo={`Incidencia ${i.folio}`} onCerrar={onCerrar} ancho="max-w-3xl">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2"><Chip e={ESTADO_INC[i.estado]} /><span className="text-sm text-stone-500">{i.empresa_txt}</span>
          {i.empleado_id && <Link to={`/empleados/${i.empleado_id}`} className="ml-auto inline-flex items-center gap-1 text-sm text-marca hover:underline"><UserRound size={14} />Ver su ficha</Link>}</div>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Dato k="Persona" v={i.nombre} /><Dato k="Puesto" v={i.puesto} /><Dato k="Área" v={i.area} />
          <Dato k="Tipo" v={[i.categoria, i.tipo, i.especificar].filter(Boolean).join(' · ')} /><Dato k="Cuándo" v={periodo(i)} /><Dato k="Total" v={i.total_dias_horas} />
          <Dato k="Se reincorpora" v={f(i.fecha_reincorporacion)} /><Dato k="Jefe directo" v={i.jefe_nombre} /><Dato k="Solicitada" v={f(i.fecha_registro)} />
        </dl>
        {i.motivo && <p className="text-sm text-stone-600"><b>Motivo:</b> {i.motivo}</p>}
        {i.justificacion && <p className="text-sm text-stone-600"><b>Justificación:</b> {i.justificacion}</p>}
        {i.adjuntos > 0 && <p className="inline-flex items-center gap-1 text-sm text-stone-500"><Paperclip size={14} />{i.adjuntos} archivo(s) de soporte · se descargan desde el panel de RH</p>}
        {i.jefe_decision && <p className="text-sm text-stone-600"><b>Jefe:</b> {i.jefe_decision} {i.jefe_fecha && `· ${f(i.jefe_fecha)}`} {i.jefe_comentario && `· “${i.jefe_comentario}”`}</p>}
        {i.rh_usuario && <p className="text-sm text-stone-600"><b>RH:</b> {i.rh_usuario} {i.rh_fecha && `· ${f(i.rh_fecha)}`} {i.rh_comentario && `· “${i.rh_comentario}”`}</p>}
        {i.historial.length > 0 && (
          <div><p className="mb-2 text-[11px] uppercase tracking-wide text-stone-400">Historial</p>
            <ol className="space-y-1.5 border-l border-stone-200 pl-4 text-sm">{i.historial.map((h, n) => (
              <li key={n} className="relative"><span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-marca" />{h.evento} <span className="text-stone-500">{h.fecha ? new Date(h.fecha).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : ''}{h.por ? ` · ${h.por}` : ''}</span></li>))}</ol>
          </div>)}
        <div className="space-y-2 border-t border-stone-200 pt-4">
          {ultima && <p className={`flex items-center gap-1.5 text-xs ${ultima.estado === 'error' ? 'text-red-700' : ultima.estado === 'hecho' ? 'text-emerald-700' : 'text-sky-700'}`}>
            {ultima.estado === 'error' ? <CircleAlert size={13} /> : ultima.estado === 'hecho' ? <Check size={13} /> : <Clock3 size={13} />}
            Desde el ERP: {ultima.decision} por {ultima.nombre ?? '—'} · {ultima.estado === 'enviando' ? 'en camino a la app' : ultima.estado === 'hecho' ? 'registrado en la app' : `no se pudo: ${ultima.respuesta ?? ''}`}</p>}
          {puede && !enCamino && ['autorizada_jefe', 'pendiente_jefe', 'registrada'].includes(i.estado) && <>
            <Campo label="Comentario (obligatorio para cancelar)"><textarea className="campo" rows={2} value={com} onChange={e => setCom(e.target.value)} /></Campo>
            {err && <Aviso>{err}</Aviso>}
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-sec !border-red-300 !text-red-700" disabled={!!env} onClick={() => mandar('cancelar')}>{env === 'cancelar' ? <Loader2 size={16} className="animate-spin" /> : <X size={16} />}Cancelar solicitud</button>
              {i.estado === 'autorizada_jefe' && <button className="btn-primario" disabled={!!env} onClick={() => mandar('registrar')}>{env === 'registrar' ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}Recibida y registrada</button>}
            </div>
            <p className="text-right text-[11px] text-stone-400">Se guarda en la app de Incidencias y al colaborador le llega el mismo correo que desde el panel de RH.</p>
          </>}
        </div>
      </div>
    </Modal>
  )
}

/** Incidencias de una persona, para su ficha de empleado (solo quien tiene permiso de RH). */
export function IncidenciasEmpleado({ empleadoId }: { empleadoId: string }) {
  const { compras } = useAuth()
  const [l, setL] = useState<Incidencia[] | null>(null)
  const [ver, setVer] = useState<Incidencia | null>(null)
  const permitido = compras('rh_ver') || compras('rh_registrar')
  useEffect(() => { if (permitido) supabase.from('rh_incidencias').select('*').eq('empleado_id', empleadoId).order('fecha_inicio', { ascending: false }).limit(50).then(({ data }) => setL((data as Incidencia[]) ?? [])) }, [empleadoId, permitido])
  if (!permitido || !l || l.length === 0) return null
  return (
    <section className="tarjeta mt-6 p-5">
      <h2 className="mb-3 flex items-center gap-2 font-semibold"><CalendarOff size={17} className="text-marca" />Incidencias de RH <span className="text-sm font-normal text-stone-500">({l.length})</span></h2>
      <ul className="divide-y divide-stone-100">{l.map(i => (
        <li key={i.folio}><button className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2 text-left text-sm hover:text-marca" onClick={() => setVer(i)}>
          <span className="font-mono text-xs">{i.folio}</span><span className="min-w-0 flex-1 truncate">{i.tipo || i.categoria}</span><span className="text-stone-500">{periodo(i)}</span><Chip e={ESTADO_INC[i.estado]} /></button></li>))}</ul>
      {ver && <DetalleIncidencia i={ver} decs={[]} puede={false} onCerrar={() => setVer(null)} onCambio={async () => setVer(null)} />}
    </section>
  )
}
