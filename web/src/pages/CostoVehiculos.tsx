import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, FileSpreadsheet, Settings2, Check, CircleDollarSign, Route, Fuel, Wrench } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { libroExcel, descargar } from '../lib/excel'
import { puedeExportar } from '../lib/seguridad'
import { Encabezado, Cargando, Vacio, Modal, Campo, Aviso } from '../components/ui'

type C = { activo_id: string; codigo: string; numero_economico?: string | null; descripcion: string; marca: string | null; modelo: string | null; placa: string | null; empresa: string; responsable: string | null
  km_recorridos: number | null; litros: number | null; gasto_combustible: number | null; combustible_estimado: boolean; gasto_servicios: number | null; servicios: number; gasto_multas?: number | null; multas?: number
  costo_total: number | null; costo_km: number | null; km_litro: number | null }
const $ = (x: number | null | undefined, d = 0) => x == null ? '—' : x.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: d, maximumFractionDigits: d })
const n = (x: number | null | undefined, d = 0) => x == null ? '—' : x.toLocaleString('es-MX', { maximumFractionDigits: d, minimumFractionDigits: d })
const hoy = new Date(), iso = (d: Date) => d.toISOString().slice(0, 10)
const PERIODOS: [string, () => [string, string]][] = [
  ['Este mes', () => [iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), iso(hoy)]],
  ['Últimos 3 meses', () => [iso(new Date(hoy.getFullYear(), hoy.getMonth() - 3, hoy.getDate())), iso(hoy)]],
  ['Este año', () => [iso(new Date(hoy.getFullYear(), 0, 1)), iso(hoy)]],
  ['Últimos 12 meses', () => [iso(new Date(hoy.getFullYear() - 1, hoy.getMonth(), hoy.getDate())), iso(hoy)]],
]

