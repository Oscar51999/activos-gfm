import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Search, Check, X, AlertTriangle, FileSignature, UploadCloud, FileSpreadsheet, Car, Paperclip, Upload, ClipboardList, BarChart3, CalendarDays } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Encabezado, Cargando, Vacio, Aviso, Modal } from '../components/ui'
import { TIPOS_DOC, BASICOS_VEHICULO, OPCIONALES_VEHICULO, VigenciaBadge, abrirArchivo } from '../components/Documentos'
import { fechaCorta } from '../components/Prestamo'
import { BarrasH, Columnas, Cifra, agrupar, fmtPesos, type Dato } from '../components/Graficas'
import { libroExcel, descargar } from '../lib/excel'

type F = { activo_id: string; codigo: string; numero_economico: string | null; descripcion: string; placa: string | null; empresa: string; responsable: string | null; faltan: string[]; vencidos: string[] }
type Doc = { id: string; activo_id: string; tipo: string; numero: string | null; emisor: string | null; fecha_emision: string | null; fecha_vencimiento: string | null; avisar_dias: number
  costo: number | null; vigente: boolean; archivo_path: string | null; created_at: string }
type Veh = { anio: number | null; color: string | null; combustible: string | null; kilometraje: number | null }
type Extra = { marca: string | null; modelo: string | null; serie: string | null; ultimo_uso: string | null }
type V = F & Partial<Veh> & Partial<Extra> & { docs: Doc[] }

const nombreDoc = (t: string) => TIPOS_DOC[t]?.texto.replace(' (comprobante)', '') ?? t
const fechaGasto = (d: Doc) => d.fecha_emision ?? d.created_at.slice(0, 10)
const pesos = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })
async function porLotes<T>(ids: string[], f: (lote: string[]) => PromiseLike<{ data: unknown }>) {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 150) { const { data } = await f(ids.slice(i, i + 150)); out.push(...((data as T[]) ?? [])) }
  return out
}

