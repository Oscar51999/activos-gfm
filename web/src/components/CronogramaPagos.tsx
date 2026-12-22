import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search, FileSpreadsheet, CalendarClock, AlertTriangle, CircleDollarSign, FileWarning, Check } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { libroExcel, descargar } from '../lib/excel'
import { Cargando } from './ui'
import { TIPOS_PAGO, PERIODOS, dinero, etiquetaFiscal, RegistrarPago, type Pago } from './InmuebleExtras'
import type { Inmueble } from '../pages/Inmuebles'

/** Columnas del pago sin el comprobante (que es pesado). */
const SEL = 'id,inmueble_id,empresa_id,concepto,tipo,proveedor,cuenta,periodicidad,monto,fecha_limite,pagado,pagado_at,notas,referencia_pago,fiscal,dia_limite'
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const finDeMes = (y: number, m: number) => new Date(y, m + 1, 0).getDate()
const hoyIso = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()) }
const dias = (f: string) => Math.round((new Date(f + 'T12:00').getTime() - new Date(hoyIso() + 'T12:00').getTime()) / 864e5)

/** Cada pago del año: uno real (registrado) o uno calculado por la periodicidad. */
type Celda = { fecha: string; monto: number | null; real?: Pago; estado: 'pagado' | 'vencido' | 'pronto' | 'pendiente' | 'calculado' | 'sin_registro' }
type Serie = { k: string; inm: Inmueble; concepto: string; tipo: string; proveedor: string | null; cuenta: string | null; periodicidad: string; monto: number | null; fiscal: boolean | null
  sinDia?: boolean; deRenta?: boolean; celdas: (Celda | null)[] }