/** Costo por vehículo: combustible + servicios entre los km recorridos. */
export default function CostoVehiculos() {
  const { esAdmin, esSuper } = useAuth()
  const [per, setPer] = useState(1)
  const [rango, setRango] = useState<[string, string]>(PERIODOS[1][1]())
  const [l, setL] = useState<C[] | null>(null)
  const [q, setQ] = useState('')
  const [precios, setPrecios] = useState<{ gasolina: number; diesel: number } | null>(null)
  const [cfg, setCfg] = useState(false)
  const cargar = () => {
    setL(null)
    supabase.rpc('costo_vehiculos', { p_desde: rango[0], p_hasta: rango[1] }).then(async ({ data }) => {
      const l = (data as C[]) ?? []
      const { data: e } = l.length ? await supabase.from('activos').select('id,numero_economico').in('id', l.map(c => c.activo_id)) : { data: [] }
      const eco = new Map(((e as { id: string; numero_economico: string | null }[]) ?? []).map(x => [x.id, x.numero_economico]))
      setL(l.map(c => ({ ...c, numero_economico: eco.get(c.activo_id) ?? null })))
    })
    supabase.rpc('precios_combustible').then(({ data }) => data && setPrecios(data as { gasolina: number; diesel: number }))
  }
  useEffect(cargar, [rango]) // eslint-disable-line react-hooks/exhaustive-deps

  const vis = useMemo(() => { const t = q.trim().toLowerCase(); return (l ?? []).filter(c => !t || [c.codigo, c.numero_economico, c.descripcion, c.marca, c.modelo, c.placa, c.responsable, c.empresa].some(x => x?.toLowerCase().includes(t))) }, [l, q])
  const con = vis.filter(c => c.costo_total || c.km_recorridos)
  const tot = con.reduce((s, c) => ({ gas: s.gas + (c.gasto_combustible ?? 0), serv: s.serv + (c.gasto_servicios ?? 0) + (c.gasto_multas ?? 0), km: s.km + (c.km_recorridos ?? 0) }), { gas: 0, serv: 0, km: 0 })
  const ckmFlota = tot.km > 0 ? (tot.gas + tot.serv) / tot.km : null
  const conCkm = con.filter(c => c.costo_km != null)
  const prom = conCkm.length ? conCkm.reduce((s, c) => s + (c.costo_km ?? 0), 0) / conCkm.length : null

  function excel() {
    descargar(libroExcel<C>([{ nombre: 'Costo por vehículo', titulo: `Costo por vehículo · ${rango[0]} a ${rango[1]}`, columnas: [
      { titulo: 'Código', valor: c => c.codigo }, { titulo: 'Vehículo', valor: c => [c.marca, c.modelo].filter(Boolean).join(' ') || c.descripcion, ancho: 32 }, { titulo: 'Placa', valor: c => c.placa },
      { titulo: 'Empresa', valor: c => c.empresa, ancho: 22 }, { titulo: 'Responsable', valor: c => c.responsable, ancho: 26 }, { titulo: 'Km recorridos', valor: c => c.km_recorridos },
      { titulo: 'Litros', valor: c => c.litros }, { titulo: 'Combustible ($)', valor: c => c.gasto_combustible }, { titulo: 'Combustible estimado', valor: c => c.combustible_estimado ? 'Sí' : 'No' },
      { titulo: 'Servicios', valor: c => c.servicios }, { titulo: 'Servicios ($)', valor: c => c.gasto_servicios }, { titulo: 'Multas y siniestros ($)', valor: c => c.gasto_multas ?? null }, { titulo: 'Costo total ($)', valor: c => c.costo_total },
      { titulo: 'Costo por km ($)', valor: c => c.costo_km }, { titulo: 'Km por litro', valor: c => c.km_litro }], filas: vis }]), `costo-vehiculos-${rango[0]}-${rango[1]}.xlsx`)
  }

  return (
    <div>
      <Encabezado titulo="Costo por vehículo" sub="Combustible, servicios, multas y siniestros, entre los kilómetros recorridos. Sirve para ver qué unidad sale cara y cuál conviene cambiar."
        acciones={<>{puedeExportar() && vis.length > 0 && <button className="btn-sec" onClick={excel}><FileSpreadsheet size={16} />Excel</button>}
          {(esAdmin || esSuper) && <button className="btn-sec" onClick={() => setCfg(true)}><Settings2 size={16} />Precio por litro</button>}</>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {PERIODOS.map(([t, f], i) => <button key={t} onClick={() => { setPer(i); setRango(f()) }} className={`rounded-full px-3 py-1.5 text-sm ring-1 transition ${per === i ? 'bg-marca text-[#120D04] ring-marca' : 'ring-stone-300 text-stone-600 hover:ring-marca/60'}`}>{t}</button>)}
        <span className="flex items-center gap-1 text-sm"><input type="date" className="campo !w-auto !py-1.5" value={rango[0]} onChange={e => { setPer(-1); setRango([e.target.value, rango[1]]) }} />–<input type="date" className="campo !w-auto !py-1.5" value={rango[1]} onChange={e => { setPer(-1); setRango([rango[0], e.target.value]) }} /></span>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([[CircleDollarSign, 'Gasto total', $(tot.gas + tot.serv)], [Fuel, 'Combustible', $(tot.gas)], [Wrench, 'Servicios', $(tot.serv)], [Route, 'Costo por km de la flotilla', ckmFlota != null ? $(ckmFlota, 2) : '—']] as const).map(([I, t, v]) => (
          <div key={t} className="tarjeta p-4"><I size={18} className="text-marca" /><p className="cifra mt-2 text-2xl font-semibold">{v}</p><p className="text-[11px] uppercase tracking-wider text-stone-500">{t}</p></div>
        ))}
      </div>

      <div className="relative mb-4"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo pl-10" placeholder="Buscar vehículo, placa, responsable…" value={q} onChange={e => setQ(e.target.value)} /></div>

      {!l ? <Cargando /> : con.length === 0 ? <div className="tarjeta"><Vacio titulo="Sin datos en este periodo" texto="El costo aparece en cuanto haya cargas de combustible, servicios con costo y kilometraje registrado." /></div> : (
        <div className="tarjeta overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wide text-stone-500">
              <th className="px-4 py-2.5">Vehículo</th><th className="px-4 py-2.5 text-right">Km</th><th className="px-4 py-2.5 text-right">Litros · km/l</th>
              <th className="px-4 py-2.5 text-right">Combustible</th><th className="px-4 py-2.5 text-right">Servicios</th><th className="px-4 py-2.5 text-right">Multas</th><th className="px-4 py-2.5 text-right">Total</th><th className="px-4 py-2.5 text-right">$ / km</th>
            </tr></thead>
            <tbody>{con.map(c => {
              const caro = prom != null && c.costo_km != null && c.costo_km > prom * 1.4
              return (
                <tr key={c.activo_id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                  <td className="px-4 py-2.5"><Link to={`/activos/${c.activo_id}`} className="font-medium hover:text-marca">{[c.marca, c.modelo].filter(Boolean).join(' ') || c.descripcion}</Link>
                    <span className="block text-xs text-stone-500"><span className="font-mono">{c.codigo}</span>{c.placa ? ` · ${c.placa}` : ''} · {c.responsable || 'Sin responsable'}</span></td>
                  <td className="cifra px-4 py-2.5 text-right">{n(c.km_recorridos)}</td>
                  <td className="cifra px-4 py-2.5 text-right">{n(c.litros, 1)}<span className="block text-xs text-stone-500">{c.km_litro != null ? `${n(c.km_litro, 1)} km/l` : ''}</span></td>
                  <td className="cifra px-4 py-2.5 text-right">{$(c.gasto_combustible)}{c.combustible_estimado && <span className="block text-[10px] text-stone-400">estimado</span>}</td>
                  <td className="cifra px-4 py-2.5 text-right">{$(c.gasto_servicios)}<span className="block text-xs text-stone-500">{c.servicios ? `${c.servicios} servicio${c.servicios === 1 ? '' : 's'}` : ''}</span></td>
                  <td className="cifra px-4 py-2.5 text-right">{c.gasto_multas ? $(c.gasto_multas) : '—'}<span className="block text-xs text-stone-500">{c.multas ? `${c.multas} incidente${c.multas === 1 ? '' : 's'}` : ''}</span></td>
                  <td className="cifra px-4 py-2.5 text-right font-medium">{$(c.costo_total)}</td>
                  <td className={`cifra px-4 py-2.5 text-right font-semibold ${caro ? 'text-red-600' : ''}`}>{c.costo_km != null ? $(c.costo_km, 2) : '—'}{caro && <span className="block text-[10px] font-normal">40% arriba del promedio</span>}</td>
                </tr>)
            })}</tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-stone-500">Cuando una carga no trae importe, se estima con el precio por litro ({precios ? `gasolina ${$(precios.gasolina, 2)}, diésel ${$(precios.diesel, 2)}` : '…'}). Los servicios cuentan cuando se registra su costo al terminar la orden o en “Servicio hecho”.</p>
      {cfg && precios && <Precios p={precios} onCerrar={() => setCfg(false)} onListo={() => { setCfg(false); cargar() }} />}
    </div>
  )
}

function Precios({ p, onCerrar, onListo }: { p: { gasolina: number; diesel: number }; onCerrar: () => void; onListo: () => void }) {
  const [f, setF] = useState({ g: String(p.gasolina), d: String(p.diesel) }); const [err, setErr] = useState('')
  async function guardar() {
    const { error } = await supabase.rpc('precios_combustible', { p_gasolina: Number(f.g), p_diesel: Number(f.d) })
    if (error) return setErr(mensajeError(error)); onListo()
  }
  return (
    <Modal abierto titulo="Precio por litro (para estimar)" onCerrar={onCerrar} ancho="max-w-sm">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3"><Campo label="Gasolina ($/l)"><input className="campo" inputMode="decimal" value={f.g} onChange={e => setF({ ...f, g: e.target.value })} /></Campo>
          <Campo label="Diésel ($/l)"><input className="campo" inputMode="decimal" value={f.d} onChange={e => setF({ ...f, d: e.target.value })} /></Campo></div>
        {err && <Aviso>{err}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" onClick={guardar}><Check size={15} />Guardar</button></div>
      </div>
    </Modal>
  )
}