/** Expediente de vehículos: documentos obligatorios y opcionales, datos de la unidad, costo de cada documento y reportes de gasto. */
export default function DocumentosVehiculos() {
  const [l, setL] = useState<V[] | null>(null)
  const [error, setError] = useState('')
  // Pestaña y vehículo abierto van en la dirección, así "Regresar" va paso a paso (cierra el vehículo, luego cambia de pestaña…)
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') === 'costos' ? 'costos' : 'expediente'
  const abierto = sp.get('v')
  const setTab = (t: 'expediente' | 'costos') => { if (t !== tab) setSp(t === 'costos' ? { tab: t } : {}) }
  const abriAqui = useRef(false)
  const setAbierto = (id: string | null) => {
    if (id) { abriAqui.current = true; const n = new URLSearchParams(sp); n.set('v', id); setSp(n) }
    else if (abriAqui.current) { abriAqui.current = false; history.back() }
    else { const n = new URLSearchParams(sp); n.delete('v'); setSp(n, { replace: true }) }
  }
  const [n, setN] = useState(0)

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc('vehiculos_documentos_faltantes')
      if (error) { setError(mensajeError(error)); setL([]); return }
      const base = (data as F[]) ?? [], ids = base.map(f => f.activo_id)
      const [docs, veh, extra] = await Promise.all([
        porLotes<Doc>(ids, x => supabase.from('documentos').select('id,activo_id,tipo,numero,emisor,fecha_emision,fecha_vencimiento,avisar_dias,costo,vigente,archivo_path,created_at').in('activo_id', x).order('fecha_emision', { ascending: false, nullsFirst: false })),
        porLotes<Veh & { activo_id: string }>(ids, x => supabase.from('activo_vehiculo').select('activo_id,anio,color,combustible,kilometraje').in('activo_id', x)),
        porLotes<Extra & { id: string }>(ids, x => supabase.from('v_activos').select('id,marca,modelo,serie,ultimo_uso').in('id', x)),
      ])
      const mv = new Map(veh.map(v => [v.activo_id, v])), me = new Map(extra.map(e => [e.id, e]))
      // Solo cuentan como pendientes los obligatorios (la tenencia y las placas son opcionales)
      const req = (t: string[]) => t.filter(x => BASICOS_VEHICULO.includes(x))
      setL(base.map(f => ({ ...f, faltan: req(f.faltan), vencidos: req(f.vencidos), ...mv.get(f.activo_id), ...me.get(f.activo_id), docs: docs.filter(d => d.activo_id === f.activo_id) })))
    })()
  }, [n])

  const elegido = l?.find(v => v.activo_id === abierto) ?? null
  return (
    <div>
      <Encabezado titulo="Expediente de vehículos" sub="Documentos, datos de cada unidad y lo que se ha pagado (póliza, revista, placas, tenencia, verificación…)."
        acciones={<Link to="/carga-documentos" className="btn-primario"><UploadCloud size={16} />Carga masiva</Link>} />
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      <div className="mb-4 inline-flex rounded-2xl border border-stone-200 bg-stone-50 p-1" role="tablist">
        {([['expediente', 'Expediente', ClipboardList], ['costos', 'Costos y reportes', BarChart3]] as const).map(([k, t, I]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium ${tab === k ? 'bg-marca text-[#120D04]' : 'text-stone-500 hover:text-tinta'}`}><I size={15} />{t}</button>
        ))}
        <Link to="/mantenimiento?tab=calendario" className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-stone-500 hover:text-tinta"><CalendarDays size={15} />Calendario</Link>
      </div>
      {!l ? <Cargando /> : l.length === 0 ? <div className="tarjeta"><Vacio titulo="Sin vehículos" texto="No hay vehículos activos en tus empresas." /></div>
        : tab === 'expediente' ? <Expediente l={l} onAbrir={setAbierto} /> : <Costos l={l} onAbrir={setAbierto} />}
      {elegido && <FichaExpediente v={elegido} onCerrar={() => setAbierto(null)} onCambio={() => setN(x => x + 1)} />}
    </div>
  )
}

/** Tabla del expediente: obligatorios, opcionales, próximo vencimiento y gasto. */
function Expediente({ l, onAbrir }: { l: V[]; onAbrir: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [solo, setSolo] = useState(false)
  const [tipo, setTipo] = useState('')
  const vis = useMemo(() => {
    const t = q.trim().toLowerCase()
    return l.filter(f => (!solo || f.faltan.length > 0) && (!tipo || f.faltan.includes(tipo))
      && (!t || [f.codigo, f.numero_economico, f.descripcion, f.placa, f.responsable, f.empresa, f.marca, f.modelo, f.serie].some(x => x?.toLowerCase().includes(t))))
  }, [l, q, solo, tipo])
  const conFaltantes = l.filter(f => f.faltan.length > 0).length
  const gastoTotal = l.reduce((t, v) => t + v.docs.reduce((s, d) => s + Number(d.costo ?? 0), 0), 0)
  const proximo = (v: V) => v.docs.filter(d => d.vigente && d.fecha_vencimiento && d.fecha_vencimiento >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.fecha_vencimiento!.localeCompare(b.fecha_vencimiento!))[0]
  const excel = () => descargar(libroExcel<V>([{ nombre: 'Expediente', titulo: 'Expediente de vehículos', filas: vis, columnas: [
    { titulo: 'Código', valor: v => v.codigo, ancho: 12 }, { titulo: 'No. económico', valor: v => v.numero_economico ?? '', ancho: 12 }, { titulo: 'Vehículo', valor: v => v.descripcion, ancho: 30 },
    { titulo: 'Marca', valor: v => v.marca ?? '', ancho: 14 }, { titulo: 'Modelo', valor: v => v.modelo ?? '', ancho: 16 }, { titulo: 'Año', valor: v => v.anio ?? '', ancho: 8 }, { titulo: 'Placa', valor: v => v.placa ?? '', ancho: 10 },
    { titulo: 'Serie / NIV', valor: v => v.serie ?? '', ancho: 20 }, { titulo: 'Empresa', valor: v => v.empresa, ancho: 18 }, { titulo: 'Responsable', valor: v => v.responsable ?? '', ancho: 24 },
    ...[...BASICOS_VEHICULO, ...OPCIONALES_VEHICULO].map(t => ({ titulo: nombreDoc(t), valor: (v: V) => v.vencidos.includes(t) || v.docs.some(d => d.tipo === t && d.vigente && d.fecha_vencimiento && d.fecha_vencimiento < new Date().toISOString().slice(0, 10)) ? 'Vencido' : v.faltan.includes(t) ? 'Falta' : v.docs.some(d => d.tipo === t && d.vigente) ? 'Sí' : (BASICOS_VEHICULO.includes(t) ? 'Falta' : '—'), ancho: 12 })),
    { titulo: 'Próximo vencimiento', valor: v => { const p = proximo(v); return p ? `${nombreDoc(p.tipo)} ${p.fecha_vencimiento}` : '' }, ancho: 26 },
    { titulo: 'Gasto en documentos', valor: v => v.docs.reduce((s, d) => s + Number(d.costo ?? 0), 0) || '', ancho: 14 },
  ] }]), `expediente-vehiculos-${new Date().toISOString().slice(0, 10)}.xlsx`)

  return <>
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Cifra titulo="Vehículos" valor={String(l.length)} />
      <Cifra titulo="Con documentos pendientes" valor={String(conFaltantes)} tono="ambar" />
      <Cifra titulo="Expediente completo" valor={String(l.length - conFaltantes)} tono="verde" />
      <Cifra titulo="Pagado en documentos" valor={fmtPesos(gastoTotal)} nota="suma de los costos capturados" />
    </div>
    <div className="tarjeta overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 p-3">
        <label className="relative min-w-0 flex-1 basis-60"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input className="campo !pl-9" placeholder="Código, No. económico, placa, marca, serie, responsable…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select className="campo w-auto" value={tipo} onChange={e => setTipo(e.target.value)}>
          <option value="">Cualquier documento</option>{BASICOS_VEHICULO.map(t => <option key={t} value={t}>Le falta: {nombreDoc(t)}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-stone-600"><input type="checkbox" checked={solo} onChange={e => setSolo(e.target.checked)} />Solo con pendientes</label>
        <button className="btn-sec" onClick={excel}><FileSpreadsheet size={16} />Excel</button>
      </div>
      {vis.length === 0 ? <Vacio titulo="Sin resultados" texto="Ningún vehículo coincide con los filtros." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
              <tr><th className="min-w-[260px] px-4 py-2.5 font-medium">Vehículo</th><th className="px-4 py-2.5 font-medium">Responsable</th>
                {BASICOS_VEHICULO.map(t => <th key={t} className="px-2 py-2.5 text-center font-medium">{nombreDoc(t)}</th>)}
                {OPCIONALES_VEHICULO.map(t => <th key={t} className="px-2 py-2.5 text-center font-medium text-stone-400" title="Opcional">{nombreDoc(t)}<span className="block text-[9px] normal-case">opcional</span></th>)}
                <th className="px-3 py-2.5 font-medium">Próximo vencimiento</th><th className="px-3 py-2.5 text-right font-medium">Pagado</th></tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {vis.map(f => {
                const p = proximo(f), gasto = f.docs.reduce((s, d) => s + Number(d.costo ?? 0), 0)
                return (
                  <tr key={f.activo_id} className="cursor-pointer hover:bg-stone-50" onClick={() => onAbrir(f.activo_id)}>
                    <td className="px-4 py-2.5"><p className="font-medium">{f.descripcion}</p>
                      <p className="text-xs text-stone-500">{[f.marca, f.modelo, f.anio].filter(Boolean).join(' · ')}</p>
                      <p className="font-mono text-xs text-stone-500">{[f.codigo, f.numero_economico && `No. ${f.numero_economico}`, f.placa].filter(Boolean).join(' · ')} · {f.empresa}</p></td>
                    <td className="px-4 py-2.5 text-xs">{f.responsable ?? '—'}</td>
                    {BASICOS_VEHICULO.map(t => {
                      const venc = f.vencidos.includes(t), falta = f.faltan.includes(t)
                      return <td key={t} className="px-2 py-2.5 text-center">{venc ? <span title="Vencido" className="inline-flex text-red-600"><AlertTriangle size={16} /></span>
                        : falta ? <span title="Falta" className="inline-flex text-amber-600"><X size={16} /></span> : <span title="Registrado" className="inline-flex text-emerald-600"><Check size={16} /></span>}</td>
                    })}
                    {OPCIONALES_VEHICULO.map(t => {
                      const d = f.docs.find(x => x.tipo === t && x.vigente), venc = d?.fecha_vencimiento && d.fecha_vencimiento < new Date().toISOString().slice(0, 10)
                      return <td key={t} className="px-2 py-2.5 text-center">{!d ? <span className="text-stone-300" title="No registrado (opcional)">·</span> : venc ? <span title="Vencido" className="inline-flex text-red-600"><AlertTriangle size={16} /></span> : <span title="Registrado" className="inline-flex text-emerald-600"><Check size={16} /></span>}</td>
                    })}
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs">{p ? <><p>{nombreDoc(p.tipo)}</p><VigenciaBadge fecha={p.fecha_vencimiento} avisar={p.avisar_dias} /></> : <span className="text-stone-400">—</span>}</td>
                    <td className="cifra whitespace-nowrap px-3 py-2.5 text-right text-xs">{gasto ? pesos(gasto) : <span className="text-stone-400">—</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="flex flex-wrap items-center gap-4 border-t border-stone-200 px-4 py-2 text-[11px] text-stone-500">
        <span className="inline-flex items-center gap-1"><Check size={12} className="text-emerald-600" />Registrado</span>
        <span className="inline-flex items-center gap-1"><X size={12} className="text-amber-600" />Falta</span>
        <span className="inline-flex items-center gap-1"><AlertTriangle size={12} className="text-red-600" />Vencido</span>
        <span>Tenencia, alta de placas y verificación son opcionales: no cuentan como pendiente.</span>
        <span className="ml-auto inline-flex items-center gap-1"><FileSignature size={12} />Toca un vehículo para ver su expediente y capturar costos · <Link to="/vigencias" className="text-marca hover:underline">Ver vigencias</Link></span>
      </p>
    </div>
  </>
}

/** Expediente de una unidad: datos, todos sus documentos y el costo de cada uno (se captura aquí mismo). */
function FichaExpediente({ v, onCerrar, onCambio }: { v: V; onCerrar: () => void; onCambio: () => void }) {
  const { puedeEditar } = useAuth()
  const nav = useNavigate()
  const [costos, setCostos] = useState<Record<string, string>>(() => Object.fromEntries(v.docs.map(d => [d.id, d.costo != null ? String(d.costo) : ''])))
  const [guardado, setGuardado] = useState<Record<string, 'ok' | 'error'>>({})
  const [verAnteriores, setVerAnteriores] = useState(false)
  async function guardar(d: Doc) {
    const t = costos[d.id]?.trim() ?? '', val = t === '' ? null : Number(t)
    if ((val ?? null) === (d.costo ?? null) || (val != null && (isNaN(val) || val < 0))) return
    const { error } = await supabase.from('documentos').update({ costo: val }).eq('id', d.id)
    setGuardado(g => ({ ...g, [d.id]: error ? 'error' : 'ok' }))
    if (!error) { d.costo = val; onCambio() }
  }
  const docs = v.docs.filter(d => verAnteriores || d.vigente)
  const total = v.docs.reduce((s, d) => s + Number(d.costo ?? 0), 0)
  const datos: [string, string | number | null | undefined][] = [['Marca', v.marca], ['Modelo', v.modelo], ['Año', v.anio], ['Color', v.color], ['Placa', v.placa], ['Serie / NIV', v.serie],
    ['No. económico', v.numero_economico], ['Combustible', v.combustible], ['Kilometraje', v.kilometraje != null ? `${Number(v.kilometraje).toLocaleString('es-MX')} km` : null], ['Empresa', v.empresa], ['Responsable', v.responsable],
    ['Último uso', v.ultimo_uso ? fechaCorta(v.ultimo_uso) : null]]
  const faltan = [...v.faltan]
  return (
    <Modal abierto titulo={`${v.descripcion} · ${v.codigo}`} onCerrar={onCerrar} ancho="max-w-4xl">
      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl border border-stone-200 p-4 text-sm sm:grid-cols-4">
          {datos.map(([k, val]) => <div key={k} className="min-w-0"><dt className="text-[11px] uppercase tracking-wider text-stone-500">{k}</dt><dd className="truncate">{val || '—'}</dd></div>)}
        </dl>
        <Link to={`/activos/${v.activo_id}/reporte`} className="btn-sec w-full justify-center sm:w-auto"><BarChart3 size={16} />Ver reporte visual del vehículo</Link>
        {faltan.length > 0 && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">Le falta: {faltan.map(nombreDoc).join(', ')}.</p>}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Documentos y costos <span className="font-normal text-stone-500">· pagado {pesos(total)}</span></p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-stone-500"><input type="checkbox" checked={verAnteriores} onChange={e => setVerAnteriores(e.target.checked)} />Ver también los anteriores (renovados)</label>
              {puedeEditar && <button className="btn-primario !py-1.5 text-xs" onClick={() => nav(`/activos/${v.activo_id}?docs=1`)}><Upload size={14} />Subir o renovar documento</button>}
            </div>
          </div>
          {docs.length === 0 ? <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500">Sin documentos registrados. Súbelos desde la ficha del vehículo.</p> : (
            <div className="overflow-x-auto rounded-xl border border-stone-200">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500"><tr>
                  <th className="px-3 py-2 font-medium">Documento</th><th className="px-3 py-2 font-medium">Emisión / pago</th><th className="px-3 py-2 font-medium">Vigencia</th><th className="px-3 py-2 text-right font-medium">Costo</th><th className="px-2 py-2" />
                </tr></thead>
                <tbody className="divide-y divide-stone-100">
                  {docs.map(d => (
                    <tr key={d.id} className={d.vigente ? '' : 'opacity-60'}>
                      <td className="px-3 py-2"><p className="font-medium">{nombreDoc(d.tipo)}{!d.vigente && <span className="ml-1 text-xs font-normal text-stone-500">(anterior)</span>}</p><p className="text-xs text-stone-500">{[d.numero, d.emisor].filter(Boolean).join(' · ')}</p></td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">{d.fecha_emision ? fechaCorta(d.fecha_emision) : <span className="text-stone-400">—</span>}</td>
                      <td className="px-3 py-2">{d.vigente ? <VigenciaBadge fecha={d.fecha_vencimiento} avisar={d.avisar_dias} /> : <span className="text-xs text-stone-500">Renovado</span>}</td>
                      <td className="px-3 py-2 text-right">{puedeEditar ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="text-stone-400">$</span>
                          <input className={`campo cifra !w-28 !py-1 text-right ${guardado[d.id] === 'ok' ? '!border-emerald-400' : guardado[d.id] === 'error' ? '!border-red-400' : ''}`} type="number" min="0" step="0.01" value={costos[d.id] ?? ''} placeholder="0.00"
                            onChange={e => setCostos(c => ({ ...c, [d.id]: e.target.value }))} onBlur={() => guardar(d)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} aria-label={`Costo de ${nombreDoc(d.tipo)}`} />
                        </span>) : <span className="cifra">{d.costo != null ? pesos(Number(d.costo)) : '—'}</span>}</td>
                      <td className="px-2 py-2">{d.archivo_path && <button className="text-stone-400 hover:text-marca" onClick={() => abrirArchivo(d.archivo_path!)} title="Ver archivo" aria-label="Ver archivo"><Paperclip size={15} /></button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {puedeEditar && <p className="mt-2 text-xs text-stone-500">Escribe el costo y sale solo al cambiar de casilla (se marca en verde). La fecha de emisión / pago es la que cuenta para los reportes por mes.</p>}
        </div>
        <div className="flex justify-between gap-2">
          <Link to={`/activos/${v.activo_id}`} className="btn-sec"><Car size={15} />Abrir ficha del vehículo</Link>
          <button className="btn-sec" onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
    </Modal>
  )
}

/** Reportes de gasto en documentos: por mes, por tipo, por vehículo y por empresa, con Excel. */
function Costos({ l, onAbrir }: { l: V[]; onAbrir: (id: string) => void }) {
  const hoy = new Date()
  const [anio, setAnio] = useState(String(hoy.getFullYear()))
  const [empresa, setEmpresa] = useState('')
  const empresas = [...new Set(l.map(v => v.empresa))].sort()
  const filas = useMemo(() => l.filter(v => !empresa || v.empresa === empresa).flatMap(v => v.docs.filter(d => d.costo != null && Number(d.costo) > 0 && (anio === 'todo' || fechaGasto(d).startsWith(anio))).map(d => ({ v, d }))), [l, empresa, anio])
  const anios = [...new Set(l.flatMap(v => v.docs.filter(d => d.costo).map(d => fechaGasto(d).slice(0, 4))).concat(String(hoy.getFullYear())))].sort().reverse()
  const total = filas.reduce((t, x) => t + Number(x.d.costo), 0)
  const vehs = new Set(filas.map(x => x.v.activo_id))
  const sinCosto = l.filter(v => !empresa || v.empresa === empresa).flatMap(v => v.docs.filter(d => d.vigente && d.costo == null)).length
  const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
  const meses: Dato[] = anio === 'todo'
    ? anios.slice().reverse().map(a => ({ etiqueta: a, valor: filas.filter(x => fechaGasto(x.d).startsWith(a)).reduce((t, x) => t + Number(x.d.costo), 0) }))
    : MES.map((m, i) => ({ etiqueta: m, valor: filas.filter(x => fechaGasto(x.d).slice(5, 7) === String(i + 1).padStart(2, '0')).reduce((t, x) => t + Number(x.d.costo), 0) }))
  const porVeh = agrupar(filas, x => x.v.activo_id, x => Number(x.d.costo)).map(d => { const v = l.find(z => z.activo_id === d.etiqueta)!; return { ...d, etiqueta: `${v.numero_economico ? v.numero_economico + ' · ' : ''}${v.descripcion}`, nota: v.activo_id } })
  const tipos = [...new Set(filas.map(x => x.d.tipo))]
  const matriz = [...vehs].map(id => { const v = l.find(z => z.activo_id === id)!; const m: Record<string, number> = {}; filas.filter(x => x.v.activo_id === id).forEach(x => { m[x.d.tipo] = (m[x.d.tipo] ?? 0) + Number(x.d.costo) }); return { v, m, total: Object.values(m).reduce((a, b) => a + b, 0) } }).sort((a, b) => b.total - a.total)
  const periodo = anio === 'todo' ? 'todos los años' : anio
  const excel = () => descargar(libroExcel<unknown>([
    { nombre: 'Por vehículo', titulo: `Gasto en documentos por vehículo · ${periodo}${empresa ? ' · ' + empresa : ''}`, filas: matriz, columnas: [
      { titulo: 'Código', valor: (r: unknown) => (r as typeof matriz[0]).v.codigo, ancho: 12 }, { titulo: 'No. económico', valor: (r: unknown) => (r as typeof matriz[0]).v.numero_economico ?? '', ancho: 12 },
      { titulo: 'Vehículo', valor: (r: unknown) => (r as typeof matriz[0]).v.descripcion, ancho: 30 }, { titulo: 'Placa', valor: (r: unknown) => (r as typeof matriz[0]).v.placa ?? '', ancho: 10 }, { titulo: 'Empresa', valor: (r: unknown) => (r as typeof matriz[0]).v.empresa, ancho: 18 },
      ...tipos.map(t => ({ titulo: nombreDoc(t), valor: (r: unknown) => (r as typeof matriz[0]).m[t] ?? '', ancho: 14 })), { titulo: 'Total', valor: (r: unknown) => (r as typeof matriz[0]).total, ancho: 14 }] },
    { nombre: 'Detalle', titulo: `Detalle de pagos de documentos · ${periodo}`, filas, columnas: [
      { titulo: 'Fecha', valor: (r: unknown) => fechaGasto((r as typeof filas[0]).d), ancho: 12 }, { titulo: 'Código', valor: (r: unknown) => (r as typeof filas[0]).v.codigo, ancho: 12 },
      { titulo: 'No. económico', valor: (r: unknown) => (r as typeof filas[0]).v.numero_economico ?? '', ancho: 12 }, { titulo: 'Vehículo', valor: (r: unknown) => (r as typeof filas[0]).v.descripcion, ancho: 28 },
      { titulo: 'Documento', valor: (r: unknown) => nombreDoc((r as typeof filas[0]).d.tipo), ancho: 20 }, { titulo: 'Folio', valor: (r: unknown) => (r as typeof filas[0]).d.numero ?? '', ancho: 16 },
      { titulo: 'Emisor', valor: (r: unknown) => (r as typeof filas[0]).d.emisor ?? '', ancho: 18 }, { titulo: 'Costo', valor: (r: unknown) => Number((r as typeof filas[0]).d.costo), ancho: 12 }, { titulo: 'Empresa', valor: (r: unknown) => (r as typeof filas[0]).v.empresa, ancho: 18 }] },
  ]), `gasto-documentos-vehiculos-${anio}.xlsx`)

  return (
    <div className="space-y-4">
      <div className="tarjeta flex flex-wrap items-center gap-2 p-3">
        <select className="campo w-auto" value={anio} onChange={e => setAnio(e.target.value)} aria-label="Año">{anios.map(a => <option key={a} value={a}>{a}</option>)}<option value="todo">Todos los años</option></select>
        <select className="campo w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{empresas.map(e => <option key={e}>{e}</option>)}</select>
        <button className="btn-sec ml-auto" onClick={excel} disabled={!filas.length}><FileSpreadsheet size={16} />Excel</button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra titulo={`Gasto en documentos · ${periodo}`} valor={fmtPesos(total)} />
        <Cifra titulo="Vehículos con gasto" valor={String(vehs.size)} />
        <Cifra titulo="Promedio por vehículo" valor={vehs.size ? fmtPesos(total / vehs.size) : '—'} />
        <Cifra titulo="Documentos vigentes sin costo" valor={String(sinCosto)} tono={sinCosto ? 'ambar' : undefined} nota="captúralos en el expediente" />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Columnas titulo={anio === 'todo' ? 'Gasto por año' : `Gasto por mes · ${anio}`} datos={meses} formato={v => `$${Math.round(v / 1000)}k`} />
        <BarrasH titulo="Por tipo de documento" datos={agrupar(filas, x => nombreDoc(x.d.tipo), x => Number(x.d.costo))} formato={fmtPesos} />
        <BarrasH titulo="Vehículos con más gasto" datos={porVeh} formato={fmtPesos} onClick={d => d.nota && onAbrir(d.nota)} />
        <BarrasH titulo="Por empresa" datos={agrupar(filas, x => x.v.empresa, x => Number(x.d.costo))} formato={fmtPesos} />
      </div>
      <div className="tarjeta overflow-hidden">
        <p className="border-b border-stone-200 px-4 py-3 text-sm font-semibold">Gasto por vehículo y documento · {periodo}</p>
        {matriz.length === 0 ? <Vacio titulo="Sin costos capturados" texto="Abre un vehículo en la pestaña Expediente y escribe lo que costó cada documento (póliza, revista, placas, tenencia…)." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500"><tr>
                <th className="px-4 py-2 font-medium">Vehículo</th>{tipos.map(t => <th key={t} className="px-3 py-2 text-right font-medium">{nombreDoc(t)}</th>)}<th className="px-4 py-2 text-right font-medium">Total</th>
              </tr></thead>
              <tbody className="divide-y divide-stone-100">
                {matriz.map(({ v, m, total: t }) => (
                  <tr key={v.activo_id} className="cursor-pointer hover:bg-stone-50" onClick={() => onAbrir(v.activo_id)}>
                    <td className="px-4 py-2"><p className="font-medium">{v.descripcion}</p><p className="font-mono text-xs text-stone-500">{[v.codigo, v.numero_economico, v.placa].filter(Boolean).join(' · ')}</p></td>
                    {tipos.map(tp => <td key={tp} className="cifra px-3 py-2 text-right text-xs">{m[tp] ? pesos(m[tp]) : <span className="text-stone-300">—</span>}</td>)}
                    <td className="cifra px-4 py-2 text-right font-semibold">{pesos(t)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t-2 border-stone-200 text-xs font-semibold"><td className="px-4 py-2">Total</td>{tipos.map(tp => <td key={tp} className="cifra px-3 py-2 text-right">{pesos(filas.filter(x => x.d.tipo === tp).reduce((a, x) => a + Number(x.d.costo), 0))}</td>)}<td className="cifra px-4 py-2 text-right">{pesos(total)}</td></tr></tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
