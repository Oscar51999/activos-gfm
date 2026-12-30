import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, FileSpreadsheet, X, ChevronRight as Flecha } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { libroExcel, descargar } from '../lib/excel'
import { Cargando } from './ui'
import { BarrasH, Cifra, fmtPesos } from './Graficas'

/* ¿Qué tipo de unidad o maquinaria cuesta más en mantenimiento preventivo y correctivo?
   Se agrupa por tipo → marca → modelo → año → unidad (tocando un renglón se baja al siguiente nivel). Importes en subtotal, IVA y total. */

type U = { id: string; codigo: string; numero_economico: string | null; descripcion: string; categoria: string; marca: string | null; modelo: string | null; empresa_id: string; anio: number | null }
type Mov = { activo_id: string; clase: 'preventivo' | 'correctivo' | 'llantas' | 'baterias'; sub: number; iva: number; total: number; mo: number; piezas: number }
type Nivel = 'categoria' | 'marca' | 'modelo' | 'anio' | 'unidad'
const NIVELES: { k: Nivel; t: string }[] = [{ k: 'categoria', t: 'Tipo de unidad' }, { k: 'marca', t: 'Marca' }, { k: 'modelo', t: 'Modelo' }, { k: 'anio', t: 'Año' }, { k: 'unidad', t: 'Unidad' }]
const valorDe = (u: U, n: Nivel) => n === 'categoria' ? u.categoria || 'Sin tipo' : n === 'marca' ? u.marca || 'Sin marca' : n === 'modelo' ? u.modelo || 'Sin modelo' : n === 'anio' ? (u.anio ? String(u.anio) : 'Sin año') : `${u.numero_economico || u.codigo} · ${[u.marca, u.modelo].filter(Boolean).join(' ') || u.descripcion}`
type Orden = 'total' | 'preventivo' | 'correctivo' | 'promedio'
const n2 = (x: unknown) => Number(x ?? 0) || 0