function estadoDe(fecha: string, real?: Pago): Celda['estado'] {
  if (real?.pagado) return 'pagado'
  const d = dias(fecha)
  if (real) return d < 0 ? 'vencido' : d <= 7 ? 'pronto' : 'pendiente'
  return d < 0 ? 'sin_registro' : d <= 7 ? 'pronto' : 'calculado'
}
const ESTILO: Record<Celda['estado'], { c: string; t: string }> = {
  pagado: { c: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30', t: 'Pagado' },
  vencido: { c: 'bg-red-500/15 text-red-700 border-red-500/40 font-semibold', t: 'Vencido sin pagar' },
  pronto: { c: 'bg-amber-400/20 text-amber-800 border-amber-500/40 font-semibold', t: 'Vence en 7 días o menos' },
  pendiente: { c: 'bg-marca/10 text-tinta border-marca/40', t: 'Por pagar (registrado)' },
  calculado: { c: 'border-dashed border-stone-300 text-stone-500', t: 'Calculado por la periodicidad' },
  sin_registro: { c: 'border-dashed border-stone-200 text-stone-400 opacity-60', t: 'Ya pasó, sin registro de pago' },
}

/** Arma las series del año: los pagos registrados más los que tocan según cada cuándo se pagan. */
function armarSeries(pagos: Pago[], inmuebles: Inmueble[], anio: number): Serie[] {
  const porInm = new Map(inmuebles.map(i => [i.id, i]))
  const grupos = new Map<string, Pago[]>()
  for (const p of pagos) { if (!porInm.has(p.inmueble_id)) continue; const k = `${p.inmueble_id}|${p.concepto.trim().toLowerCase()}`; grupos.set(k, [...(grupos.get(k) ?? []), p]) }
  const series: Serie[] = []
  for (const [k, ps] of grupos) {
    ps.sort((a, b) => a.fecha_limite.localeCompare(b.fecha_limite))
    const ult = ps[ps.length - 1], paso = PERIODOS[ult.periodicidad]?.[1] ?? 0
    const ancla = new Date(ult.fecha_limite + 'T12:00'), dia = ult.dia_limite ?? ancla.getDate()
    const celdas: (Celda | null)[] = Array(12).fill(null)
    for (let m = 0; m < 12; m++) {
      const real = ps.filter(p => p.fecha_limite.startsWith(iso(anio, m, 1).slice(0, 7))).sort((a, b) => Number(a.pagado) - Number(b.pagado))[0]
      if (real) { celdas[m] = { fecha: real.fecha_limite, monto: real.monto, real, estado: estadoDe(real.fecha_limite, real) }; continue }
      if (!paso) continue
      const dif = (anio - ancla.getFullYear()) * 12 + (m - ancla.getMonth())
      if (((dif % paso) + paso) % paso !== 0) continue
      const f = iso(anio, m, Math.min(dia, finDeMes(anio, m)))
      celdas[m] = { fecha: f, monto: ult.monto, estado: estadoDe(f) }
    }
    series.push({ k, inm: porInm.get(ult.inmueble_id)!, concepto: ult.concepto, tipo: ult.tipo, proveedor: ult.proveedor, cuenta: ult.cuenta, periodicidad: ult.periodicidad, monto: ult.monto, fiscal: ult.fiscal ?? null, celdas })
  }
  // Rentas capturadas en el inmueble que todavía no tienen pagos registrados
  for (const i of inmuebles) {
    if (i.tenencia !== 'rentado' || series.some(s => s.inm.id === i.id && s.tipo === 'renta')) continue
    const n = Number(i.renta_dia?.match(/\d{1,2}/)?.[0] ?? 0), dia = n >= 1 && n <= 31 ? n : 0
    const celdas = MESES.map((_, m) => {
      if (!dia) return null
      const f = iso(anio, m, Math.min(dia, finDeMes(anio, m)))
      return { fecha: f, monto: i.renta_monto ?? null, estado: estadoDe(f) } as Celda
    })
    series.push({ k: `${i.id}|renta*`, inm: i, concepto: 'Renta', tipo: 'renta', proveedor: i.arrendador ?? null, cuenta: null, periodicidad: 'mensual', monto: i.renta_monto ?? null, fiscal: null, sinDia: !dia, deRenta: true,
      celdas })
  }
  const orden = ['renta', 'luz', 'agua', 'internet', 'telefono', 'gas', 'predial', 'mantenimiento', 'vigilancia', 'basura', 'seguro', 'otro']
  return series.sort((a, b) => a.inm.nombre.localeCompare(b.inm.nombre) || orden.indexOf(a.tipo) - orden.indexOf(b.tipo))
}

/** Pestaña de Inmuebles: calendario del año con todo lo que se paga (renta, luz, agua, internet, predial…) y cuándo. */
export function CronogramaPagos({ lista, empresas }: { lista: Inmueble[]; empresas: { id: string; nombre: string; nombre_corto?: unknown }[] }) {
  const { puedeEditar } = useAuth()
  const hoy = new Date()
  const [anio, setAnio] = useState(hoy.getFullYear())
  const [mes, setMes] = useState<number | null>(hoy.getMonth())
  const [pagos, setPagos] = useState<Pago[] | null>(null)
  const [q, setQ] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [tipo, setTipo] = useState('')
  const [pagar, setPagar] = useState<Pago | null>(null)
  const [n, setN] = useState(0)

  useEffect(() => {
    setPagos(null)
    // Trae el año elegido y el anterior (para saber desde cuándo se repite cada pago)
    supabase.from('inmueble_pagos').select(SEL).gte('fecha_limite', `${anio - 1}-01-01`).lte('fecha_limite', `${anio}-12-31`).order('fecha_limite').limit(5000)
      .then(({ data }) => setPagos((data as Pago[]) ?? []))
  }, [anio, n])

  const series = useMemo(() => pagos ? armarSeries(pagos, lista, anio) : [], [pagos, lista, anio])
  const vis = useMemo(() => series.filter(s => (!empresa || s.inm.empresa_id === empresa) && (!tipo || s.tipo === tipo)
    && (!q || `${s.inm.nombre} ${s.inm.codigo} ${s.concepto} ${s.proveedor ?? ''} ${s.cuenta ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [series, empresa, tipo, q])
  if (!pagos) return <Cargando />

  const porMes = MESES.map((_, m) => { const cs = vis.map(s => s.celdas[m]).filter(Boolean) as Celda[]; return { n: cs.length, monto: cs.reduce((t, c) => t + Number(c.monto ?? 0), 0), pagados: cs.filter(c => c.estado === 'pagado').length } })
  const porMonto = porMes.some(x => x.monto > 0), maxBarra = Math.max(1, ...porMes.map(x => porMonto ? x.monto : x.n))
  const todas = vis.flatMap(s => s.celdas.map(c => c && { s, c })).filter(Boolean) as { s: Serie; c: Celda }[]
  const vencidos = todas.filter(x => x.c.estado === 'vencido')
  const semana = todas.filter(x => x.c.estado === 'pronto')
  const mesActual = anio === hoy.getFullYear() ? porMes[hoy.getMonth()] : null
  const contratos = lista.filter(i => i.tenencia === 'rentado' && i.contrato_vence && dias(i.contrato_vence) <= 60 && (!empresa || i.empresa_id === empresa))
  const sinDia = vis.filter(s => s.sinDia || s.celdas.every(c => !c)).length
  const detalle = mes == null ? [] : vis.map(s => s.celdas[mes] && { s, c: s.celdas[mes]! }).filter(Boolean).sort((a, b) => a!.c.fecha.localeCompare(b!.c.fecha)) as { s: Serie; c: Celda }[]

  const excel = () => descargar(libroExcel<Serie>([{ nombre: `Cronograma ${anio}`, titulo: `Cronograma de pagos de inmuebles · ${anio}`, filas: vis, columnas: [
    { titulo: 'Inmueble', valor: s => s.inm.nombre, ancho: 30 }, { titulo: 'Empresa', valor: s => s.inm.empresas?.nombre_corto || s.inm.empresas?.nombre || '', ancho: 16 },
    { titulo: 'Concepto', valor: s => s.concepto, ancho: 18 }, { titulo: 'Paga a', valor: s => s.proveedor ?? '', ancho: 20 }, { titulo: 'No. de servicio', valor: s => s.cuenta ?? '', ancho: 18 },
    { titulo: 'Fiscal', valor: s => etiquetaFiscal(s.fiscal) ?? '', ancho: 10 }, { titulo: 'Cada cuándo', valor: s => PERIODOS[s.periodicidad]?.[0] ?? '', ancho: 12 }, { titulo: 'Monto', valor: s => s.monto ?? '', ancho: 12 },
    ...MESES.map((t, m) => ({ titulo: t, valor: (s: Serie) => { const c = s.celdas[m]; return c ? `${c.fecha.slice(8)}/${t}${c.estado === 'pagado' ? ' ✓' : ''}` : '' }, ancho: 9 })),
  ] }]), `cronograma-pagos-${anio}.xlsx`)

  const tarjetas: [typeof CalendarClock, string, string, string, boolean][] = [
    [CalendarClock, mesActual ? `Pagos de ${MESES_L[hoy.getMonth()]}` : `Pagos en ${anio}`, mesActual ? `${mesActual.n}${mesActual.monto ? ` · ${dinero(mesActual.monto)}` : ''}` : String(todas.length), mesActual ? `${mesActual.pagados} ya pagados` : 'en el año', false],
    [AlertTriangle, 'Vencidos sin pagar', String(vencidos.length), dinero(vencidos.reduce((t, x) => t + Number(x.c.monto ?? 0), 0) || null) || 'sin monto', vencidos.length > 0],
    [CircleDollarSign, 'Vencen en 7 días', String(semana.length), dinero(semana.reduce((t, x) => t + Number(x.c.monto ?? 0), 0) || null) || 'sin monto', false],
    [FileWarning, 'Contratos de renta', String(contratos.length), 'vencidos o por vencer (60 días)', contratos.length > 0],
  ]

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tarjetas.map(([I, t, v, sub, rojo]) => (
          <div key={t} className={`tarjeta p-4 ${rojo ? '!border-red-200' : ''}`}><I size={18} className={rojo ? 'text-red-700' : 'text-marca'} />
            <p className={`cifra mt-2 text-xl font-semibold sm:text-2xl ${rojo ? 'text-red-700' : ''}`}>{v}</p><p className="text-xs text-stone-500">{t} · {sub}</p></div>
        ))}
      </div>

      {contratos.length > 0 && <div className="tarjeta mb-5 p-4">
        <p className="mb-2 text-sm font-semibold">Contratos de renta que hay que renovar</p>
        <ul className="flex flex-wrap gap-2">{contratos.sort((a, b) => a.contrato_vence!.localeCompare(b.contrato_vence!)).map(i => { const d = dias(i.contrato_vence!); return (
          <li key={i.id}><Link to={`/inmuebles/${i.id}`} className={`inline-block rounded-full px-3 py-1 text-xs font-medium ${d < 0 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'} hover:underline`}>{i.nombre} · {d < 0 ? `venció hace ${-d} días` : `vence en ${d} días`}</Link></li>) })}</ul>
      </div>}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-xl border border-stone-200">
          <button className="p-2 text-stone-500 hover:text-marca" onClick={() => setAnio(a => a - 1)} aria-label="Año anterior"><ChevronLeft size={16} /></button>
          <span className="cifra px-2 text-sm font-semibold">{anio}</span>
          <button className="p-2 text-stone-500 hover:text-marca" onClick={() => setAnio(a => a + 1)} aria-label="Año siguiente"><ChevronRight size={16} /></button>
        </div>
        <div className="relative min-w-0 flex-1 sm:max-w-xs"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" value={q} onChange={e => setQ(e.target.value)} placeholder="Inmueble, concepto, compañía, no. de servicio…" /></div>
        <select className="campo !w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{empresas.map(e => <option key={e.id} value={e.id}>{(e.nombre_corto as string) || e.nombre}</option>)}</select>
        <select className="campo !w-auto" value={tipo} onChange={e => setTipo(e.target.value)} aria-label="Concepto"><option value="">Todos los conceptos</option>{Object.entries(TIPOS_PAGO).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select>
        <button className="btn-sec" onClick={excel}><FileSpreadsheet size={16} />Excel</button>
      </div>

      {/* Cuánto se paga cada mes; al tocar un mes se ve el detalle abajo */}
      <div className="tarjeta mb-5 p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-semibold">Pagos por mes · {anio}</p>
          <p className="text-xs text-stone-500">Total del año con montos conocidos: <b className="cifra text-tinta">{dinero(porMes.reduce((t, x) => t + x.monto, 0))}</b></p>
        </div>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
          {porMes.map((x, m) => { const on = mes === m, actual = anio === hoy.getFullYear() && m === hoy.getMonth(); return (
            <button key={m} onClick={() => setMes(on ? null : m)} className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2 transition ${on ? 'border-marca bg-marca/15' : 'border-transparent hover:border-stone-200'}`}>
              <span className="flex h-16 w-full items-end justify-center"><span className={`w-5 rounded-t ${actual ? 'bg-marca' : 'bg-marca/45'}`} style={{ height: `${Math.max(4, ((porMonto ? x.monto : x.n) / maxBarra) * 64)}px` }} /></span>
              <span className={`text-xs ${actual ? 'font-semibold text-marca' : 'text-stone-600'}`}>{MESES[m]}</span>
              <span className="cifra text-[11px] text-stone-500">{x.n} pagos</span>
              <span className="cifra text-[10px] text-stone-400">{x.monto ? `$${Math.round(x.monto / 1000)}k` : '—'}</span>
            </button>) })}
        </div>
      </div>

      {mes != null && <div className="tarjeta mb-5 overflow-hidden">
        <p className="border-b border-stone-200 px-4 py-3 text-sm font-semibold">Qué se paga en {MESES_L[mes]} {anio} <span className="font-normal text-stone-500">· {detalle.length} pagos{(() => { const t = detalle.reduce((t, x) => t + Number(x.c.monto ?? 0), 0); return t ? ` · ${dinero(t)}` : '' })()}</span></p>
        {detalle.length === 0 ? <p className="px-4 py-6 text-sm text-stone-500">No hay pagos este mes.</p> : <ul className="divide-y divide-stone-200">
          {detalle.map(({ s, c }) => { const T = TIPOS_PAGO[s.tipo] ?? TIPOS_PAGO.otro; return (
            <li key={s.k} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="cifra w-10 shrink-0 text-center text-lg font-semibold">{Number(c.fecha.slice(8))}</span>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-marca/10 text-marca"><T.i size={15} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{s.concepto} <Link to={`/inmuebles/${s.inm.id}`} className="font-normal text-stone-500 hover:text-marca">· {s.inm.nombre}</Link></p>
                <p className="truncate text-xs text-stone-500">{[s.proveedor, s.cuenta && `No. ${s.cuenta}`, PERIODOS[s.periodicidad]?.[0], etiquetaFiscal(s.fiscal)].filter(Boolean).join(' · ')}</p>
              </div>
              <span className="cifra text-sm">{dinero(c.monto)}</span>
              <span className={`rounded-full border px-2.5 py-0.5 text-xs ${ESTILO[c.estado].c}`}>{ESTILO[c.estado].t}</span>
              {puedeEditar && c.real && !c.real.pagado && <button className="btn-sec !px-2.5 !py-1.5 text-xs" onClick={() => setPagar(c.real!)}><Check size={14} />Pagado</button>}
            </li>) })}
        </ul>}
      </div>}

      <div className="tarjeta overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-stone-200 px-4 py-3 text-[11px] text-stone-500">
          <span className="text-sm font-semibold text-tinta">Calendario {anio}</span>
          {(Object.keys(ESTILO) as Celda['estado'][]).map(k => <span key={k} className="inline-flex items-center gap-1.5"><span className={`inline-block h-3 w-5 rounded border ${ESTILO[k].c}`} />{ESTILO[k].t}</span>)}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-stone-500">
              <th className="sticky left-0 z-10 bg-panel px-3 py-2">Inmueble · concepto</th><th className="px-2 py-2">Cada cuándo</th><th className="px-2 py-2 text-right">Monto</th>
              {MESES.map((t, m) => <th key={t} className={`px-1 py-2 text-center ${anio === hoy.getFullYear() && m === hoy.getMonth() ? 'text-marca' : ''}`}>{t}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-stone-200">
              {vis.map(s => { const T = TIPOS_PAGO[s.tipo] ?? TIPOS_PAGO.otro; return (
                <tr key={s.k} className="hover:bg-marca/5">
                  <td className="sticky left-0 z-10 max-w-[260px] bg-panel px-3 py-1.5">
                    <Link to={`/inmuebles/${s.inm.id}`} className="block truncate text-xs text-stone-500 hover:text-marca">{s.inm.nombre}</Link>
                    <span className="flex items-center gap-1.5 truncate font-medium"><T.i size={13} className="shrink-0 text-marca" />{s.concepto}{(s.sinDia || s.celdas.every(c => !c)) && <span className="rounded bg-red-50 px-1.5 text-[10px] font-medium text-red-700">falta día de pago</span>}</span>
                  </td>
                  <td className="px-2 py-1.5 text-xs text-stone-500">{PERIODOS[s.periodicidad]?.[0]}</td>
                  <td className="cifra px-2 py-1.5 text-right text-xs">{dinero(s.monto)}</td>
                  {s.celdas.map((c, m) => <td key={m} className="px-0.5 py-1 text-center">{c ? (
                    <button disabled={!(puedeEditar && c.real && !c.real.pagado)} onClick={() => c.real && setPagar(c.real)}
                      title={`${ESTILO[c.estado].t} · ${new Date(c.fecha + 'T12:00').toLocaleDateString('es-MX', { dateStyle: 'medium' })}${c.monto ? ` · ${dinero(c.monto)}` : ''}${c.real?.pagado_at ? ` · pagado el ${c.real.pagado_at}` : ''}`}
                      className={`cifra inline-block w-10 rounded-md border py-1 text-xs ${ESTILO[c.estado].c} enabled:cursor-pointer enabled:hover:ring-2 enabled:hover:ring-marca/40`}>
                      {c.estado === 'pagado' ? <Check size={12} className="mx-auto" /> : Number(c.fecha.slice(8))}
                    </button>) : <span className="text-stone-300">·</span>}</td>)}
                </tr>) })}
            </tbody>
            <tfoot><tr className="border-t-2 border-stone-200 text-xs font-semibold">
              <td className="sticky left-0 z-10 bg-panel px-3 py-2">Total del mes</td><td /><td className="cifra px-2 py-2 text-right">{dinero(porMes.reduce((t, x) => t + x.monto, 0))}</td>
              {porMes.map((x, m) => <td key={m} className="cifra px-0.5 py-2 text-center text-[11px]">{x.monto ? `$${Math.round(x.monto / 1000)}k` : '—'}</td>)}
            </tr></tfoot>
          </table>
        </div>
        <p className="border-t border-stone-200 px-4 py-3 text-xs text-stone-500">
          {vis.length} conceptos de pago{sinDia ? ` · ${sinDia} sin día de pago: captúralo en el inmueble (Servicios y pagos) para que aparezca en el calendario` : ''}. Los recuadros punteados se calculan con la periodicidad; los de color son pagos registrados. Toca uno pendiente para marcarlo como pagado.
        </p>
      </div>
      {pagar && <RegistrarPago pago={pagar} onCerrar={() => setPagar(null)} onListo={() => { setPagar(null); setN(x => x + 1) }} />}
    </div>
  )
}
