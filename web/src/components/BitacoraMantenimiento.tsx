import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, FileSpreadsheet, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { libroExcel, descargar } from '../lib/excel'
import { nombresUsuarios } from '../lib/nombresUsuarios'
import { ORIGENES, type Revision, type PiezaComprada } from '../lib/mantenimiento'
import { Cargando } from './ui'
import { Cifra, BarrasH, fmtPesos, type Dato } from './Graficas'

/* Bitácora de mantenimiento: cuándo se hizo cada trabajo, cuándo se registró, quién lo registró y qué tan completa quedó la captura. */

type Fila = { id: string; folio: string; activo_id: string; empresa_id: string; tipo: 'preventivo' | 'correctivo'; origen: string | null; sistemas: string[]; revisiones: Revision[]; piezas: PiezaComprada[]
  titulo: string; estatus: string; fecha_programada: string | null; fecha_realizado: string | null; cerrado_at: string | null; cerrado_por: string | null; created_at: string; lectura: number | null
  costo: number | null; iva: number | null; total: number | null; costo_mano_obra: number | null; costo_refacciones: number | null; costo_piezas: number | null; costo_externo: number | null; hh_reales: number | null; tecnico_id: string | null; proveedor_id: string | null
  fotos_antes: string[]; fotos_despues: string[]; dano_id: string | null; responsable: string | null
  activos: { codigo: string; numero_economico: string | null; descripcion: string; categorias: { nombre: string; es_vehiculo: boolean } | null; marcas: { nombre: string } | null; modelos: { nombre: string } | null } | null
  tecnico: { nombres: string; apellidos: string | null } | null; proveedores: { nombre: string } | null }
const SEL = 'id,folio,activo_id,empresa_id,tipo,origen,sistemas,revisiones,piezas,titulo,estatus,fecha_programada,fecha_realizado,cerrado_at,cerrado_por,created_at,lectura,costo,iva,total,costo_mano_obra,costo_refacciones,costo_piezas,costo_externo,hh_reales,tecnico_id,proveedor_id,fotos_antes,fotos_despues,dano_id,responsable,'
  + 'activos(codigo,numero_economico,descripcion,categorias(nombre,es_vehiculo),marcas(nombre),modelos(nombre)),tecnico:empleados!ordenes_trabajo_tecnico_id_fkey(nombres,apellidos),proveedores(nombre)'
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const local = (ts: string) => new Date(ts).toLocaleDateString('en-CA')
const fc = (f: string | null) => f ? new Date(f.length === 10 ? f + 'T12:00' : f).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: '2-digit' }) : '—'

/** Qué le falta a la captura de una orden terminada. */
export function faltantes(o: Fila): { faltan: string[]; total: number } {
  const reglas: [string, boolean][] = [
    ['Origen', !!o.origen],
    ['Qué se atendió', (o.sistemas ?? []).length > 0],
    ['Técnico o taller', !!(o.tecnico_id || o.proveedor_id || o.responsable)],
    ['Costo', (o.costo ?? 0) > 0],
    ['Fecha realizado', !!o.fecha_realizado],
    ['Fotos', (o.fotos_antes?.length ?? 0) + (o.fotos_despues?.length ?? 0) > 0],
  ]
  if (o.activos?.categorias?.es_vehiculo) reglas.push(['Kilometraje / horómetro', o.lectura != null])
  if ((o.revisiones ?? []).length) reglas.push(['Resultado de revisiones', (o.revisiones ?? []).every(r => !!r.resultado)])
  if (o.tipo === 'correctivo') reglas.push(['Qué falló', !!o.dano_id])
  return { faltan: reglas.filter(r => !r[1]).map(r => r[0]), total: reglas.length }
}