export default function ReporteCostos() {
  const [anio, setAnio] = useState<number | 'todo'>(new Date().getFullYear())
  const [empresa, setEmpresa] = useState('')
  const [nivel, setNivel] = useState<Nivel>('categoria')
  const [filtros, setFiltros] = useState<Partial<Record<Nivel, string>>>({})
  const [orden, setOrden] = useState<Orden>('total')
  const [unidades, setUnidades] = useState<U[] | null>(null)
  const [movs, setMovs] = useState<Mov[] | null>(null)
  const [emps, setEmps] = useState<{ id: string; nombre: string }[]>([])

  useEffect(() => {
    supabase.from('empresas').select('id,nombre').order('nombre').then(({ data }) => setEmps((data as { id: string; nombre: string }[]) ?? []))
    Promise.all([
      supabase.from('v_activos').select('id,codigo,numero_economico,descripcion,categoria,marca,modelo,empresa_id').eq('es_vehiculo', true).limit(5000),
      supabase.from('activo_vehiculo').select('activo_id,anio').limit(5000),
    ]).then(([a, v]) => { const an = new Map(((v.data as { activo_id: string; anio: number | null }[]) ?? []).map(x => [x.activo_id, x.anio])); setUnidades(((a.data as Omit<U, 'anio'>[]) ?? []).map(u => ({ ...u, anio: an.get(u.id) ?? null }))) })
  }, [])
  useEffect(() => {
    setMovs(null)
    const desde = anio === 'todo' ? '2000-01-01' : `${anio}-01-01`, hasta = anio === 'todo' ? '2100-12-31' : `${anio}-12-31`
    Promise.all([
      supabase.from('ordenes_trabajo').select('activo_id,tipo,costo,iva,total,costo_mano_obra,costo_refacciones,costo_piezas,fecha_realizado,fecha_fin').eq('estatus', 'terminada').not('costo', 'is', null).limit(20000),
      supabase.from('llantas_cambios').select('activo_id,costo,iva,total').gte('fecha', desde).lte('fecha', hasta).limit(20000),
      supabase.from('baterias_cambios').select('activo_id,costo,iva,total').gte('fecha', desde).lte('fecha', hasta).limit(20000),
    ]).then(([o, l, b]) => {
      type R = Record<string, unknown>
      const enRango = (r: R) => { const f = String(r.fecha_realizado ?? r.fecha_fin ?? '').slice(0, 10); return f >= desde && f <= hasta }
      setMovs([
        ...((o.data as R[]) ?? []).filter(enRango).map(r => ({ activo_id: String(r.activo_id), clase: r.tipo as 'preventivo' | 'correctivo', sub: n2(r.costo), iva: n2(r.iva), total: n2(r.total ?? r.costo), mo: n2(r.costo_mano_obra), piezas: n2(r.costo_refacciones) + n2(r.costo_piezas) })),
        ...((l.data as R[]) ?? []).map(r => ({ activo_id: String(r.activo_id), clase: 'llantas' as const, sub: n2(r.costo), iva: n2(r.iva), total: n2(r.total ?? r.costo), mo: 0, piezas: n2(r.costo) })),
        ...((b.data as R[]) ?? []).map(r => ({ activo_id: String(r.activo_id), clase: 'baterias' as const, sub: n2(r.costo), iva: n2(r.iva), total: n2(r.total ?? r.costo), mo: 0, piezas: n2(r.costo) })),
      ])
    })
  }, [anio])

  const grupos = useMemo(() => {
    if (!unidades || !movs) return []
    const us = unidades.filter(u => (!empresa || u.empresa_id === empresa) && (Object.entries(filtros) as [Nivel, string][]).every(([k, v]) => valorDe(u, k) === v))
    const porU = new Map<string, Mov[]>(); for (const m of movs) porU.set(m.activo_id, [...(porU.get(m.activo_id) ?? []), m])
    const g = new Map<string, { k: string; unidades: number; conGasto: number; ids: string[]; prev: number; nPrev: number; corr: number; nCorr: number; llantas: number; baterias: number; mo: number; piezas: number; sub: number; iva: number; total: number; prevTotal: number; corrTotal: number }>()
    for (const u of us) {
      const k = valorDe(u, nivel), x = g.get(k) ?? { k, unidades: 0, conGasto: 0, ids: [], prev: 0, nPrev: 0, corr: 0, nCorr: 0, llantas: 0, baterias: 0, mo: 0, piezas: 0, sub: 0, iva: 0, total: 0, prevTotal: 0, corrTotal: 0 }
      x.unidades++; x.ids.push(u.id)
      const ms = porU.get(u.id) ?? []; if (ms.length) x.conGasto++
      for (const m of ms) {
        x.sub += m.sub; x.iva += m.iva; x.total += m.total; x.mo += m.mo; x.piezas += m.piezas
        if (m.clase === 'preventivo') { x.prev += m.sub; x.prevTotal += m.total; x.nPrev++ } else if (m.clase === 'correctivo') { x.corr += m.sub; x.corrTotal += m.total; x.nCorr++ } else if (m.clase === 'llantas') x.llantas += m.sub; else x.baterias += m.sub
      }
      g.set(k, x)
    }
    const val = (x: { total: number; prevTotal: number; corrTotal: number; unidades: number }) => orden === 'total' ? x.total : orden === 'preventivo' ? x.prevTotal : orden === 'correctivo' ? x.corrTotal : x.total / Math.max(1, x.unidades)
    return [...g.values()].sort((a, b) => val(b) - val(a))
  }, [unidades, movs, empresa, filtros, nivel, orden])

  if (!unidades || !movs) return <Cargando />
  const idx = NIVELES.findIndex(x => x.k === nivel)
  const bajar = (k: string) => { if (nivel === 'unidad') return; setFiltros(f => ({ ...f, [nivel]: k })); setNivel(NIVELES[idx + 1].k) }
  const tot = grupos.reduce((t, x) => ({ sub: t.sub + x.sub, iva: t.iva + x.iva, total: t.total + x.total, prev: t.prev + x.prevTotal, corr: t.corr + x.corrTotal, u: t.u + x.unidades }), { sub: 0, iva: 0, total: 0, prev: 0, corr: 0, u: 0 })
  const titulo = NIVELES[idx].t
  const unidadPorClave = (k: string) => unidades.find(u => valorDe(u, 'unidad') === k)
  const excel = () => descargar(libroExcel<typeof grupos[number]>([{ nombre: 'Costos por unidad', titulo: `Costo de mantenimiento por ${titulo.toLowerCase()} · ${anio === 'todo' ? 'todos los años' : anio}${Object.keys(filtros).length ? ' · ' + Object.values(filtros).join(' / ') : ''}`, filas: grupos, columnas: [
    { titulo, valor: x => x.k, ancho: 34 }, { titulo: 'Unidades', valor: x => x.unidades, ancho: 9 }, { titulo: 'Órdenes preventivas', valor: x => x.nPrev, ancho: 10 }, { titulo: 'Preventivo subtotal', valor: x => Math.round(x.prev * 100) / 100, ancho: 14 },
    { titulo: 'Órdenes correctivas', valor: x => x.nCorr, ancho: 10 }, { titulo: 'Correctivo subtotal', valor: x => Math.round(x.corr * 100) / 100, ancho: 14 }, { titulo: 'Llantas subtotal', valor: x => Math.round(x.llantas * 100) / 100, ancho: 12 }, { titulo: 'Baterías subtotal', valor: x => Math.round(x.baterias * 100) / 100, ancho: 12 },
    { titulo: 'Mano de obra', valor: x => Math.round(x.mo * 100) / 100, ancho: 12 }, { titulo: 'Piezas', valor: x => Math.round(x.piezas * 100) / 100, ancho: 12 },
    { titulo: 'Subtotal', valor: x => Math.round(x.sub * 100) / 100, ancho: 13 }, { titulo: 'IVA', valor: x => Math.round(x.iva * 100) / 100, ancho: 12 }, { titulo: 'Total', valor: x => Math.round(x.total * 100) / 100, ancho: 13 },
    { titulo: 'Total promedio por unidad', valor: x => Math.round((x.total / Math.max(1, x.unidades)) * 100) / 100, ancho: 14 }, { titulo: '% correctivo', valor: x => x.prev + x.corr ? Math.round((x.corr / (x.prev + x.corr)) * 100) : '', ancho: 10 },
  ] }]), `costos-mantenimiento-${titulo.toLowerCase().replace(/\s+/g, '-')}-${anio}.xlsx`)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button className="btn-sec !px-2 !py-1.5" onClick={() => setAnio(a => (a === 'todo' ? new Date().getFullYear() : a - 1))} aria-label="Año anterior"><ChevronLeft size={16} /></button>
          <span className="cifra w-20 text-center text-lg font-semibold">{anio === 'todo' ? 'Todo' : anio}</span>
          <button className="btn-sec !px-2 !py-1.5" onClick={() => setAnio(a => (a === 'todo' ? new Date().getFullYear() : a + 1))} aria-label="Año siguiente"><ChevronRight size={16} /></button>
          <button className={`ml-1 rounded-full px-3 py-1 text-xs ${anio === 'todo' ? 'bg-marca text-[#120D04]' : 'bg-stone-100 text-stone-600'}`} onClick={() => setAnio(anio === 'todo' ? new Date().getFullYear() : 'todo')}>Todos los años</button>
        </div>
        <select className="campo !w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)}><option value="">Todas las empresas</option>{emps.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
        <select className="campo !w-auto" value={nivel} onChange={e => setNivel(e.target.value as Nivel)} aria-label="Agrupar por">{NIVELES.map(x => <option key={x.k} value={x.k}>Agrupar por {x.t.toLowerCase()}</option>)}</select>
        <select className="campo !w-auto" value={orden} onChange={e => setOrden(e.target.value as Orden)} aria-label="Ordenar por"><option value="total">Mayor costo total</option><option value="preventivo">Mayor costo preventivo</option><option value="correctivo">Mayor costo correctivo</option><option value="promedio">Mayor costo por unidad</option></select>
        <button className="btn-sec ml-auto" onClick={excel}><FileSpreadsheet size={16} />Excel</button>
      </div>
      {Object.keys(filtros).length > 0 && <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button className="rounded-full bg-stone-100 px-3 py-1 text-stone-600 hover:text-tinta" onClick={() => { setFiltros({}); setNivel('categoria') }}>Todo</button>
        {(Object.entries(filtros) as [Nivel, string][]).map(([k, v]) => <span key={k} className="inline-flex items-center gap-1"><Flecha size={12} className="text-stone-400" /><span className="inline-flex items-center gap-1 rounded-full bg-marca/15 px-3 py-1">{NIVELES.find(x => x.k === k)!.t}: <b>{v}</b><button onClick={() => { const f = { ...filtros }; const ks = NIVELES.map(x => x.k); for (const kk of ks.slice(ks.indexOf(k))) delete f[kk]; setFiltros(f); setNivel(k) }} aria-label="Quitar filtro"><X size={12} /></button></span></span>)}
      </div>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra titulo="Total con IVA" valor={fmtPesos(tot.total)} nota={`Subtotal ${fmtPesos(tot.sub)} · IVA ${fmtPesos(tot.iva)}`} />
        <Cifra titulo="Preventivo (con IVA)" valor={fmtPesos(tot.prev)} nota={`${tot.prev + tot.corr ? Math.round((tot.prev / (tot.prev + tot.corr)) * 100) : 0}% de las órdenes`} tono="verde" />
        <Cifra titulo="Correctivo (con IVA)" valor={fmtPesos(tot.corr)} nota={`${tot.prev + tot.corr ? Math.round((tot.corr / (tot.prev + tot.corr)) * 100) : 0}% de las órdenes`} tono={tot.corr > tot.prev ? 'rojo' : undefined} />
        <Cifra titulo="Promedio por unidad" valor={fmtPesos(tot.total / Math.max(1, tot.u))} nota={`${tot.u} unidades`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <BarrasH titulo={`Correctivo por ${titulo.toLowerCase()} (con IVA)`} datos={grupos.map(x => ({ etiqueta: x.k, valor: x.corrTotal }))} formato={fmtPesos} onClick={d => bajar(d.etiqueta)} vacio="Sin correctivos en el periodo." />
        <BarrasH titulo={`Preventivo por ${titulo.toLowerCase()} (con IVA)`} datos={grupos.map(x => ({ etiqueta: x.k, valor: x.prevTotal }))} formato={fmtPesos} onClick={d => bajar(d.etiqueta)} vacio="Sin preventivos en el periodo." />
      </div>
      <div className="tarjeta overflow-x-auto">
        <table className="w-full min-w-[1150px] text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wider text-stone-500">
            <th className="p-2 pl-4">{titulo}</th><th className="p-2 text-right">Unid.</th><th className="p-2 text-right">Preventivo</th><th className="p-2 text-right">Correctivo</th><th className="p-2 text-right">Llantas</th><th className="p-2 text-right">Baterías</th>
            <th className="p-2 text-right">Mano de obra</th><th className="p-2 text-right">Piezas</th><th className="p-2 text-right">Subtotal</th><th className="p-2 text-right">IVA</th><th className="p-2 text-right">Total</th><th className="p-2 text-right">Por unidad</th><th className="p-2 pr-4 text-right">% correctivo</th></tr></thead>
          <tbody className="divide-y divide-stone-100">
            {grupos.length === 0 && <tr><td colSpan={13} className="p-6 text-center text-stone-500">Sin unidades con estos filtros.</td></tr>}
            {grupos.map(x => { const pc = x.prev + x.corr ? Math.round((x.corr / (x.prev + x.corr)) * 100) : null; const u = nivel === 'unidad' ? unidadPorClave(x.k) : null; return (
              <tr key={x.k} onClick={() => bajar(x.k)} className={`${nivel !== 'unidad' ? 'cursor-pointer' : ''} hover:bg-marca/5`}>
                <td className="max-w-[18rem] p-2 pl-4">{u ? <Link to={`/activos/${u.id}/reporte`} className="truncate text-marca hover:underline" onClick={e => e.stopPropagation()}>{x.k}</Link> : <span className="flex items-center gap-1 truncate font-medium">{x.k}<Flecha size={13} className="shrink-0 text-stone-400" /></span>}<span className="block text-[11px] text-stone-500">{x.nPrev} preventivas · {x.nCorr} correctivas</span></td>
                <td className="cifra p-2 text-right">{x.unidades}</td>
                <td className="cifra p-2 text-right">{fmtPesos(x.prev)}</td><td className={`cifra p-2 text-right ${x.corr > x.prev ? 'font-semibold text-red-700' : ''}`}>{fmtPesos(x.corr)}</td>
                <td className="cifra p-2 text-right">{fmtPesos(x.llantas)}</td><td className="cifra p-2 text-right">{fmtPesos(x.baterias)}</td>
                <td className="cifra p-2 text-right">{fmtPesos(x.mo)}</td><td className="cifra p-2 text-right">{fmtPesos(x.piezas)}</td>
                <td className="cifra p-2 text-right">{fmtPesos(x.sub)}</td><td className="cifra p-2 text-right text-stone-500">{fmtPesos(x.iva)}</td><td className="cifra p-2 text-right font-semibold">{fmtPesos(x.total)}</td>
                <td className="cifra p-2 text-right">{fmtPesos(x.total / Math.max(1, x.unidades))}</td>
                <td className={`cifra p-2 pr-4 text-right ${pc != null && pc > 50 ? 'text-red-700' : ''}`}>{pc != null ? `${pc}%` : '—'}</td>
              </tr>) })}
          </tbody>
          <tfoot><tr className="border-t-2 border-stone-200 text-xs font-semibold"><td className="p-2 pl-4">Total</td><td className="cifra p-2 text-right">{tot.u}</td><td colSpan={6} /><td className="cifra p-2 text-right">{fmtPesos(tot.sub)}</td><td className="cifra p-2 text-right">{fmtPesos(tot.iva)}</td><td className="cifra p-2 text-right">{fmtPesos(tot.total)}</td><td colSpan={2} /></tr></tfoot>
        </table>
      </div>
      <p className="text-xs text-stone-500">Columnas de preventivo, correctivo, llantas, baterías, mano de obra y piezas en subtotal (sin IVA). Toca un renglón o una barra para bajar de nivel: tipo → marca → modelo → año → unidad. El año de cada unidad sale de su ficha de vehículo.</p>
    </div>
  )
}
