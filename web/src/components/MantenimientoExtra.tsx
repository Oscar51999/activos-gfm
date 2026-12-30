import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleDot, Plus, Trash2, AlertTriangle, ChevronLeft, ChevronRight, Star } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Aviso, Modal, Campo, Vacio, Cargando } from './ui'
import { Columnas, BarrasH, Cifra, fmtPesos, type Dato } from './Graficas'
import { fechaCorta } from './Prestamo'

export type Ritmo = { activo_id: string; tipo: 'km' | 'horas'; ultima_lectura: number; ultima_fecha: string; ritmo_dia: number | null; dias_sin_lectura: number }
export const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const DIA = 864e5
const iso = (d: Date) => d.toISOString().slice(0, 10)
const sumarDias = (f: string | Date, n: number) => iso(new Date(new Date(f).getTime() + n * DIA))
export const LECTURA_VIEJA = 14

/* ── Importes: lo que se captura es subtotal (sin IVA); IVA y total se calculan con la tasa ── */
export const TASAS_IVA = [16, 8, 0] as const
export const conIva = (sub: number | null | undefined, tasa = 16) => { const s = Number(sub ?? 0); const iva = Math.round(s * tasa) / 100; return { sub: s, iva, total: s + iva } }
const mx = (x: number) => x.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 })
/** Bloque Subtotal · IVA · Total. */
export function Desglose({ sub, tasa = 16, onTasa, className = '' }: { sub: number | null | undefined; tasa?: number; onTasa?: (t: number) => void; className?: string }) {
  const d = conIva(sub, tasa)
  return (
    <div className={`space-y-0.5 rounded-xl bg-stone-50 px-3 py-2 text-sm ${className}`}>
      <p className="flex justify-between"><span className="text-stone-500">Subtotal</span><span className="cifra">{mx(d.sub)}</span></p>
      <p className="flex items-center justify-between gap-2"><span className="text-stone-500">IVA {onTasa ? <select className="ml-1 rounded border border-stone-200 bg-transparent px-1 text-xs" value={tasa} onChange={e => onTasa(Number(e.target.value))}>{TASAS_IVA.map(t => <option key={t} value={t}>{t}%</option>)}</select> : `${tasa}%`}</span><span className="cifra">{mx(d.iva)}</span></p>
      <p className="flex justify-between border-t border-stone-200 pt-1 font-semibold"><span>Total</span><span className="cifra">{mx(d.total)}</span></p>
    </div>
  )
}

/** Fecha estimada en que se llega al siguiente servicio por km u horas, según el ritmo de uso de los últimos 90 días. */
export function fechaEstimada(restante: number, r?: Ritmo | null): string | null {
  if (!r?.ritmo_dia || r.ritmo_dia <= 0) return null
  const desdeLectura = restante / r.ritmo_dia - r.dias_sin_lectura
  return sumarDias(new Date(), Math.max(0, Math.round(desdeLectura)))
}

export function useRitmos() {
  const [m, setM] = useState<Map<string, Ritmo>>(new Map())
  useEffect(() => { supabase.from('v_ritmo_lecturas').select('*').limit(10000).then(({ data }) => setM(new Map(((data as Ritmo[]) ?? []).map(r => [r.activo_id + '|' + r.tipo, r])))) }, [])
  return m
}

