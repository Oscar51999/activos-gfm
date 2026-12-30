import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BatteryCharging, Plus, Trash2, AlertTriangle } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Aviso, Modal, Campo, Vacio, Cargando } from './ui'
import { Cifra, fmtPesos } from './Graficas'
import { fechaCorta } from './Prestamo'
import { Desglose, type Ritmo } from './MantenimientoExtra'
import { tipoEquipo } from '../lib/mantenimiento'

/* Baterías de vehículos y maquinaria: marca, modelo, capacidad, costo por unidad, servicio, IVA y garantía. */

export type CambioBateria = { id: string; activo_id: string; empresa_id: string; fecha: string; lectura: number | null; tipo_lectura: 'km' | 'horas'; cantidad: number; marca: string | null; modelo: string | null
  capacidad: string | null; voltaje: number | null; costo_unitario: number | null; costo_servicio: number | null; costo: number | null; iva_tasa: number; iva: number | null; total: number | null
  proveedor: string | null; garantia_meses: number | null; garantia_hasta: string | null; motivo: string | null; notas: string | null }
const DIA = 864e5
const iso = (d: Date) => d.toISOString().slice(0, 10)

export function useReglaBaterias() {
  const [meses, setMeses] = useState(24)
  useEffect(() => { supabase.rpc('baterias_regla').then(({ data }) => { const m = (data as { meses?: number } | null)?.meses; if (m) setMeses(m) }) }, [])
  return meses
}
export function estadoBateria(ult: CambioBateria | undefined, meses: number) {
  if (!ult) return { nivel: 'sin' as const, texto: 'Sin cambios registrados', vence: null as string | null, garantia: null as 'vigente' | 'vencida' | null }
  const dias = Math.floor((Date.now() - new Date(ult.fecha + 'T12:00').getTime()) / DIA), limite = meses * 30.4
  const vence = iso(new Date(new Date(ult.fecha + 'T12:00').getTime() + limite * DIA))
  const garantia = ult.garantia_hasta ? (ult.garantia_hasta >= iso(new Date()) ? 'vigente' as const : 'vencida' as const) : null
  return { nivel: dias >= limite ? 'revisar' as const : dias >= limite * 0.85 ? 'pronto' as const : 'ok' as const, texto: `${Math.floor(dias / 30.4)} meses de uso (${dias} días)`, vence, garantia }
}
const NIVEL = { revisar: 'bg-red-50 text-red-700 ring-red-200', pronto: 'bg-amber-50 text-amber-800 ring-amber-200', ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200', sin: 'bg-stone-100 text-stone-500 ring-stone-200' }
const NIVEL_TXT = { revisar: 'Revisar batería', pronto: 'Pronto', ok: 'Al día', sin: 'Sin registro' }

export function NuevoCambioBateria({ activoId, empresaId, unidad = 'km', lecturaActual, onCerrar, onListo }: { activoId: string; empresaId: string; unidad?: 'km' | 'horas'; lecturaActual?: number | null; onCerrar: () => void; onListo: () => void }) {
  const [f, setF] = useState({ fecha: iso(new Date()), lectura: lecturaActual != null ? String(Math.round(lecturaActual)) : '', cantidad: '1', marca: '', modelo: '', capacidad: '', voltaje: '12', unitario: '', servicio: '', tasa: 16, garantia: '12', proveedor: '', motivo: 'Fin de vida útil', notas: '' })
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF(x => ({ ...x, [k]: e.target.value }))
  async function guardar() {
    setError('')
    if (!f.marca.trim()) { setError('Escribe la marca de la batería.'); return }
    const { error } = await supabase.from('baterias_cambios').insert({ activo_id: activoId, empresa_id: empresaId, fecha: f.fecha, lectura: f.lectura ? Number(f.lectura) : null, tipo_lectura: unidad, cantidad: Number(f.cantidad) || 1,
      marca: f.marca.trim(), modelo: f.modelo.trim() || null, capacidad: f.capacidad.trim() || null, voltaje: f.voltaje ? Number(f.voltaje) : null, costo_unitario: f.unitario ? Number(f.unitario) : null, costo_servicio: f.servicio ? Number(f.servicio) : null,
      iva_tasa: f.tasa, garantia_meses: f.garantia ? Number(f.garantia) : null, proveedor: f.proveedor.trim() || null, motivo: f.motivo || null, notas: f.notas.trim() || null })
    if (error) { setError(mensajeError(error)); return }
    if (f.lectura && (lecturaActual == null || Number(f.lectura) > lecturaActual)) await supabase.from('lecturas').insert({ activo_id: activoId, empresa_id: empresaId, tipo: unidad, valor: Number(f.lectura), origen: 'manual', nota: 'Cambio de batería' })
    onListo()
  }
  return (
    <Modal abierto titulo="Registrar cambio de batería" onCerrar={onCerrar} ancho="max-w-lg">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Campo label="Fecha"><input type="date" className="campo" value={f.fecha} onChange={set('fecha')} /></Campo>
          <Campo label={unidad === 'horas' ? 'Horómetro' : 'Kilometraje'}><input type="number" min="0" className="campo cifra" value={f.lectura} onChange={set('lectura')} /></Campo>
          <Campo label="Marca *"><input className="campo" value={f.marca} onChange={set('marca')} placeholder="LTH, AC Delco, Bosch…" /></Campo>
          <Campo label="Modelo / grupo"><input className="campo" value={f.modelo} onChange={set('modelo')} placeholder="L-47-575, 24R…" /></Campo>
          <Campo label="Capacidad"><input className="campo" value={f.capacidad} onChange={set('capacidad')} placeholder="75 Ah · 650 CCA" /></Campo>
          <div className="grid grid-cols-2 gap-2">
            <Campo label="Voltaje"><select className="campo" value={f.voltaje} onChange={set('voltaje')}>{['6', '12', '24', '36', '48'].map(v => <option key={v} value={v}>{v} V</option>)}</select></Campo>
            <Campo label="Cantidad"><input type="number" min="1" max="10" className="campo cifra" value={f.cantidad} onChange={set('cantidad')} /></Campo>
          </div>
          <Campo label="Costo por batería (sin IVA)"><input type="number" min="0" step="0.01" className="campo cifra" value={f.unitario} onChange={set('unitario')} /></Campo>
          <Campo label="Servicio / instalación (sin IVA)"><input type="number" min="0" step="0.01" className="campo cifra" value={f.servicio} onChange={set('servicio')} /></Campo>
          <Desglose className="col-span-2" sub={(Number(f.cantidad) || 0) * (Number(f.unitario) || 0) + (Number(f.servicio) || 0)} tasa={f.tasa} onTasa={t => setF(x => ({ ...x, tasa: t }))} />
          <Campo label="Garantía (meses)"><input type="number" min="0" max="120" className="campo cifra" value={f.garantia} onChange={set('garantia')} /></Campo>
          <Campo label="Dónde se compró"><input className="campo" value={f.proveedor} onChange={set('proveedor')} /></Campo>
        </div>
        <Campo label="Motivo"><select className="campo" value={f.motivo} onChange={set('motivo')}>{['Fin de vida útil', 'No arranca / descargada', 'Falla de celda', 'Garantía', 'Preventivo por tiempo', 'Robo', 'Otro'].map(m => <option key={m}>{m}</option>)}</select></Campo>
        <Campo label="Notas"><textarea className="campo" rows={2} value={f.notas} onChange={set('notas')} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" onClick={guardar}><BatteryCharging size={16} />Guardar</button></div>
      </div>
    </Modal>
  )
}

const detalle = (c: CambioBateria) => [c.marca, c.modelo, c.capacidad, c.voltaje ? `${c.voltaje} V` : null].filter(Boolean).join(' · ')

/** Historial de baterías en la ficha del vehículo o máquina. */
export function BateriasActivo({ activoId, empresaId, unidad = 'km' }: { activoId: string; empresaId: string; unidad?: 'km' | 'horas' }) {
  const { puedeResguardar, puedeEditar } = useAuth()
  const meses = useReglaBaterias()
  const [l, setL] = useState<CambioBateria[] | null>(null)
  const [lect, setLect] = useState<number | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const cargar = () => {
    supabase.from('baterias_cambios').select('*').eq('activo_id', activoId).order('fecha', { ascending: false }).then(({ data }) => setL((data as CambioBateria[]) ?? []))
    supabase.from('lecturas').select('valor').eq('activo_id', activoId).eq('tipo', unidad).order('valor', { ascending: false }).limit(1).then(({ data }) => setLect((data?.[0] as { valor: number } | undefined)?.valor ?? null))
  }
  useEffect(cargar, [activoId]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!l) return null
  const est = estadoBateria(l[0], meses)
  async function quitar(id: string) { await supabase.from('baterias_cambios').delete().eq('id', id); cargar() }
  return (
    <section className="tarjeta p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><BatteryCharging size={17} className="text-marca" />Batería</h2>
        <div className="flex items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${NIVEL[est.nivel]}`}>{NIVEL_TXT[est.nivel]}</span>
          {puedeResguardar && <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => setNuevo(true)}><Plus size={14} />Registrar cambio</button>}</div></div>
      <p className="mb-3 text-xs text-stone-500">{est.texto}{est.vence ? ` · revisar hacia ${fechaCorta(est.vence)}` : ''}{est.garantia ? ` · garantía ${est.garantia} (${fechaCorta(l[0].garantia_hasta!)})` : ''} · se avisa a los {meses} meses.</p>
      {l.length > 0 && <ul className="divide-y divide-stone-100 text-sm">{l.map(c => (
        <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2">
          <span className="w-24 text-xs text-stone-500">{fechaCorta(c.fecha)}</span>
          <span className="min-w-0 flex-1">{c.cantidad} × {detalle(c) || 'batería'} <span className="text-xs text-stone-500">{[c.motivo, c.lectura != null ? `${Math.round(c.lectura).toLocaleString('es-MX')} ${c.tipo_lectura}` : null, c.proveedor, c.garantia_meses ? `garantía ${c.garantia_meses} meses` : null].filter(Boolean).join(' · ')}</span></span>
          <span className="cifra text-right text-xs" title={c.costo != null ? `Subtotal ${fmtPesos(c.costo)} · IVA ${fmtPesos(c.iva ?? 0)}` : ''}>{c.total != null ? <>{fmtPesos(c.total)}<span className="block text-[10px] text-stone-400">sub {fmtPesos(c.costo ?? 0)} + IVA</span></> : ''}</span>
          {puedeEditar && <button className="text-stone-300 hover:text-red-700" onClick={() => quitar(c.id)} aria-label="Quitar"><Trash2 size={14} /></button>}
        </li>))}</ul>}
      {nuevo && <NuevoCambioBateria activoId={activoId} empresaId={empresaId} unidad={unidad} lecturaActual={lect} onCerrar={() => setNuevo(false)} onListo={() => { setNuevo(false); cargar() }} />}
    </section>
  )
}