export default function BitacoraMantenimiento({ q }: { q: string }) {
  const [anio, setAnio] = useState(new Date().getFullYear())
  const [mes, setMes] = useState(-1)
  const [tipo, setTipo] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [soloInc, setSoloInc] = useState(false)
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [emps, setEmps] = useState<{ id: string; nombre: string }[]>([])
  const [nombres, setNombres] = useState<Record<string, string>>({})
  useEffect(() => { supabase.from('empresas').select('id,nombre').order('nombre').then(({ data }) => setEmps((data as { id: string; nombre: string }[]) ?? [])); nombresUsuarios().then(setNombres) }, [])
  useEffect(() => {
    setFilas(null)
    supabase.from('ordenes_trabajo').select(SEL).eq('estatus', 'terminada').gte('fecha_realizado', `${anio}-01-01`).lte('fecha_realizado', `${anio}-12-31`).order('fecha_realizado', { ascending: false }).limit(5000)
      .then(({ data }) => setFilas((data as unknown as Fila[]) ?? []))
  }, [anio])

  const datos = useMemo(() => (filas ?? []).map(o => {
    const reg = o.cerrado_at ? local(o.cerrado_at) : null
    const retraso = reg && o.fecha_realizado ? Math.max(0, Math.round((Date.parse(reg) - Date.parse(o.fecha_realizado)) / 864e5)) : null
    const f = faltantes(o)
    return { o, reg, retraso, ...f, calidad: Math.round(((f.total - f.faltan.length) / f.total) * 100) }
  }), [filas])
  if (!filas) return <Cargando />
  const t = q.trim().toLowerCase()
  const vis = datos.filter(d => (mes < 0 || Number(d.o.fecha_realizado!.slice(5, 7)) - 1 === mes) && (!tipo || d.o.tipo === tipo) && (!empresa || d.o.empresa_id === empresa) && (!soloInc || d.faltan.length > 0)
    && (!t || [d.o.folio, d.o.titulo, d.o.activos?.codigo, d.o.activos?.numero_economico, d.o.activos?.descripcion, ...(d.o.sistemas ?? [])].some(x => x?.toLowerCase().includes(t))))
  const n = vis.length || 1
  const mismoDia = vis.filter(d => d.retraso === 0).length, tarde = vis.filter(d => (d.retraso ?? 0) > 3).length
  const promRetraso = vis.filter(d => d.retraso != null).reduce((s, d) => s + d.retraso!, 0) / Math.max(1, vis.filter(d => d.retraso != null).length)
  const calidad = Math.round(vis.reduce((s, d) => s + d.calidad, 0) / n)
  const completas = vis.filter(d => !d.faltan.length).length
  const porCampo: Dato[] = Object.entries(vis.flatMap(d => d.faltan).reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {})).map(([etiqueta, valor]) => ({ etiqueta, valor }))
  const porCapturista: Dato[] = Object.entries(vis.reduce<Record<string, { n: number; cal: number; ret: number }>>((m, d) => { const k = d.o.cerrado_por ? nombres[d.o.cerrado_por] ?? 'Usuario' : 'Sin dato'; const x = m[k] ?? { n: 0, cal: 0, ret: 0 }; x.n++; x.cal += d.calidad; x.ret += d.retraso ?? 0; m[k] = x; return m }, {}))
    .map(([k, x]) => ({ etiqueta: k, valor: Math.round(x.cal / x.n), nota: `${x.n} órdenes · ${(x.ret / x.n).toFixed(1)} días de retraso promedio` }))
  const unidad = (o: Fila) => `${o.activos?.numero_economico || o.activos?.codigo || ''} · ${[o.activos?.marcas?.nombre, o.activos?.modelos?.nombre].filter(Boolean).join(' ') || o.activos?.descripcion || ''}`
  const quien = (o: Fila) => o.tecnico ? [o.tecnico.nombres, o.tecnico.apellidos].filter(Boolean).join(' ') : o.proveedores?.nombre ?? o.responsable ?? ''
  const excel = () => descargar(libroExcel<typeof vis[number]>([{ nombre: `Bitácora ${anio}`, titulo: `Bitácora de mantenimiento · ${anio}`, filas: vis, columnas: [
    { titulo: 'Folio', valor: d => d.o.folio, ancho: 11 }, { titulo: 'Unidad', valor: d => unidad(d.o), ancho: 30 }, { titulo: 'Tipo', valor: d => d.o.tipo, ancho: 11 }, { titulo: 'Origen', valor: d => d.o.origen ? ORIGENES[d.o.origen] : '', ancho: 16 },
    { titulo: 'Qué se atendió', valor: d => (d.o.sistemas ?? []).join(', '), ancho: 34 }, { titulo: 'Revisiones', valor: d => (d.o.revisiones ?? []).map(r => `${r.sistema}: ${r.resultado ?? 'sin resultado'}${r.proxima_fecha ? ` (próx. ${r.proxima_fecha})` : ''}`).join('; '), ancho: 40 },
    { titulo: 'Realizado', valor: d => d.o.fecha_realizado ?? '', ancho: 12 }, { titulo: 'Registrado', valor: d => d.o.cerrado_at ? new Date(d.o.cerrado_at).toLocaleString('es-MX') : '', ancho: 20 }, { titulo: 'Días de retraso', valor: d => d.retraso ?? '', ancho: 10 },
    { titulo: 'Registró', valor: d => d.o.cerrado_por ? nombres[d.o.cerrado_por] ?? '' : '', ancho: 22 }, { titulo: 'Técnico / taller', valor: d => quien(d.o), ancho: 22 }, { titulo: 'Lectura', valor: d => d.o.lectura ?? '', ancho: 10 },
    { titulo: 'Mano de obra', valor: d => d.o.costo_mano_obra ?? '', ancho: 12 }, { titulo: 'Piezas', valor: d => (d.o.costo_refacciones ?? 0) + (d.o.costo_piezas ?? 0) || '', ancho: 12 }, { titulo: 'Externo', valor: d => d.o.costo_externo ?? '', ancho: 12 }, { titulo: 'Subtotal', valor: d => d.o.costo ?? '', ancho: 12 }, { titulo: 'IVA', valor: d => d.o.iva ?? '', ancho: 11 }, { titulo: 'Total', valor: d => d.o.total ?? d.o.costo ?? '', ancho: 12 },
    { titulo: 'Calidad %', valor: d => d.calidad, ancho: 9 }, { titulo: 'Le falta', valor: d => d.faltan.join(', '), ancho: 34 },
  ] }]), `bitacora-mantenimiento-${anio}.xlsx`)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1"><button className="btn-sec !px-2 !py-1.5" onClick={() => setAnio(anio - 1)} aria-label="Año anterior"><ChevronLeft size={16} /></button><span className="cifra w-14 text-center text-lg font-semibold">{anio}</span><button className="btn-sec !px-2 !py-1.5" onClick={() => setAnio(anio + 1)} aria-label="Año siguiente"><ChevronRight size={16} /></button></div>
        <select className="campo !w-auto" value={mes} onChange={e => setMes(Number(e.target.value))}><option value={-1}>Todo el año</option>{MESES.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>
        <select className="campo !w-auto" value={tipo} onChange={e => setTipo(e.target.value)}><option value="">Preventivo y correctivo</option><option value="preventivo">Preventivo</option><option value="correctivo">Correctivo</option></select>
        <select className="campo !w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)}><option value="">Todas las empresas</option>{emps.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
        <label className="inline-flex items-center gap-1.5 text-xs text-stone-500"><input type="checkbox" checked={soloInc} onChange={e => setSoloInc(e.target.checked)} />Solo incompletas</label>
        <button className="btn-sec ml-auto" onClick={excel}><FileSpreadsheet size={16} />Excel</button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra titulo="Calidad de captura" valor={vis.length ? `${calidad}%` : '—'} nota={`${completas} de ${vis.length} órdenes completas`} tono={calidad >= 85 ? 'verde' : calidad >= 65 ? 'ambar' : 'rojo'} />
        <Cifra titulo="Registradas el mismo día" valor={vis.length ? `${Math.round((mismoDia / n) * 100)}%` : '—'} nota={`${mismoDia} de ${vis.length}`} tono={mismoDia / n >= 0.8 ? 'verde' : 'ambar'} />
        <Cifra titulo="Retraso promedio de captura" valor={vis.length ? `${promRetraso.toFixed(1)} días` : '—'} nota={`${tarde} registradas más de 3 días tarde`} tono={promRetraso > 3 ? 'rojo' : promRetraso > 1 ? 'ambar' : 'verde'} />
        <Cifra titulo="Órdenes en la bitácora" valor={String(vis.length)} nota={`${vis.filter(d => d.o.tipo === 'preventivo').length} preventivas · ${vis.filter(d => d.o.tipo === 'correctivo').length} correctivas · ${fmtPesos(vis.reduce((s, d) => s + (d.o.total ?? d.o.costo ?? 0), 0))} con IVA`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <BarrasH titulo="Lo que más falta capturar" datos={porCampo} vacio="Todo completo." />
        <BarrasH titulo="Calidad por quien registra (%)" datos={porCapturista} formato={v => `${v}%`} vacio="Sin registros." />
      </div>
      <div className="tarjeta overflow-x-auto">
        <table className="w-full min-w-[1100px] text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wider text-stone-500"><th className="p-2 pl-4">Orden · unidad</th><th className="p-2">Tipo · origen</th><th className="p-2">Qué se atendió</th><th className="p-2">Realizado</th><th className="p-2">Registrado</th><th className="p-2">Registró</th><th className="p-2 text-right">M. obra</th><th className="p-2 text-right">Piezas</th><th className="p-2 text-right">Subtotal</th><th className="p-2 text-right">IVA</th><th className="p-2 text-right">Total</th><th className="p-2 pr-4">Captura</th></tr></thead>
          <tbody className="divide-y divide-stone-100">
            {vis.length === 0 && <tr><td colSpan={12} className="p-6 text-center text-stone-500"><Search size={16} className="mr-1 inline" />No hay órdenes terminadas con estos filtros.</td></tr>}
            {vis.slice(0, 600).map(({ o, reg, retraso, faltan, calidad: c }) => (
              <tr key={o.id} className="align-top hover:bg-marca/5">
                <td className="max-w-[16rem] p-2 pl-4"><Link to={`/mantenimiento/ot/${o.id}`} className="font-mono text-[11px] text-marca hover:underline">{o.folio}</Link><p className="truncate text-xs">{unidad(o)}</p><p className="truncate text-[11px] text-stone-500">{quien(o)}</p></td>
                <td className="p-2 text-xs"><span className={`rounded-full px-2 py-0.5 text-[10px] ${o.tipo === 'preventivo' ? 'bg-sky-50 text-sky-700' : 'bg-amber-50 text-amber-800'}`}>{o.tipo}</span><p className={`mt-1 ${o.origen ? '' : 'text-red-700'}`}>{o.origen ? ORIGENES[o.origen] : 'sin origen'}</p></td>
                <td className="max-w-[14rem] p-2 text-xs">{(o.sistemas ?? []).join(', ') || <span className="text-red-700">sin capturar</span>}{(o.revisiones ?? []).length > 0 && <p className="text-[11px] text-stone-500">Revisó: {(o.revisiones ?? []).map(r => `${r.sistema}${r.resultado ? '' : ' (?)'}`).join(', ')}</p>}</td>
                <td className="cifra whitespace-nowrap p-2 text-xs">{fc(o.fecha_realizado)}</td>
                <td className="cifra whitespace-nowrap p-2 text-xs">{fc(reg)}{retraso != null && retraso > 0 && <p className={retraso > 3 ? 'text-red-700' : 'text-amber-700'}>+{retraso} día{retraso === 1 ? '' : 's'}</p>}</td>
                <td className="max-w-[9rem] truncate p-2 text-xs">{o.cerrado_por ? nombres[o.cerrado_por] ?? '—' : '—'}</td>
                <td className="cifra p-2 text-right text-xs">{o.costo_mano_obra ? fmtPesos(o.costo_mano_obra) : '—'}</td>
                <td className="cifra p-2 text-right text-xs">{(o.costo_refacciones ?? 0) + (o.costo_piezas ?? 0) ? fmtPesos((o.costo_refacciones ?? 0) + (o.costo_piezas ?? 0)) : '—'}</td>
                <td className="cifra p-2 text-right text-xs">{o.costo ? fmtPesos(o.costo) : '—'}</td><td className="cifra p-2 text-right text-xs text-stone-500">{o.iva ? fmtPesos(o.iva) : '—'}</td><td className="cifra p-2 text-right text-xs font-semibold">{o.total ?? o.costo ? fmtPesos(o.total ?? o.costo ?? 0) : '—'}</td>
                <td className="p-2 pr-4 text-xs"><span className={`cifra font-semibold ${c >= 85 ? 'text-emerald-700' : c >= 65 ? 'text-amber-700' : 'text-red-700'}`}>{c}%</span>{faltan.length > 0 && <p className="max-w-[12rem] text-[11px] text-stone-500">Falta: {faltan.join(', ')}</p>}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-stone-500">“Realizado” es el día en que se hizo el trabajo (lo escribe quien termina la orden). “Registrado” es cuándo se capturó en el sistema y quién lo hizo; la diferencia es el retraso de captura.</p>
    </div>
  )
}