const COLOR_CRIT: Record<string, string> = { alta: 'bg-red-50 text-red-700 ring-red-200', media: 'bg-amber-50 text-amber-800 ring-amber-200', baja: 'bg-stone-100 text-stone-500 ring-stone-200' }
export function Criticidad({ c }: { c?: string | null }) {
  if (!c) return null
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium uppercase ring-1 ring-inset ${COLOR_CRIT[c] ?? ''}`} title="Criticidad del equipo">crít. {c}</span>
}

/* ---------------------------------------------------------------- Plan anual */

export type ProgMin = { plan_id: string; plan: string; disparo: 'dias' | 'km' | 'horas'; intervalo: number; activo_id: string; codigo: string; descripcion: string; marca: string | null; modelo: string | null; numero_economico: string | null; empresa_id: string; empresa: string; fecha_ultimo: string | null; proxima_fecha: string | null; restante: number }
type OTMin = { id: string; folio: string; activo_id: string; plan_id: string | null; tipo: 'preventivo' | 'correctivo'; estatus: string; fecha_fin: string | null; fecha_realizado?: string | null; fecha_programada: string | null; created_at: string; empresa_id: string; costo: number | null; hh_reales: number | null; hh_estimadas: number | null; tecnico_id: string | null; calificacion: number | null; fecha_compromiso: string | null; responsable: string | null }
const SEL_OTMIN = 'id,folio,activo_id,plan_id,tipo,estatus,fecha_fin,fecha_realizado,fecha_programada,created_at,empresa_id,costo,hh_reales,hh_estimadas,tecnico_id,calificacion,fecha_compromiso,responsable'

function useOTsAnio(anio: number) {
  const [ots, setOts] = useState<OTMin[] | null>(null)
  useEffect(() => {
    setOts(null)
    supabase.from('ordenes_trabajo').select(SEL_OTMIN).gte('created_at', `${anio - 1}-07-01`).lt('created_at', `${anio + 1}-01-01`).neq('estatus', 'cancelada').limit(10000)
      .then(({ data }) => setOts((data as OTMin[]) ?? []))
  }, [anio])
  return ots
}
const mesDe = (f: string | null | undefined, anio: number) => f && f.slice(0, 4) === String(anio) ? Number(f.slice(5, 7)) - 1 : -1

/** Meses del año en que toca cada plan: por fecha se proyecta con el intervalo; por km/horas con el ritmo de uso. */
export function proyectar(p: ProgMin, r: Ritmo | undefined, anio: number): number[] {
  let ancla: string | null = null, paso = 0
  if (p.disparo === 'dias') { ancla = p.proxima_fecha; paso = p.intervalo }
  else if (r?.ritmo_dia) { ancla = fechaEstimada(p.restante, r); paso = p.intervalo / r.ritmo_dia }
  if (!ancla || paso < 1) return []
  const meses = new Set<number>()
  const ini = new Date(`${anio}-01-01`).getTime(), fin = new Date(`${anio}-12-31`).getTime()
  let t = new Date(ancla).getTime()
  while (t > ini) t -= paso * DIA
  for (let k = 0; k < 400 && t <= fin; k++, t += paso * DIA) if (t >= ini) meses.add(new Date(t).getUTCMonth())
  return [...meses]
}

export function PlanAnual({ prog, ritmos, q }: { prog: ProgMin[]; ritmos: Map<string, Ritmo>; q: string }) {
  const [anio, setAnio] = useState(new Date().getFullYear())
  const ots = useOTsAnio(anio)
  const mesHoy = new Date().getFullYear() === anio ? new Date().getMonth() : anio < new Date().getFullYear() ? 12 : -1
  const filas = useMemo(() => prog.map(p => {
    const r = ritmos.get(p.activo_id + '|' + p.disparo)
    const prog12 = new Set(proyectar(p, r, anio))
    const hechos = new Set((ots ?? []).filter(o => o.estatus === 'terminada' && o.activo_id === p.activo_id && o.plan_id === p.plan_id).map(o => mesDe(o.fecha_realizado ?? o.fecha_fin, anio)).filter(m => m >= 0))
    return { p, prog12, hechos, sinRitmo: p.disparo !== 'dias' && !r?.ritmo_dia }
  }), [prog, ritmos, ots, anio])
  if (!ots) return <Cargando />
  const t = q.trim().toLowerCase()
  const vis = filas.filter(f => !t || [f.p.codigo, f.p.descripcion, f.p.marca, f.p.modelo, f.p.numero_economico, f.p.plan].some(x => x?.toLowerCase().includes(t)))
  const porMes = MESES.map((_, m) => {
    const programados = filas.filter(f => f.prog12.has(m)).length
    const cumplidos = filas.filter(f => f.prog12.has(m) && (f.hechos.has(m) || f.hechos.has(m - 1) || f.hechos.has(m + 1))).length
    const prev = ots.filter(o => o.tipo === 'preventivo' && o.estatus === 'terminada' && mesDe(o.fecha_realizado ?? o.fecha_fin, anio) === m).length
    const corr = ots.filter(o => o.tipo === 'correctivo' && o.estatus === 'terminada' && mesDe(o.fecha_realizado ?? o.fecha_fin, anio) === m).length
    return { programados, cumplidos, prev, corr }
  })
  const hastaHoy = porMes.filter((_, m) => m < mesHoy)
  const progH = hastaHoy.reduce((s, x) => s + x.programados, 0), cumH = hastaHoy.reduce((s, x) => s + x.cumplidos, 0)
  const prevT = porMes.reduce((s, x) => s + x.prev, 0), corrT = porMes.reduce((s, x) => s + x.corr, 0)
  const pct = (a: number, b: number) => b ? Math.round((a / b) * 100) : null
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1"><button className="btn-sec !px-2 !py-1.5" onClick={() => setAnio(anio - 1)} aria-label="Año anterior"><ChevronLeft size={16} /></button><span className="cifra w-16 text-center text-lg font-semibold">{anio}</span><button className="btn-sec !px-2 !py-1.5" onClick={() => setAnio(anio + 1)} aria-label="Año siguiente"><ChevronRight size={16} /></button></div>
        <p className="text-xs text-stone-500"><span className="mr-3 inline-flex items-center gap-1"><i className="inline-block h-3 w-3 rounded bg-sky-200" />Programado</span><span className="mr-3 inline-flex items-center gap-1"><i className="inline-block h-3 w-3 rounded bg-emerald-500" />Hecho</span><span className="inline-flex items-center gap-1"><i className="inline-block h-3 w-3 rounded bg-red-400" />Se pasó sin hacer</span></p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra titulo="Cumplimiento a la fecha" valor={pct(cumH, progH) != null ? `${pct(cumH, progH)}%` : '—'} nota={`${cumH} de ${progH} servicios programados`} tono={(pct(cumH, progH) ?? 100) >= 85 ? 'verde' : (pct(cumH, progH) ?? 100) >= 60 ? 'ambar' : 'rojo'} />
        <Cifra titulo="Preventivos terminados" valor={String(prevT)} nota={`${pct(prevT, prevT + corrT) ?? 0}% del total`} tono="verde" />
        <Cifra titulo="Correctivos terminados" valor={String(corrT)} nota={`${pct(corrT, prevT + corrT) ?? 0}% del total`} tono={corrT > prevT ? 'rojo' : undefined} />
        <Cifra titulo="Servicios programados en el año" valor={String(porMes.reduce((s, x) => s + x.programados, 0))} nota={`${filas.filter(f => f.sinRitmo).length} planes por km/horas sin lecturas suficientes`} />
      </div>
      <div className="tarjeta overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead><tr className="text-[11px] uppercase tracking-wider text-stone-500"><th className="p-2 text-left">Equipo · plan</th>{MESES.map((m, i) => <th key={m} className={`p-1 text-center ${i === mesHoy ? 'text-marca' : ''}`}>{m}</th>)}</tr></thead>
          <tbody className="divide-y divide-stone-100">
            {vis.slice(0, 400).map(({ p, prog12, hechos, sinRitmo }) => (
              <tr key={p.plan_id + p.activo_id}>
                <td className="max-w-[16rem] p-2"><Link to={`/activos/${p.activo_id}`} className="block truncate font-mono text-[11px] text-marca">{p.codigo}{p.numero_economico ? ` · ${p.numero_economico}` : ''}</Link><p className="truncate text-xs">{[p.marca, p.modelo].filter(Boolean).join(' ') || p.descripcion} · <span className="text-stone-500">{p.plan}</span></p>{sinRitmo && <p className="text-[10px] text-amber-700">Faltan lecturas para proyectar</p>}</td>
                {MESES.map((_, m) => {
                  const pr = prog12.has(m), he = hechos.has(m), tarde = pr && !he && m < mesHoy && !hechos.has(m - 1) && !hechos.has(m + 1)
                  return <td key={m} className="p-1 text-center"><span className={`mx-auto block h-5 w-full max-w-[2.5rem] rounded ${he ? 'bg-emerald-500' : tarde ? 'bg-red-400' : pr ? 'bg-sky-200' : 'bg-stone-50'}`} title={he ? 'Hecho' : tarde ? 'Programado y no se hizo' : pr ? 'Programado' : ''} /></td>
                })}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-stone-200 text-xs">
            <tr><td className="p-2 text-stone-500">Programados</td>{porMes.map((x, m) => <td key={m} className="cifra p-1 text-center">{x.programados || ''}</td>)}</tr>
            <tr><td className="p-2 text-stone-500">Cumplidos</td>{porMes.map((x, m) => <td key={m} className="cifra p-1 text-center text-emerald-700">{x.cumplidos || ''}</td>)}</tr>
            <tr><td className="p-2 font-medium">% cumplimiento</td>{porMes.map((x, m) => { const v = pct(x.cumplidos, x.programados); return <td key={m} className={`cifra p-1 text-center font-semibold ${m >= mesHoy ? 'text-stone-400' : v == null ? '' : v >= 85 ? 'text-emerald-700' : v >= 60 ? 'text-amber-700' : 'text-red-700'}`}>{v != null ? `${v}%` : ''}</td> })}</tr>
            <tr><td className="p-2 text-stone-500">Preventivo / correctivo</td>{porMes.map((x, m) => <td key={m} className="cifra p-1 text-center text-[11px]">{x.prev + x.corr ? `${x.prev}/${x.corr}` : ''}</td>)}</tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-stone-500">Un servicio cuenta como cumplido si se terminó la orden del plan en ese mes o en el de al lado. Los planes por kilómetro u horas se proyectan con lo que ha avanzado el equipo en los últimos 90 días.</p>
    </div>
  )
}

/* ---------------------------------------------------------------- Llantas */

export type CambioLlanta = { id: string; activo_id: string; empresa_id: string; fecha: string; km: number | null; posicion: string | null; cantidad: number; marca: string | null; medida: string | null; costo: number | null; proveedor: string | null; motivo: string | null; notas: string | null; modelo?: string | null; costo_unitario?: number | null; costo_servicio?: number | null; iva_tasa?: number; iva?: number | null; total?: number | null; garantia_hasta?: string | null }
type Regla = { dias: number; km: number }
export function useReglaLlantas() {
  const [r, setR] = useState<Regla>({ dias: 180, km: 40000 })
  useEffect(() => { supabase.rpc('llantas_regla').then(({ data }) => data && setR(data as Regla)) }, [])
  return r
}
export function estadoLlantas(ult: CambioLlanta | undefined, kmActual: number | null, regla: Regla) {
  if (!ult) return { nivel: 'sin' as const, texto: 'Sin cambios registrados', dias: null as number | null, km: null as number | null }
  const dias = Math.floor((Date.now() - new Date(ult.fecha).getTime()) / DIA)
  const km = ult.km != null && kmActual != null ? Math.max(0, kmActual - ult.km) : null
  const vencida = dias >= regla.dias || (km != null && km >= regla.km)
  const cerca = !vencida && (dias >= regla.dias * 0.85 || (km != null && km >= regla.km * 0.85))
  return { nivel: vencida ? 'revisar' as const : cerca ? 'pronto' as const : 'ok' as const, texto: `${dias} días${km != null ? ` · ${km.toLocaleString('es-MX')} km` : ''} desde el último cambio`, dias, km }
}
const NIVEL = { revisar: 'bg-red-50 text-red-700 ring-red-200', pronto: 'bg-amber-50 text-amber-800 ring-amber-200', ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200', sin: 'bg-stone-100 text-stone-500 ring-stone-200' }
const NIVEL_TXT = { revisar: 'Revisar llantas', pronto: 'Pronto', ok: 'Al día', sin: 'Sin registro' }
const POSICIONES = ['Juego completo', 'Delanteras', 'Traseras', 'Delantera izquierda', 'Delantera derecha', 'Trasera izquierda', 'Trasera derecha', 'Refacción', 'Otra']

export function NuevoCambioLlanta({ activoId, empresaId, kmActual, onCerrar, onListo }: { activoId: string; empresaId: string; kmActual?: number | null; onCerrar: () => void; onListo: () => void }) {
  const [f, setF] = useState({ fecha: iso(new Date()), km: kmActual != null ? String(Math.round(kmActual)) : '', posicion: 'Juego completo', cantidad: '4', marca: '', modelo: '', medida: '', unitario: '', servicio: '', tasa: 16 as number, garantia: '', proveedor: '', motivo: 'Desgaste', notas: '' })
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF(x => ({ ...x, [k]: e.target.value }))
  async function guardar() {
    setError('')
    const { error } = await supabase.from('llantas_cambios').insert({ activo_id: activoId, empresa_id: empresaId, fecha: f.fecha, km: f.km ? Number(f.km) : null, posicion: f.posicion || null, cantidad: Number(f.cantidad) || 1,
      marca: f.marca.trim() || null, modelo: f.modelo.trim() || null, medida: f.medida.trim() || null, costo_unitario: f.unitario ? Number(f.unitario) : null, costo_servicio: f.servicio ? Number(f.servicio) : null, iva_tasa: f.tasa, garantia_hasta: f.garantia || null, proveedor: f.proveedor.trim() || null, motivo: f.motivo || null, notas: f.notas.trim() || null })
    if (error) { setError(mensajeError(error)); return }
    if (f.km && (kmActual == null || Number(f.km) > kmActual)) await supabase.from('lecturas').insert({ activo_id: activoId, empresa_id: empresaId, tipo: 'km', valor: Number(f.km), origen: 'manual', nota: 'Cambio de llantas' })
    onListo()
  }
  return (
    <Modal abierto titulo="Registrar cambio de llantas" onCerrar={onCerrar} ancho="max-w-lg">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Campo label="Fecha"><input type="date" className="campo" value={f.fecha} onChange={set('fecha')} /></Campo>
          <Campo label="Kilometraje"><input type="number" min="0" className="campo cifra" value={f.km} onChange={set('km')} /></Campo>
          <Campo label="Cuáles"><select className="campo" value={f.posicion} onChange={set('posicion')}>{POSICIONES.map(p => <option key={p}>{p}</option>)}</select></Campo>
          <Campo label="Cantidad"><input type="number" min="1" max="30" className="campo cifra" value={f.cantidad} onChange={set('cantidad')} /></Campo>
          <Campo label="Marca"><input className="campo" value={f.marca} onChange={set('marca')} placeholder="Michelin, BFGoodrich…" /></Campo>
          <Campo label="Medida"><input className="campo" value={f.medida} onChange={set('medida')} placeholder="265/70 R16" /></Campo>
          <Campo label="Modelo"><input className="campo" value={f.modelo} onChange={set('modelo')} placeholder="LTX A/T2, Wrangler…" /></Campo>
          <Campo label="Garantía hasta"><input type="date" className="campo" value={f.garantia} onChange={set('garantia')} /></Campo>
          <Campo label="Costo por llanta (sin IVA)"><input type="number" min="0" step="0.01" className="campo cifra" value={f.unitario} onChange={set('unitario')} /></Campo>
          <Campo label="Servicio: montaje, balanceo… (sin IVA)"><input type="number" min="0" step="0.01" className="campo cifra" value={f.servicio} onChange={set('servicio')} /></Campo>
          <Desglose className="col-span-2" sub={(Number(f.cantidad) || 0) * (Number(f.unitario) || 0) + (Number(f.servicio) || 0)} tasa={f.tasa} onTasa={t => setF(x => ({ ...x, tasa: t }))} />
          <Campo label="Dónde se compró"><input className="campo" value={f.proveedor} onChange={set('proveedor')} /></Campo>
        </div>
        <Campo label="Motivo"><select className="campo" value={f.motivo} onChange={set('motivo')}>{['Desgaste', 'Ponchadura', 'Daño / corte', 'Rotación', 'Preventivo por tiempo', 'Otro'].map(m => <option key={m}>{m}</option>)}</select></Campo>
        <Campo label="Notas"><textarea className="campo" rows={2} value={f.notas} onChange={set('notas')} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" onClick={guardar}><CircleDot size={16} />Guardar</button></div>
      </div>
    </Modal>
  )
}

/** Historial de llantas de un vehículo (va en la ficha del activo). */
export function LlantasActivo({ activoId, empresaId }: { activoId: string; empresaId: string }) {
  const { puedeResguardar, puedeEditar } = useAuth()
  const regla = useReglaLlantas()
  const [l, setL] = useState<CambioLlanta[] | null>(null)
  const [km, setKm] = useState<number | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const cargar = () => {
    supabase.from('llantas_cambios').select('*').eq('activo_id', activoId).order('fecha', { ascending: false }).then(({ data }) => setL((data as CambioLlanta[]) ?? []))
    supabase.from('lecturas').select('valor').eq('activo_id', activoId).eq('tipo', 'km').order('valor', { ascending: false }).limit(1).then(({ data }) => setKm((data?.[0] as { valor: number } | undefined)?.valor ?? null))
  }
  useEffect(cargar, [activoId]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!l) return null
  const est = estadoLlantas(l[0], km, regla)
  async function quitar(id: string) { await supabase.from('llantas_cambios').delete().eq('id', id); cargar() }
  return (
    <section className="tarjeta p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><CircleDot size={17} className="text-marca" />Llantas</h2>
        <div className="flex items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${NIVEL[est.nivel]}`}>{NIVEL_TXT[est.nivel]}</span>
          {puedeResguardar && <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => setNuevo(true)}><Plus size={14} />Registrar cambio</button>}</div></div>
      <p className="mb-3 text-xs text-stone-500">{est.texto}{l[0] ? '' : ''} · se avisa a los {regla.dias} días o {regla.km.toLocaleString('es-MX')} km, lo que pase primero.</p>
      {l.length > 0 && <ul className="divide-y divide-stone-100 text-sm">{l.map(c => (
        <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2">
          <span className="w-24 text-xs text-stone-500">{fechaCorta(c.fecha)}</span>
          <span className="min-w-0 flex-1">{c.cantidad} · {c.posicion ?? 'llantas'}{c.marca ? ` · ${c.marca}` : ''}{c.medida ? ` ${c.medida}` : ''} <span className="text-xs text-stone-500">{[c.motivo, c.km != null ? `${Math.round(c.km).toLocaleString('es-MX')} km` : null, c.proveedor].filter(Boolean).join(' · ')}</span></span>
          <span className="cifra text-right text-xs" title={c.costo != null ? `Subtotal ${fmtPesos(c.costo)} · IVA ${fmtPesos(c.iva ?? 0)}` : ''}>{c.costo != null ? <>{fmtPesos(c.total ?? c.costo)}<span className="block text-[10px] text-stone-400">con IVA</span></> : ''}</span>
          {puedeEditar && <button className="text-stone-300 hover:text-red-700" onClick={() => quitar(c.id)} aria-label="Quitar"><Trash2 size={14} /></button>}
        </li>))}</ul>}
      {nuevo && <NuevoCambioLlanta activoId={activoId} empresaId={empresaId} kmActual={km} onCerrar={() => setNuevo(false)} onListo={() => { setNuevo(false); cargar() }} />}
    </section>
  )
}