type VehB = { id: string; codigo: string; numero_economico: string | null; descripcion: string; marca: string | null; modelo: string | null; empresa_id: string; categoria: string | null; es_vehiculo: boolean }
/** Pestaña de Mantenimiento: todas las unidades con su batería actual y el aviso. */
export function BateriasFlota({ q, ritmos }: { q: string; ritmos: Map<string, Ritmo> }) {
  const { puedeResguardar } = useAuth()
  const meses = useReglaBaterias()
  const [veh, setVeh] = useState<VehB[] | null>(null)
  const [cambios, setCambios] = useState<CambioBateria[]>([])
  const [filtro, setFiltro] = useState<'todos' | 'revisar' | 'sin'>('todos')
  const [nuevo, setNuevo] = useState<VehB | null>(null)
  const cargar = () => {
    supabase.from('v_activos').select('id,codigo,numero_economico,descripcion,marca,modelo,empresa_id,categoria,es_vehiculo').eq('es_vehiculo', true).neq('estatus', 'baja').order('codigo').limit(3000).then(({ data }) => setVeh((data as VehB[]) ?? []))
    supabase.from('baterias_cambios').select('*').order('fecha', { ascending: false }).limit(10000).then(({ data }) => setCambios((data as CambioBateria[]) ?? []))
  }
  useEffect(cargar, [])
  if (!veh) return <Cargando />
  const ult = new Map<string, CambioBateria>(); for (const c of cambios) if (!ult.has(c.activo_id)) ult.set(c.activo_id, c)
  const t = q.trim().toLowerCase()
  const filas = veh.map(v => ({ v, e: estadoBateria(ult.get(v.id), meses), u: ult.get(v.id) }))
    .filter(f => !t || [f.v.codigo, f.v.numero_economico, f.v.descripcion, f.v.marca, f.v.modelo, f.u?.marca].some(x => x?.toLowerCase().includes(t)))
  const orden = { revisar: 0, pronto: 1, sin: 2, ok: 3 }
  const vis = filas.filter(f => filtro === 'todos' || (filtro === 'revisar' ? f.e.nivel === 'revisar' || f.e.nivel === 'pronto' : f.e.nivel === 'sin')).sort((a, b) => orden[a.e.nivel] - orden[b.e.nivel])
  const anio = String(new Date().getFullYear()), delAnio = cambios.filter(c => c.fecha.startsWith(anio))
  const unidadDe = (v: VehB) => tipoEquipo(v.categoria, v.es_vehiculo) === 'maquinaria' ? 'horas' as const : 'km' as const
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra titulo="Revisar batería" valor={String(filas.filter(f => f.e.nivel === 'revisar').length)} nota={`más de ${meses} meses`} tono="rojo" />
        <Cifra titulo="Pronto" valor={String(filas.filter(f => f.e.nivel === 'pronto').length)} tono="ambar" />
        <Cifra titulo="Sin registro" valor={String(filas.filter(f => f.e.nivel === 'sin').length)} />
        <Cifra titulo={`Gasto en baterías ${anio}`} valor={fmtPesos(delAnio.reduce((s, c) => s + (c.total ?? 0), 0))} nota={`Subtotal ${fmtPesos(delAnio.reduce((s, c) => s + (c.costo ?? 0), 0))} + IVA`} />
      </div>
      <div className="flex gap-1">{([['todos', 'Todos'], ['revisar', 'Revisar y pronto'], ['sin', 'Sin registro']] as const).map(([k, txt]) => <button key={k} onClick={() => setFiltro(k)} className={`rounded-full px-3 py-1 text-xs ${filtro === k ? 'bg-marca text-[#120D04]' : 'bg-stone-100 text-stone-600'}`}>{txt}</button>)}</div>
      {vis.length === 0 ? <div className="tarjeta"><Vacio titulo="Nada aquí" texto="Cambia el filtro o la búsqueda." /></div> : (
        <div className="tarjeta divide-y divide-stone-100">
          {vis.slice(0, 500).map(({ v, e, u }) => (
            <div key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <Link to={`/activos/${v.id}`} className="min-w-0 flex-1 basis-56"><p className="font-mono text-[11px] text-marca">{v.codigo}{v.numero_economico ? ` · ${v.numero_economico}` : ''}</p><p className="truncate text-sm">{[v.marca, v.modelo].filter(Boolean).join(' ') || v.descripcion}</p></Link>
              <p className="min-w-0 flex-1 basis-56 text-xs text-stone-500">{u ? `${fechaCorta(u.fecha)} · ${detalle(u)}` : '—'}<br />{u && <>{e.texto}{e.garantia ? ` · garantía ${e.garantia}` : ''}{u.total != null ? ` · ${fmtPesos(u.total)} con IVA` : ''}</>}</p>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${NIVEL[e.nivel]}`}>{e.nivel === 'revisar' && <AlertTriangle size={11} className="mr-1 inline" />}{NIVEL_TXT[e.nivel]}</span>
              {puedeResguardar && <button className="btn-sec !px-2.5 !py-1 text-xs" onClick={() => setNuevo(v)}><Plus size={13} />Cambio</button>}
            </div>))}
        </div>
      )}
      {nuevo && <NuevoCambioBateria activoId={nuevo.id} empresaId={nuevo.empresa_id} unidad={unidadDe(nuevo)} lecturaActual={ritmos.get(nuevo.id + '|' + unidadDe(nuevo))?.ultima_lectura ?? null} onCerrar={() => setNuevo(null)} onListo={() => { setNuevo(null); cargar() }} />}
    </div>
  )
}