type VehLl = { id: string; codigo: string; numero_economico: string | null; descripcion: string; marca: string | null; modelo: string | null; empresa_id: string; empresa: string | null; categoria: string | null }
/** Pestaña de llantas: todos los vehículos con su último cambio y el aviso. */
export function LlantasFlota({ q, ritmos }: { q: string; ritmos: Map<string, Ritmo> }) {
  const { puedeResguardar } = useAuth()
  const regla = useReglaLlantas()
  const [veh, setVeh] = useState<VehLl[] | null>(null)
  const [cambios, setCambios] = useState<CambioLlanta[]>([])
  const [filtro, setFiltro] = useState<'todos' | 'revisar' | 'sin'>('todos')
  const [nuevo, setNuevo] = useState<VehLl | null>(null)
  const cargar = () => {
    supabase.from('v_activos').select('id,codigo,numero_economico,descripcion,marca,modelo,empresa_id,empresa,categoria').eq('es_vehiculo', true).neq('estatus', 'baja').order('codigo').limit(3000).then(({ data }) => setVeh((data as VehLl[]) ?? []))
    supabase.from('llantas_cambios').select('*').order('fecha', { ascending: false }).limit(10000).then(({ data }) => setCambios((data as CambioLlanta[]) ?? []))
  }
  useEffect(cargar, [])
  if (!veh) return <Cargando />
  const ult = new Map<string, CambioLlanta>(); for (const c of cambios) if (!ult.has(c.activo_id)) ult.set(c.activo_id, c)
  const t = q.trim().toLowerCase()
  const filas = veh.map(v => ({ v, e: estadoLlantas(ult.get(v.id), ritmos.get(v.id + '|km')?.ultima_lectura ?? null, regla), u: ult.get(v.id) }))
    .filter(f => !t || [f.v.codigo, f.v.numero_economico, f.v.descripcion, f.v.marca, f.v.modelo].some(x => x?.toLowerCase().includes(t)))
  const orden = { revisar: 0, pronto: 1, sin: 2, ok: 3 }
  const vis = filas.filter(f => filtro === 'todos' || (filtro === 'revisar' ? f.e.nivel === 'revisar' || f.e.nivel === 'pronto' : f.e.nivel === 'sin')).sort((a, b) => orden[a.e.nivel] - orden[b.e.nivel])
  const gastoAnio = cambios.filter(c => c.fecha.slice(0, 4) === String(new Date().getFullYear())).reduce((s, c) => s + (c.total ?? c.costo ?? 0), 0)
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra titulo="Revisar llantas" valor={String(filas.filter(f => f.e.nivel === 'revisar').length)} nota={`${regla.dias} días o ${regla.km.toLocaleString('es-MX')} km`} tono="rojo" />
        <Cifra titulo="Pronto" valor={String(filas.filter(f => f.e.nivel === 'pronto').length)} tono="ambar" />
        <Cifra titulo="Sin registro" valor={String(filas.filter(f => f.e.nivel === 'sin').length)} />
        <Cifra titulo={`Gasto en llantas ${new Date().getFullYear()}`} valor={fmtPesos(gastoAnio)} nota="con IVA" />
      </div>
      <div className="flex gap-1">{([['todos', 'Todos'], ['revisar', 'Revisar y pronto'], ['sin', 'Sin registro']] as const).map(([k, txt]) => <button key={k} onClick={() => setFiltro(k)} className={`rounded-full px-3 py-1 text-xs ${filtro === k ? 'bg-marca text-[#120D04]' : 'bg-stone-100 text-stone-600'}`}>{txt}</button>)}</div>
      {vis.length === 0 ? <div className="tarjeta"><Vacio titulo="Nada aquí" texto="Cambia el filtro o la búsqueda." /></div> : (
        <div className="tarjeta divide-y divide-stone-100">
          {vis.slice(0, 500).map(({ v, e, u }) => (
            <div key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <Link to={`/activos/${v.id}`} className="min-w-0 flex-1 basis-56"><p className="font-mono text-[11px] text-marca">{v.codigo}{v.numero_economico ? ` · ${v.numero_economico}` : ''}</p><p className="truncate text-sm">{[v.marca, v.modelo].filter(Boolean).join(' ') || v.descripcion}</p></Link>
              <p className="min-w-0 flex-1 basis-48 text-xs text-stone-500">{u ? `${fechaCorta(u.fecha)} · ${u.posicion ?? ''}${u.marca ? ` · ${u.marca}` : ''}` : '—'}<br />{e.dias != null && e.texto}</p>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${NIVEL[e.nivel]}`}>{e.nivel === 'revisar' && <AlertTriangle size={11} className="mr-1 inline" />}{NIVEL_TXT[e.nivel]}</span>
              {puedeResguardar && <button className="btn-sec !px-2.5 !py-1 text-xs" onClick={() => setNuevo(v)}><Plus size={13} />Cambio</button>}
            </div>
          ))}
        </div>
      )}
      {nuevo && <NuevoCambioLlanta activoId={nuevo.id} empresaId={nuevo.empresa_id} kmActual={ritmos.get(nuevo.id + '|km')?.ultima_lectura ?? null} onCerrar={() => setNuevo(null)} onListo={() => { setNuevo(null); cargar() }} />}
    </div>
  )
}

/* ---------------------------------------------------------------- Indicadores */

type Presup = { empresa_id: string; anio: number; mes: number; monto: number }
type Emp = { id: string; nombre: string; nombre_corto: string | null }
type Tec = { id: string; nombres: string; apellidos: string | null }
export function Indicadores() {
  const { puedeEditar } = useAuth()
  const [anio, setAnio] = useState(new Date().getFullYear())
  const [empresa, setEmpresa] = useState('')
  const ots = useOTsAnio(anio)
  const [emps, setEmps] = useState<Emp[]>([])
  const [pres, setPres] = useState<Presup[]>([])
  const [llantas, setLlantas] = useState<{ empresa_id: string; fecha: string; costo: number | null }[]>([])
  const [tecs, setTecs] = useState<Tec[]>([])
  const [editar, setEditar] = useState(false)
  const cargarPres = () => { supabase.from('presupuesto_mantenimiento').select('*').eq('anio', anio).then(({ data }) => setPres((data as Presup[]) ?? [])) }
  useEffect(() => { supabase.from('empresas').select('id,nombre,nombre_corto').order('nombre').then(({ data }) => setEmps((data as Emp[]) ?? [])) }, [])
  useEffect(() => {
    cargarPres()
    Promise.all([supabase.from('llantas_cambios').select('empresa_id,fecha,costo').gte('fecha', `${anio}-01-01`).lte('fecha', `${anio}-12-31`), supabase.from('baterias_cambios').select('empresa_id,fecha,costo').gte('fecha', `${anio}-01-01`).lte('fecha', `${anio}-12-31`)])
      .then(([l, b]) => setLlantas([...((l.data as typeof llantas) ?? []), ...((b.data as typeof llantas) ?? [])]))
  }, [anio]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ids = [...new Set((ots ?? []).map(o => o.tecnico_id).filter(Boolean))] as string[]
    if (ids.length) supabase.from('empleados').select('id,nombres,apellidos').in('id', ids).then(({ data }) => setTecs((data as Tec[]) ?? []))
  }, [ots])
  if (!ots) return <Cargando />
  const deEmp = <T extends { empresa_id: string }>(x: T) => !empresa || x.empresa_id === empresa
  const term = ots.filter(o => o.estatus === 'terminada' && mesDe(o.fecha_realizado ?? o.fecha_fin, anio) >= 0 && deEmp(o))
  const real = MESES.map((_, m) => term.filter(o => mesDe(o.fecha_realizado ?? o.fecha_fin, anio) === m).reduce((s, o) => s + (o.costo ?? 0), 0) + llantas.filter(l => deEmp(l) && mesDe(l.fecha, anio) === m).reduce((s, l) => s + (l.costo ?? 0), 0))
  const presM = MESES.map((_, m) => pres.filter(p => deEmp(p) && p.mes === m + 1).reduce((s, p) => s + Number(p.monto), 0))
  const totReal = real.reduce((a, b) => a + b, 0), totPres = presM.reduce((a, b) => a + b, 0)
  const prev = term.filter(o => o.tipo === 'preventivo').length, corr = term.filter(o => o.tipo === 'correctivo').length
  const costoPrev = term.filter(o => o.tipo === 'preventivo').reduce((s, o) => s + (o.costo ?? 0), 0), costoCorr = term.filter(o => o.tipo === 'correctivo').reduce((s, o) => s + (o.costo ?? 0), 0)
  const nombreTec = (id: string | null, resp: string | null) => { const x = tecs.find(t => t.id === id); return x ? [x.nombres, x.apellidos].filter(Boolean).join(' ') : resp?.trim() || 'Sin asignar' }
  const porTec = new Map<string, { n: number; hh: number; hhEst: number; enTiempo: number; conCompromiso: number; cal: number[]; costo: number }>()
  for (const o of term) {
    const k = nombreTec(o.tecnico_id, o.responsable), x = porTec.get(k) ?? { n: 0, hh: 0, hhEst: 0, enTiempo: 0, conCompromiso: 0, cal: [], costo: 0 }
    x.n++; x.hh += o.hh_reales ?? 0; x.hhEst += o.hh_estimadas ?? 0; x.costo += o.costo ?? 0
    if (o.fecha_compromiso) { x.conCompromiso++; const fr = o.fecha_realizado ?? o.fecha_fin?.slice(0, 10); if (fr && fr <= o.fecha_compromiso) x.enTiempo++ }
    if (o.calificacion) x.cal.push(o.calificacion)
    porTec.set(k, x)
  }
  const datosMes: Dato[] = MESES.map((m, i) => ({ etiqueta: m, valor: real[i], nota: presM[i] ? `Presupuesto ${fmtPesos(presM[i])}` : undefined }))
  const datosEmp: Dato[] = emps.map(e => ({ etiqueta: e.nombre_corto || e.nombre, valor: ots.filter(o => o.estatus === 'terminada' && o.empresa_id === e.id && mesDe(o.fecha_realizado ?? o.fecha_fin, anio) >= 0).reduce((s, o) => s + (o.costo ?? 0), 0) }))
  const mesHoy = new Date().getFullYear() === anio ? new Date().getMonth() : 11
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1"><button className="btn-sec !px-2 !py-1.5" onClick={() => setAnio(anio - 1)} aria-label="Año anterior"><ChevronLeft size={16} /></button><span className="cifra w-16 text-center text-lg font-semibold">{anio}</span><button className="btn-sec !px-2 !py-1.5" onClick={() => setAnio(anio + 1)} aria-label="Año siguiente"><ChevronRight size={16} /></button></div>
        <select className="campo !w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)}><option value="">Todas las empresas</option>{emps.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
        {puedeEditar && <button className="btn-sec ml-auto" onClick={() => setEditar(true)}>Capturar presupuesto</button>}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra titulo="Gasto real del año (subtotal)" valor={fmtPesos(totReal)} nota={`Órdenes + llantas + baterías · con IVA ≈ ${fmtPesos(totReal * 1.16)}`} />
        <Cifra titulo="Presupuesto del año" valor={totPres ? fmtPesos(totPres) : '—'} nota={totPres ? `${Math.round((totReal / totPres) * 100)}% ejercido` : 'Captúralo por mes'} tono={totPres ? (totReal > totPres ? 'rojo' : 'verde') : undefined} />
        <Cifra titulo="Preventivo vs correctivo" valor={prev + corr ? `${Math.round((prev / (prev + corr)) * 100)}% / ${Math.round((corr / (prev + corr)) * 100)}%` : '—'} nota={`${prev} preventivos · ${corr} correctivos`} tono={corr > prev ? 'rojo' : 'verde'} />
        <Cifra titulo="Costo correctivo" valor={fmtPesos(costoCorr)} nota={`Preventivo ${fmtPesos(costoPrev)}`} tono={costoCorr > costoPrev ? 'ambar' : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Columnas titulo="Gasto real por mes" datos={datosMes} formato={fmtPesos} />
        {!empresa ? <BarrasH titulo="Gasto por empresa (órdenes)" datos={datosEmp} formato={fmtPesos} /> : <div className="tarjeta p-4"><p className="mb-2 text-sm font-semibold">Presupuesto vs real</p><PresVsReal pres={presM} real={real} hasta={mesHoy} /></div>}
      </div>
      {!empresa && <div className="tarjeta p-4"><p className="mb-2 text-sm font-semibold">Presupuesto vs real (todas)</p><PresVsReal pres={presM} real={real} hasta={mesHoy} /></div>}
      <div className="tarjeta overflow-x-auto">
        <p className="p-4 pb-2 text-sm font-semibold">Desempeño por técnico</p>
        {porTec.size === 0 ? <p className="px-4 pb-4 text-sm text-stone-500">Aún no hay órdenes terminadas este año.</p> : (
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-stone-500"><th className="p-2 pl-4">Técnico</th><th className="p-2 text-right">Órdenes</th><th className="p-2 text-right">HH reales</th><th className="p-2 text-right">vs estimadas</th><th className="p-2 text-right">A tiempo</th><th className="p-2 text-right">Calificación</th><th className="p-2 pr-4 text-right">Costo</th></tr></thead>
            <tbody className="divide-y divide-stone-100">{[...porTec.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, x]) => (
              <tr key={k}><td className="p-2 pl-4">{k}</td><td className="cifra p-2 text-right">{x.n}</td><td className="cifra p-2 text-right">{x.hh ? x.hh.toLocaleString('es-MX') : '—'}</td>
                <td className={`cifra p-2 text-right ${x.hhEst && x.hh > x.hhEst * 1.15 ? 'text-red-700' : ''}`}>{x.hhEst ? `${Math.round((x.hh / x.hhEst) * 100)}%` : '—'}</td>
                <td className="cifra p-2 text-right">{x.conCompromiso ? `${Math.round((x.enTiempo / x.conCompromiso) * 100)}%` : '—'}</td>
                <td className="p-2 text-right">{x.cal.length ? <span className="inline-flex items-center gap-1"><Star size={12} className="fill-amber-400 text-amber-400" />{(x.cal.reduce((a, b) => a + b, 0) / x.cal.length).toFixed(1)}</span> : '—'}</td>
                <td className="cifra p-2 pr-4 text-right">{fmtPesos(x.costo)}</td></tr>))}</tbody>
          </table>
        )}
      </div>
      {editar && <PresupuestoModal anio={anio} emps={emps} pres={pres} empresaInicial={empresa || emps[0]?.id || ''} onCerrar={() => setEditar(false)} onListo={() => { setEditar(false); cargarPres() }} />}
    </div>
  )
}

function PresVsReal({ pres, real, hasta }: { pres: number[]; real: number[]; hasta: number }) {
  const tope = Math.max(1, ...pres, ...real)
  return (
    <div>
      <div className="flex h-40 items-end gap-1.5">
        {MESES.map((m, i) => (
          <div key={m} className="flex h-full flex-1 flex-col items-center justify-end gap-0.5" title={`${m}: real ${fmtPesos(real[i])} · presupuesto ${fmtPesos(pres[i])}`}>
            <div className="flex h-full w-full items-end justify-center gap-0.5">
              <span className="w-1/2 rounded-t bg-stone-300" style={{ height: `${(pres[i] / tope) * 100}%` }} />
              <span className={`w-1/2 rounded-t ${pres[i] && real[i] > pres[i] ? 'bg-red-500' : 'bg-marca'}`} style={{ height: `${(real[i] / tope) * 100}%`, opacity: i > hasta ? 0.35 : 1 }} />
            </div>
            <span className="text-[10px] text-stone-500">{m}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-stone-500"><i className="mr-1 inline-block h-2 w-2 rounded bg-stone-300" />Presupuesto <i className="ml-3 mr-1 inline-block h-2 w-2 rounded bg-marca" />Real <i className="ml-3 mr-1 inline-block h-2 w-2 rounded bg-red-500" />Real arriba del presupuesto</p>
    </div>
  )
}

function PresupuestoModal({ anio, emps, pres, empresaInicial, onCerrar, onListo }: { anio: number; emps: Emp[]; pres: Presup[]; empresaInicial: string; onCerrar: () => void; onListo: () => void }) {
  const [emp, setEmp] = useState(empresaInicial)
  const deEmp = (e: string) => MESES.map((_, m) => { const p = pres.find(x => x.empresa_id === e && x.mes === m + 1); return p ? String(p.monto) : '' })
  const [v, setV] = useState<string[]>(() => deEmp(empresaInicial))
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  async function guardar() {
    setError(''); setGuardando(true)
    const filas = v.map((x, m) => ({ empresa_id: emp, anio, mes: m + 1, monto: Number(x) || 0, updated_at: new Date().toISOString() }))
    const { error } = await supabase.from('presupuesto_mantenimiento').upsert(filas, { onConflict: 'empresa_id,anio,mes' })
    setGuardando(false)
    if (error) { setError(mensajeError(error)); return }
    onListo()
  }
  return (
    <Modal abierto titulo={`Presupuesto de mantenimiento ${anio}`} onCerrar={onCerrar} ancho="max-w-xl">
      <div className="space-y-3">
        <Campo label="Empresa"><select className="campo" value={emp} onChange={e => { setEmp(e.target.value); setV(deEmp(e.target.value)) }}>{emps.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></Campo>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{MESES.map((m, i) => <Campo key={m} label={m}><input type="number" min="0" step="100" className="campo cifra" value={v[i]} onChange={e => setV(v.map((x, k) => k === i ? e.target.value : x))} /></Campo>)}</div>
        <div className="flex items-center justify-between text-sm"><button className="text-xs text-marca hover:underline" onClick={() => setV(v.map(() => v[0]))}>Repetir enero en todos los meses</button><span>Total: <b className="cifra">{fmtPesos(v.reduce((s, x) => s + (Number(x) || 0), 0))}</b></span></div>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={guardando} onClick={guardar}>Guardar</button></div>
      </div>
    </Modal>
  )
}
