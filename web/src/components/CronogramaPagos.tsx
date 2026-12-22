import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search, FileSpreadsheet, CalendarClock, AlertTriangle, CircleDollarSign, FileWarning, Check, Plus, Pencil, Trash2, RotateCcw, MoveRight, CalendarDays, CalendarRange, GripVertical, X } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { libroExcel, descargar } from '../lib/excel'
import { Cargando, Modal, Campo, Aviso } from './ui'
import { TIPOS_PAGO, PERIODOS, dinero, etiquetaFiscal, RegistrarPago, EditarPago, type Pago } from './InmuebleExtras'
import type { Inmueble } from '../pages/Inmuebles'

/** Columnas del pago sin el comprobante (que es pesado). */
const SEL = 'id,inmueble_id,empresa_id,concepto,tipo,proveedor,cuenta,periodicidad,monto,fecha_limite,pagado,pagado_at,notas,referencia_pago,fiscal,dia_limite'
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const DIAS_S = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const isoDe = (d: Date) => iso(d.getFullYear(), d.getMonth(), d.getDate())
const deIso = (f: string) => new Date(f + 'T12:00')
const finDeMes = (y: number, m: number) => new Date(y, m + 1, 0).getDate()
const hoyIso = () => isoDe(new Date())
const dias = (f: string) => Math.round((deIso(f).getTime() - deIso(hoyIso()).getTime()) / 864e5)
const sumarDias = (f: string, n: number) => { const d = deIso(f); d.setDate(d.getDate() + n); return isoDe(d) }
const lunesDe = (f: string) => { const d = deIso(f); return sumarDias(f, -((d.getDay() + 6) % 7)) }
const fechaLarga = (f: string) => deIso(f).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const clave = (inm: string, concepto: string, fecha: string) => `${inm}|${concepto.trim().toLowerCase()}|${fecha}`

type Estado = 'pagado' | 'vencido' | 'pronto' | 'pendiente' | 'calculado' | 'sin_registro' | 'omitido'
/** Cada pago del año: uno real (registrado) o uno calculado por la periodicidad. `calc` es la fecha que le tocaría por la periodicidad. */
type Celda = { fecha: string; monto: number | null; real?: Pago; calc?: string; estado: Estado }
type Serie = { k: string; inm: Inmueble; concepto: string; tipo: string; proveedor: string | null; cuenta: string | null; periodicidad: string; monto: number | null; fiscal: boolean | null
  dia: number | null; deRenta?: boolean; pendientes: Pago[]; ultimo?: Pago; celdas: (Celda | null)[] }
type Evento = { s: Serie; c: Celda }

function estadoDe(fecha: string, real?: Pago): Estado {
  if (real?.pagado) return 'pagado'
  const d = dias(fecha)
  if (real) return d < 0 ? 'vencido' : d <= 7 ? 'pronto' : 'pendiente'
  return d < 0 ? 'sin_registro' : d <= 7 ? 'pronto' : 'calculado'
}
const ESTILO: Record<Estado, { c: string; t: string }> = {
  pagado: { c: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30', t: 'Pagado' },
  vencido: { c: 'bg-red-500/15 text-red-700 border-red-500/40 font-semibold', t: 'Vencido sin pagar' },
  pronto: { c: 'bg-amber-400/20 text-amber-800 border-amber-500/40 font-semibold', t: 'Vence en 7 días o menos' },
  pendiente: { c: 'bg-marca/10 text-tinta border-marca/40', t: 'Por pagar (registrado)' },
  calculado: { c: 'border-dashed border-stone-300 text-stone-500', t: 'Calculado por la periodicidad' },
  sin_registro: { c: 'border-dashed border-stone-200 text-stone-400 opacity-60', t: 'Ya pasó, sin registro de pago' },
  omitido: { c: 'border-dashed border-stone-200 text-stone-400 line-through opacity-50', t: 'Quitado del calendario' },
}

/** Arma las series del año: los pagos registrados más los que tocan según cada cuándo se pagan. */
function armarSeries(pagos: Pago[], omitidos: Set<string>, inmuebles: Inmueble[], anio: number): Serie[] {
  const porInm = new Map(inmuebles.map(i => [i.id, i]))
  const grupos = new Map<string, Pago[]>()
  for (const p of pagos) { if (!porInm.has(p.inmueble_id)) continue; const k = `${p.inmueble_id}|${p.concepto.trim().toLowerCase()}`; grupos.set(k, [...(grupos.get(k) ?? []), p]) }
  const series: Serie[] = []
  const celdaCalc = (inm: string, concepto: string, f: string, monto: number | null): Celda =>
    omitidos.has(clave(inm, concepto, f)) ? { fecha: f, monto, calc: f, estado: 'omitido' } : { fecha: f, monto, calc: f, estado: estadoDe(f) }
  for (const [k, ps] of grupos) {
    ps.sort((a, b) => a.fecha_limite.localeCompare(b.fecha_limite))
    const ult = ps[ps.length - 1], paso = PERIODOS[ult.periodicidad]?.[1] ?? 0
    const ancla = deIso(ult.fecha_limite), dia = ult.dia_limite ?? ancla.getDate()
    const celdas: (Celda | null)[] = Array(12).fill(null)
    for (let m = 0; m < 12; m++) {
      const dif = (anio - ancla.getFullYear()) * 12 + (m - ancla.getMonth())
      const calc = paso && ((dif % paso) + paso) % paso === 0 ? iso(anio, m, Math.min(dia, finDeMes(anio, m))) : undefined
      const real = ps.filter(p => p.fecha_limite.startsWith(iso(anio, m, 1).slice(0, 7))).sort((a, b) => Number(a.pagado) - Number(b.pagado))[0]
      if (real) celdas[m] = { fecha: real.fecha_limite, monto: real.monto, real, calc, estado: estadoDe(real.fecha_limite, real) }
      else if (calc) celdas[m] = celdaCalc(ult.inmueble_id, ult.concepto, calc, ult.monto)
    }
    series.push({ k, inm: porInm.get(ult.inmueble_id)!, concepto: ult.concepto, tipo: ult.tipo, proveedor: ult.proveedor, cuenta: ult.cuenta, periodicidad: ult.periodicidad, monto: ult.monto, fiscal: ult.fiscal ?? null,
      dia: ult.dia_limite ?? ancla.getDate(), pendientes: ps.filter(p => !p.pagado), ultimo: ult, celdas })
  }
  // Rentas capturadas en el inmueble que todavía no tienen pagos registrados
  for (const i of inmuebles) {
    if (i.tenencia !== 'rentado' || series.some(s => s.inm.id === i.id && s.tipo === 'renta')) continue
    const n = Number(i.renta_dia?.match(/\d{1,2}/)?.[0] ?? 0), dia = n >= 1 && n <= 31 ? n : null
    series.push({ k: `${i.id}|renta*`, inm: i, concepto: 'Renta', tipo: 'renta', proveedor: i.arrendador ?? null, cuenta: null, periodicidad: 'mensual', monto: i.renta_monto ?? null, fiscal: null, dia, deRenta: true, pendientes: [],
      celdas: MESES.map((_, m) => dia ? celdaCalc(i.id, 'Renta', iso(anio, m, Math.min(dia, finDeMes(anio, m))), i.renta_monto ?? null) : null) })
  }
  const orden = ['renta', 'luz', 'agua', 'internet', 'telefono', 'gas', 'predial', 'mantenimiento', 'vigilancia', 'basura', 'seguro', 'otro']
  return series.sort((a, b) => a.inm.nombre.localeCompare(b.inm.nombre) || orden.indexOf(a.tipo) - orden.indexOf(b.tipo))
}

/* ───────────── Acciones sobre el calendario ───────────── */
const plantilla = (s: Serie) => ({ inmueble_id: s.inm.id, empresa_id: s.inm.empresa_id, concepto: s.concepto, tipo: s.tipo, proveedor: s.proveedor, cuenta: s.cuenta, periodicidad: s.periodicidad,
  monto: s.monto, fiscal: s.fiscal, dia_limite: s.dia, notas: s.ultimo?.notas ?? null })
async function omitir(s: Serie, fecha: string, motivo: string) {
  const { error } = await supabase.from('inmueble_pago_omitidos').upsert({ inmueble_id: s.inm.id, empresa_id: s.inm.empresa_id, concepto: s.concepto, fecha, motivo }, { onConflict: 'inmueble_id,concepto,fecha', ignoreDuplicates: true })
  if (error) throw error
}
/** Mueve un pago a otra fecha. Si es calculado, se vuelve un pago registrado; si cambia de mes, se quita el que tocaba. */
async function moverPago({ s, c }: Evento, nueva: string) {
  if (nueva === c.fecha) return
  const cambiaMes = nueva.slice(0, 7) !== c.fecha.slice(0, 7)
  if (c.real) { const { error } = await supabase.from('inmueble_pagos').update({ fecha_limite: nueva }).eq('id', c.real.id); if (error) throw error }
  else { const { error } = await supabase.from('inmueble_pagos').insert({ ...plantilla(s), fecha_limite: nueva }); if (error) throw error }
  if (cambiaMes && c.calc) await omitir(s, c.calc, `Movido al ${nueva}`)
}
/** Quita un pago del calendario: borra el registrado pendiente y marca el calculado para que no vuelva a salir. */
async function quitarPago({ s, c }: Evento) {
  if (c.real) { if (c.real.pagado) throw new Error('Este pago ya está pagado; no se puede quitar.'); const { error } = await supabase.from('inmueble_pagos').delete().eq('id', c.real.id); if (error) throw error }
  if (c.calc) await omitir(s, c.calc, 'Quitado en el cronograma')
}
async function restaurarPago({ s, c }: Evento) {
  const { error } = await supabase.from('inmueble_pago_omitidos').delete().eq('inmueble_id', s.inm.id).ilike('concepto', s.concepto).eq('fecha', c.fecha)
  if (error) throw error
}
/** Siguiente fecha (desde hoy) en que toca el pago con ese día. */
function siguienteFecha(dia: number, desde = hoyIso()) {
  const d = deIso(desde); let y = d.getFullYear(), m = d.getMonth()
  if (Math.min(dia, finDeMes(y, m)) < d.getDate()) { m++; if (m > 11) { m = 0; y++ } }
  return iso(y, m, Math.min(dia, finDeMes(y, m)))
}
/** Cambia los datos del concepto (día, cada cuándo, monto…) en todos sus pagos pendientes; si no tiene, crea el siguiente. */
async function guardarSerie(s: Serie, f: { dia: number; periodicidad: string; monto: number | null; proveedor: string | null; cuenta: string | null; fiscal: boolean | null; proximo: string }) {
  const datos = { periodicidad: f.periodicidad, monto: f.monto, proveedor: f.proveedor, cuenta: f.cuenta, fiscal: f.fiscal, dia_limite: f.dia }
  const pend = [...s.pendientes].sort((a, b) => a.fecha_limite.localeCompare(b.fecha_limite))
  if (pend.length) {
    for (const [n, p] of pend.entries()) {
      const d = deIso(p.fecha_limite), fl = n === 0 ? f.proximo : iso(d.getFullYear(), d.getMonth(), Math.min(f.dia, finDeMes(d.getFullYear(), d.getMonth())))
      const { error } = await supabase.from('inmueble_pagos').update({ ...datos, fecha_limite: fl }).eq('id', p.id); if (error) throw error
    }
  } else {
    const { error } = await supabase.from('inmueble_pagos').insert({ ...plantilla(s), ...datos, fecha_limite: f.proximo }); if (error) throw error
  }
  if (s.tipo === 'renta') await supabase.from('inmuebles').update({ renta_dia: String(f.dia), ...(f.monto != null ? { renta_monto: f.monto } : {}) }).eq('id', s.inm.id)
}

/** Pestaña de Inmuebles: calendario con todo lo que se paga (renta, luz, agua, internet, predial…) y cuándo; se puede mover, quitar y agregar. */
export function CronogramaPagos({ lista, empresas }: { lista: Inmueble[]; empresas: { id: string; nombre: string; nombre_corto?: unknown }[] }) {
  const { puedeEditar } = useAuth()
  const hoy = new Date()
  const [anio, setAnio] = useState(hoy.getFullYear())
  const [mes, setMes] = useState(hoy.getMonth())
  const [vista, setVista] = useState<'mes' | 'semana'>('mes')
  const [semana, setSemana] = useState(lunesDe(hoyIso()))
  const [pagos, setPagos] = useState<Pago[] | null>(null)
  const [omitidos, setOmitidos] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [tipo, setTipo] = useState('')
  const [verQuitados, setVerQuitados] = useState(false)
  const [pagar, setPagar] = useState<Pago | null>(null)
  const [accion, setAccion] = useState<Evento | null>(null)
  const [serie, setSerie] = useState<Serie | null>(null)
  const [editar, setEditar] = useState<Pago | null>(null)
  const [nuevo, setNuevo] = useState<string | null>(null)
  const [arrastre, setArrastre] = useState<Evento | null>(null)
  const [sobre, setSobre] = useState<string | null>(null)
  const [aviso, setAviso] = useState('')
  const [n, setN] = useState(0)
  const calRef = useRef<HTMLDivElement>(null)
  const recargar = () => setN(x => x + 1)

  useEffect(() => {
    setPagos(null)
    // Trae el año elegido y el anterior (para saber desde cuándo se repite cada pago)
    Promise.all([
      supabase.from('inmueble_pagos').select(SEL).gte('fecha_limite', `${anio - 1}-01-01`).lte('fecha_limite', `${anio}-12-31`).order('fecha_limite').limit(5000),
      supabase.from('inmueble_pago_omitidos').select('inmueble_id,concepto,fecha').gte('fecha', `${anio}-01-01`).lte('fecha', `${anio}-12-31`).limit(5000),
    ]).then(([p, o]) => {
      setOmitidos(new Set(((o.data as { inmueble_id: string; concepto: string; fecha: string }[]) ?? []).map(x => clave(x.inmueble_id, x.concepto, x.fecha))))
      setPagos((p.data as Pago[]) ?? [])
    })
  }, [anio, n])

  const series = useMemo(() => pagos ? armarSeries(pagos, omitidos, lista, anio) : [], [pagos, omitidos, lista, anio])
  const vis = useMemo(() => series.filter(s => (!empresa || s.inm.empresa_id === empresa) && (!tipo || s.tipo === tipo)
    && (!q || `${s.inm.nombre} ${s.inm.codigo} ${s.concepto} ${s.proveedor ?? ''} ${s.cuenta ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [series, empresa, tipo, q])
  /** Pagos por fecha, para el calendario. */
  const porFecha = useMemo(() => {
    const m = new Map<string, Evento[]>()
    for (const s of vis) for (const c of s.celdas) if (c && (verQuitados || c.estado !== 'omitido')) m.set(c.fecha, [...(m.get(c.fecha) ?? []), { s, c }])
    return m
  }, [vis, verQuitados])
  if (!pagos) return <Cargando />

  const activos = (cs: (Celda | null)[]) => cs.filter(c => c && c.estado !== 'omitido') as Celda[]
  const porMes = MESES.map((_, m) => { const cs = activos(vis.map(s => s.celdas[m])); return { n: cs.length, monto: cs.reduce((t, c) => t + Number(c.monto ?? 0), 0), pagados: cs.filter(c => c.estado === 'pagado').length } })
  const porMonto = porMes.some(x => x.monto > 0), maxBarra = Math.max(1, ...porMes.map(x => porMonto ? x.monto : x.n))
  const todas = vis.flatMap(s => activos(s.celdas).map(c => ({ s, c })))
  const vencidos = todas.filter(x => x.c.estado === 'vencido')
  const pronto = todas.filter(x => x.c.estado === 'pronto')
  const mesActual = anio === hoy.getFullYear() ? porMes[hoy.getMonth()] : null
  const contratos = lista.filter(i => i.tenencia === 'rentado' && i.contrato_vence && dias(i.contrato_vence) <= 60 && (!empresa || i.empresa_id === empresa))
  const sinDia = vis.filter(s => s.celdas.every(c => !c)).length
  const sumar = (es: Evento[]) => es.filter(e => e.c.estado !== 'omitido').reduce((t, e) => t + Number(e.c.monto ?? 0), 0)

  // Días que se muestran: el mes completo (semanas de lunes a domingo) o una semana
  const primero = iso(anio, mes, 1), inicioMes = lunesDe(primero)
  const semanasMes: string[][] = []
  for (let l = inicioMes; l <= iso(anio, mes, finDeMes(anio, mes)); l = sumarDias(l, 7)) semanasMes.push(DIAS_S.map((_, k) => sumarDias(l, k)))
  const diasSemana = DIAS_S.map((_, k) => sumarDias(semana, k))
  const listaVista = (vista === 'mes' ? semanasMes.flat().filter(f => f.startsWith(primero.slice(0, 7))) : diasSemana).flatMap(f => porFecha.get(f) ?? [])

  const irMes = (m: number) => { let y = anio, mm = m; if (mm < 0) { mm = 11; y-- } if (mm > 11) { mm = 0; y++ } setMes(mm); if (y !== anio) setAnio(y) }
  const irSemana = (l: string) => { setSemana(l); const d = deIso(sumarDias(l, 3)); if (d.getFullYear() !== anio) setAnio(d.getFullYear()); setMes(d.getMonth()) }
  const abrirSemana = (l: string) => { irSemana(l); setVista('semana') }
  async function hacer(f: () => Promise<unknown>, ok: string) {
    setAviso('')
    try { await f(); setAviso(ok); recargar() } catch (e) { setAviso(`No se pudo: ${mensajeError(e)}`) }
  }
  const soltar = (fecha: string) => { const e = arrastre; setArrastre(null); setSobre(null); if (e && puedeEditar) hacer(() => moverPago(e, fecha), `${e.s.concepto} de ${e.s.inm.nombre} se movió al ${fechaLarga(fecha)}.`) }

  const excel = () => descargar(libroExcel<Serie>([{ nombre: `Cronograma ${anio}`, titulo: `Cronograma de pagos de inmuebles · ${anio}`, filas: vis, columnas: [
    { titulo: 'Inmueble', valor: s => s.inm.nombre, ancho: 30 }, { titulo: 'Empresa', valor: s => s.inm.empresas?.nombre_corto || s.inm.empresas?.nombre || '', ancho: 16 },
    { titulo: 'Concepto', valor: s => s.concepto, ancho: 18 }, { titulo: 'Paga a', valor: s => s.proveedor ?? '', ancho: 20 }, { titulo: 'No. de servicio', valor: s => s.cuenta ?? '', ancho: 18 },
    { titulo: 'Fiscal', valor: s => etiquetaFiscal(s.fiscal) ?? '', ancho: 10 }, { titulo: 'Cada cuándo', valor: s => PERIODOS[s.periodicidad]?.[0] ?? '', ancho: 12 }, { titulo: 'Día de pago', valor: s => s.dia ?? '', ancho: 10 }, { titulo: 'Monto', valor: s => s.monto ?? '', ancho: 12 },
    ...MESES.map((t, m) => ({ titulo: t, valor: (s: Serie) => { const c = s.celdas[m]; return c && c.estado !== 'omitido' ? `${c.fecha.slice(8)}/${t}${c.estado === 'pagado' ? ' ✓' : ''}` : '' }, ancho: 9 })),
  ] }]), `cronograma-pagos-${anio}.xlsx`)

  const tarjetas: [typeof CalendarClock, string, string, string, boolean][] = [
    [CalendarClock, mesActual ? `Pagos de ${MESES_L[hoy.getMonth()]}` : `Pagos en ${anio}`, mesActual ? `${mesActual.n}${mesActual.monto ? ` · ${dinero(mesActual.monto)}` : ''}` : String(todas.length), mesActual ? `${mesActual.pagados} ya pagados` : 'en el año', false],
    [AlertTriangle, 'Vencidos sin pagar', String(vencidos.length), dinero(sumar(vencidos) || null) || 'sin monto', vencidos.length > 0],
    [CircleDollarSign, 'Vencen en 7 días', String(pronto.length), dinero(sumar(pronto) || null) || 'sin monto', false],
    [FileWarning, 'Contratos de renta', String(contratos.length), 'vencidos o por vencer (60 días)', contratos.length > 0],
  ]

  /** Un pago dentro del calendario: se toca para ver opciones y se arrastra para cambiarlo de día. */
  const chip = (e: Evento, grande?: boolean) => { const T = TIPOS_PAGO[e.s.tipo] ?? TIPOS_PAGO.otro; return (
    <button key={e.s.k + e.c.fecha} draggable={puedeEditar && e.c.estado !== 'pagado'} onDragStart={ev => { ev.dataTransfer.effectAllowed = 'move'; setArrastre(e) }} onDragEnd={() => { setArrastre(null); setSobre(null) }}
      onClick={ev => { ev.stopPropagation(); setAccion(e) }} title={`${e.s.concepto} · ${e.s.inm.nombre} · ${ESTILO[e.c.estado].t}${e.c.monto ? ` · ${dinero(e.c.monto)}` : ''}`}
      className={`flex w-full min-w-0 items-center gap-1 rounded-md border px-1.5 text-left ${grande ? 'py-1.5 text-xs' : 'py-0.5 text-[11px]'} ${ESTILO[e.c.estado].c} hover:ring-2 hover:ring-marca/40 ${puedeEditar && e.c.estado !== 'pagado' ? 'cursor-grab active:cursor-grabbing' : ''}`}>
      {e.c.estado === 'pagado' ? <Check size={11} className="shrink-0" /> : <T.i size={11} className="shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{grande ? <><b className="font-semibold">{e.s.concepto}</b><span className="block truncate opacity-80">{e.s.inm.nombre}</span>{e.c.monto ? <span className="cifra block">{dinero(e.c.monto)}</span> : null}</> : `${e.s.concepto} · ${e.s.inm.nombre}`}</span>
    </button>) }
  /** Casilla de un día: recibe pagos arrastrados y tiene botón para agregar. */
  const dia = (f: string, alto?: boolean) => {
    const es = porFecha.get(f) ?? [], fuera = !f.startsWith(primero.slice(0, 7)) && vista === 'mes', esHoy = f === hoyIso(), max = alto ? 99 : 3
    return (
      <div key={f} onDragOver={ev => { if (arrastre) { ev.preventDefault(); setSobre(f) } }} onDragLeave={() => setSobre(s => s === f ? null : s)} onDrop={ev => { ev.preventDefault(); soltar(f) }}
        className={`group/dia relative min-w-0 border-b border-r border-stone-200 p-1 ${alto ? 'min-h-[64px] sm:min-h-[260px]' : 'min-h-[92px]'} ${fuera ? 'bg-stone-100/40 opacity-60' : ''} ${sobre === f ? 'bg-marca/15 ring-2 ring-inset ring-marca' : ''}`}>
        <div className="mb-1 flex items-center justify-between">
          <span className={`cifra grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs ${esHoy ? 'bg-marca font-semibold text-[#120D04]' : 'text-stone-500'}`}>{alto ? `${DIAS_S[(deIso(f).getDay() + 6) % 7]} ${deIso(f).getDate()}` : deIso(f).getDate()}</span>
          {puedeEditar && <button onClick={() => setNuevo(f)} className="rounded p-0.5 text-stone-400 transition hover:bg-marca/15 hover:text-marca focus:opacity-100 group-hover/dia:opacity-100 sm:opacity-0" aria-label={`Agregar pago el ${fechaLarga(f)}`} title="Agregar pago este día"><Plus size={14} /></button>}
        </div>
        <div className="hidden space-y-0.5 sm:block">{es.slice(0, max).map(e => chip(e, alto))}
          {es.length > max && <button onClick={() => abrirSemana(lunesDe(f))} className="w-full text-left text-[11px] font-medium text-marca hover:underline">+{es.length - max} más</button>}</div>
        {es.length > 0 && !alto && <button onClick={() => vista === 'mes' ? abrirSemana(lunesDe(f)) : undefined} className="cifra rounded-full bg-marca/20 px-1.5 text-[10px] font-semibold text-marca sm:hidden">{es.length}</button>}
        {alto && <div className="space-y-1 sm:hidden">{es.map(e => chip(e, true))}</div>}
      </div>)
  }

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
        <ul className="flex flex-wrap gap-2">{[...contratos].sort((a, b) => a.contrato_vence!.localeCompare(b.contrato_vence!)).map(i => { const d = dias(i.contrato_vence!); return (
          <li key={i.id}><Link to={`/inmuebles/${i.id}`} className={`inline-block rounded-full px-3 py-1 text-xs font-medium ${d < 0 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'} hover:underline`}>{i.nombre} · {d < 0 ? `venció hace ${-d} días` : `vence en ${d} días`}</Link></li>) })}</ul>
      </div>}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" value={q} onChange={e => setQ(e.target.value)} placeholder="Inmueble, concepto, compañía, no. de servicio…" /></div>
        <select className="campo !w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{empresas.map(e => <option key={e.id} value={e.id}>{(e.nombre_corto as string) || e.nombre}</option>)}</select>
        <select className="campo !w-auto" value={tipo} onChange={e => setTipo(e.target.value)} aria-label="Concepto"><option value="">Todos los conceptos</option>{Object.entries(TIPOS_PAGO).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select>
        <button className="btn-sec" onClick={excel}><FileSpreadsheet size={16} />Excel</button>
        {puedeEditar && <button className="btn-primario" onClick={() => setNuevo(vista === 'semana' ? semana : primero < hoyIso() && hoyIso().startsWith(primero.slice(0, 7)) ? hoyIso() : primero)}><Plus size={16} />Agregar pago</button>}
      </div>

      {/* Cuánto se paga cada mes; al tocar un mes se abre en el calendario */}
      <div className="tarjeta mb-5 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button className="rounded-lg p-1 text-stone-500 hover:text-marca" onClick={() => setAnio(a => a - 1)} aria-label="Año anterior"><ChevronLeft size={16} /></button>
            <p className="text-sm font-semibold">Pagos por mes · <span className="cifra">{anio}</span></p>
            <button className="rounded-lg p-1 text-stone-500 hover:text-marca" onClick={() => setAnio(a => a + 1)} aria-label="Año siguiente"><ChevronRight size={16} /></button>
          </div>
          <p className="text-xs text-stone-500">Total del año con montos conocidos: <b className="cifra text-tinta">{dinero(porMes.reduce((t, x) => t + x.monto, 0))}</b></p>
        </div>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
          {porMes.map((x, m) => { const on = mes === m && vista === 'mes', actual = anio === hoy.getFullYear() && m === hoy.getMonth(); return (
            <button key={m} onClick={() => { setMes(m); setVista('mes'); calRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2 transition ${on ? 'border-marca bg-marca/15' : 'border-transparent hover:border-stone-200'}`}>
              <span className="flex h-16 w-full items-end justify-center"><span className={`w-5 rounded-t ${actual ? 'bg-marca' : 'bg-marca/45'}`} style={{ height: `${Math.max(4, ((porMonto ? x.monto : x.n) / maxBarra) * 64)}px` }} /></span>
              <span className={`text-xs ${actual ? 'font-semibold text-marca' : 'text-stone-600'}`}>{MESES[m]}</span>
              <span className="cifra text-[11px] text-stone-500">{x.n} pagos</span>
              <span className="cifra text-[10px] text-stone-400">{x.monto ? `$${Math.round(x.monto / 1000)}k` : '—'}</span>
            </button>) })}
        </div>
      </div>

      {/* Calendario organizable: mes o semana, arrastrar para mover, + para agregar */}
      <div ref={calRef} className="tarjeta mb-5 scroll-mt-24 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-3 py-2.5">
          <div className="flex min-w-0 basis-full items-center gap-1 sm:flex-1 sm:basis-0">
          <div className="flex shrink-0 items-center">
            <button className="rounded-lg p-1.5 text-stone-500 hover:text-marca" onClick={() => vista === 'mes' ? irMes(mes - 1) : irSemana(sumarDias(semana, -7))} aria-label="Anterior"><ChevronLeft size={18} /></button>
            <button className="rounded-lg p-1.5 text-stone-500 hover:text-marca" onClick={() => vista === 'mes' ? irMes(mes + 1) : irSemana(sumarDias(semana, 7))} aria-label="Siguiente"><ChevronRight size={18} /></button>
          </div>
          <p className="min-w-0 flex-1 truncate font-semibold first-letter:uppercase">{vista === 'mes' ? `${MESES_L[mes]} ${anio}` : `Semana del ${deIso(semana).getDate()} de ${MESES_L[deIso(semana).getMonth()]} al ${deIso(diasSemana[6]).getDate()} de ${MESES_L[deIso(diasSemana[6]).getMonth()]}`}
            <span className="ml-2 text-xs font-normal text-stone-500">{listaVista.filter(e => e.c.estado !== 'omitido').length} pagos{sumar(listaVista) ? ` · ${dinero(sumar(listaVista))}` : ''}</span></p>
          </div>
          <button className="btn-sec !py-1.5 text-xs" onClick={() => { const h = hoyIso(); setAnio(Number(h.slice(0, 4))); setMes(Number(h.slice(5, 7)) - 1); setSemana(lunesDe(h)) }}>Hoy</button>
          <div className="flex rounded-xl border border-stone-200 p-0.5 text-xs" role="tablist">
            <button role="tab" aria-selected={vista === 'mes'} onClick={() => setVista('mes')} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${vista === 'mes' ? 'bg-marca text-[#120D04]' : 'text-stone-500'}`}><CalendarDays size={14} />Mes</button>
            <button role="tab" aria-selected={vista === 'semana'} onClick={() => { if (!semana.startsWith(primero.slice(0, 7)) && !sumarDias(semana, 6).startsWith(primero.slice(0, 7))) setSemana(lunesDe(anio === hoy.getFullYear() && mes === hoy.getMonth() ? hoyIso() : primero)); setVista('semana') }} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${vista === 'semana' ? 'bg-marca text-[#120D04]' : 'text-stone-500'}`}><CalendarRange size={14} />Semana</button>
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-stone-500"><input type="checkbox" checked={verQuitados} onChange={e => setVerQuitados(e.target.checked)} />Ver quitados</label>
        </div>
        {puedeEditar && <p className="flex items-center gap-1.5 border-b border-stone-200 px-3 py-1.5 text-[11px] text-stone-500"><GripVertical size={12} />Arrastra un pago a otro día para moverlo · toca un pago para cambiar el día, editarlo, marcarlo pagado o quitarlo · pasa el cursor por un día y usa + para agregar.</p>}
        {aviso && <div className="flex items-center gap-2 border-b border-stone-200 bg-marca/10 px-3 py-2 text-xs"><span className="flex-1">{aviso}</span><button onClick={() => setAviso('')} aria-label="Cerrar aviso"><X size={14} /></button></div>}
        <div className="overflow-x-auto">
          <div className="min-w-[340px]">
            <div className={`grid border-l border-stone-200 ${vista === 'mes' ? 'grid-cols-[34px_repeat(7,minmax(0,1fr))]' : 'grid-cols-1 border-t sm:grid-cols-7 sm:border-t-0'}`}>
              {vista === 'mes' && <span className="border-b border-r border-stone-200" />}
              {DIAS_S.map((d, k) => <span key={d} className={`${vista === 'semana' ? 'hidden sm:block' : ''} border-b border-r border-stone-200 py-1.5 text-center text-[11px] font-medium uppercase tracking-wider ${k > 4 ? 'text-stone-400' : 'text-stone-500'}`}>{d}</span>)}
              {vista === 'mes' ? semanasMes.map(sem => [
                <button key={'s' + sem[0]} onClick={() => abrirSemana(sem[0])} title="Ver esta semana" className="grid place-items-center border-b border-r border-stone-200 text-[10px] text-stone-400 hover:bg-marca/10 hover:text-marca"><span className="-rotate-90 whitespace-nowrap">Sem {Math.ceil((deIso(sem[3]).getTime() - new Date(deIso(sem[3]).getFullYear(), 0, 1).getTime()) / 6048e5 + 0.01)}</span></button>,
                ...sem.map(f => dia(f))]) : diasSemana.map(f => dia(f, true))}
            </div>
          </div>
        </div>
      </div>

      {/* Lista de lo que se ve en el calendario (útil en el celular) */}
      <div className="tarjeta mb-5 overflow-hidden">
        <p className="border-b border-stone-200 px-4 py-3 text-sm font-semibold">{vista === 'mes' ? `Lista de ${MESES_L[mes]}` : 'Lista de la semana'} <span className="font-normal text-stone-500">· {listaVista.length} pagos</span></p>
        {listaVista.length === 0 ? <p className="px-4 py-6 text-sm text-stone-500">No hay pagos en este periodo.</p> : <ul className="divide-y divide-stone-200">
          {listaVista.map(e => { const { s, c } = e, T = TIPOS_PAGO[s.tipo] ?? TIPOS_PAGO.otro; return (
            <li key={s.k + c.fecha} className={`flex flex-wrap items-center gap-3 px-4 py-2.5 ${c.estado === 'omitido' ? 'opacity-50' : ''}`}>
              <span className="w-12 shrink-0 text-center"><span className="cifra block text-lg font-semibold leading-none">{deIso(c.fecha).getDate()}</span><span className="text-[10px] uppercase text-stone-500">{DIAS_S[(deIso(c.fecha).getDay() + 6) % 7]}</span></span>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-marca/10 text-marca"><T.i size={15} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{s.concepto} <Link to={`/inmuebles/${s.inm.id}`} className="font-normal text-stone-500 hover:text-marca">· {s.inm.nombre}</Link></p>
                <p className="truncate text-xs text-stone-500">{[s.proveedor, s.cuenta && `No. ${s.cuenta}`, PERIODOS[s.periodicidad]?.[0], etiquetaFiscal(s.fiscal)].filter(Boolean).join(' · ')}</p>
              </div>
              <span className="cifra text-sm">{dinero(c.monto)}</span>
              <span className={`rounded-full border px-2.5 py-0.5 text-xs ${ESTILO[c.estado].c}`}>{ESTILO[c.estado].t}</span>
              {puedeEditar && c.real && !c.real.pagado && <button className="btn-sec !px-2.5 !py-1.5 text-xs" onClick={() => setPagar(c.real!)}><Check size={14} />Pagado</button>}
              <button className="btn-sec !px-2.5 !py-1.5 text-xs" onClick={() => setAccion(e)}><Pencil size={13} />Opciones</button>
            </li>) })}
        </ul>}
      </div>

      <div className="tarjeta overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-stone-200 px-4 py-3 text-[11px] text-stone-500">
          <span className="text-sm font-semibold text-tinta">Todo el año {anio}</span>
          {(Object.keys(ESTILO) as Estado[]).map(k => <span key={k} className="inline-flex items-center gap-1.5"><span className={`inline-block h-3 w-5 rounded border ${ESTILO[k].c}`} />{ESTILO[k].t}</span>)}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-stone-500">
              <th className="sticky left-0 z-10 bg-panel px-3 py-2">Inmueble · concepto</th><th className="px-2 py-2">Cada cuándo</th><th className="px-2 py-2 text-center">Día</th><th className="px-2 py-2 text-right">Monto</th>
              {MESES.map((t, m) => <th key={t} className={`px-1 py-2 text-center ${anio === hoy.getFullYear() && m === hoy.getMonth() ? 'text-marca' : ''}`}><button onClick={() => { setMes(m); setVista('mes'); calRef.current?.scrollIntoView({ behavior: 'smooth' }) }} className="uppercase hover:text-marca">{t}</button></th>)}
            </tr></thead>
            <tbody className="divide-y divide-stone-200">
              {vis.map(s => { const T = TIPOS_PAGO[s.tipo] ?? TIPOS_PAGO.otro; return (
                <tr key={s.k} className="hover:bg-marca/5">
                  <td className="sticky left-0 z-10 max-w-[280px] bg-panel px-3 py-1.5">
                    <Link to={`/inmuebles/${s.inm.id}`} className="block truncate text-xs text-stone-500 hover:text-marca">{s.inm.nombre}</Link>
                    <span className="flex items-center gap-1.5 truncate font-medium"><T.i size={13} className="shrink-0 text-marca" />{s.concepto}
                      {s.celdas.every(c => !c) && <span className="rounded bg-red-50 px-1.5 text-[10px] font-medium text-red-700">falta día de pago</span>}
                      {puedeEditar && <button onClick={() => setSerie(s)} className="rounded p-0.5 text-stone-400 hover:text-marca" title="Cambiar día, cada cuándo o monto" aria-label={`Configurar ${s.concepto} de ${s.inm.nombre}`}><Pencil size={12} /></button>}</span>
                  </td>
                  <td className="px-2 py-1.5 text-xs text-stone-500">{PERIODOS[s.periodicidad]?.[0]}</td>
                  <td className="cifra px-2 py-1.5 text-center text-xs">{s.dia ?? '—'}</td>
                  <td className="cifra px-2 py-1.5 text-right text-xs">{dinero(s.monto)}</td>
                  {s.celdas.map((c, m) => <td key={m} className="px-0.5 py-1 text-center">{c ? (
                    <button onClick={() => setAccion({ s, c })}
                      title={`${ESTILO[c.estado].t} · ${deIso(c.fecha).toLocaleDateString('es-MX', { dateStyle: 'medium' })}${c.monto ? ` · ${dinero(c.monto)}` : ''}${c.real?.pagado_at ? ` · pagado el ${c.real.pagado_at}` : ''}`}
                      className={`cifra inline-block w-10 cursor-pointer rounded-md border py-1 text-xs ${ESTILO[c.estado].c} hover:ring-2 hover:ring-marca/40`}>
                      {c.estado === 'pagado' ? <Check size={12} className="mx-auto" /> : deIso(c.fecha).getDate()}
                    </button>) : <span className="text-stone-300">·</span>}</td>)}
                </tr>) })}
            </tbody>
            <tfoot><tr className="border-t-2 border-stone-200 text-xs font-semibold">
              <td className="sticky left-0 z-10 bg-panel px-3 py-2">Total del mes</td><td /><td /><td className="cifra px-2 py-2 text-right">{dinero(porMes.reduce((t, x) => t + x.monto, 0))}</td>
              {porMes.map((x, m) => <td key={m} className="cifra px-0.5 py-2 text-center text-[11px]">{x.monto ? `$${Math.round(x.monto / 1000)}k` : '—'}</td>)}
            </tr></tfoot>
          </table>
        </div>
        <p className="border-t border-stone-200 px-4 py-3 text-xs text-stone-500">
          {vis.length} conceptos de pago{sinDia ? ` · ${sinDia} sin día de pago: toca el lápiz junto al concepto para ponerle día` : ''}. Los recuadros punteados se calculan con la periodicidad; los de color son pagos registrados.
        </p>
      </div>

      {accion && <AccionesPago e={accion} puedeEditar={puedeEditar} onCerrar={() => setAccion(null)}
        onPagar={p => { setAccion(null); setPagar(p) }} onEditar={p => { setAccion(null); setEditar(p) }} onSerie={s => { setAccion(null); setSerie(s) }}
        onListo={msg => { setAccion(null); setAviso(msg); recargar() }} />}
      {serie && <SerieModal s={serie} onCerrar={() => setSerie(null)} onListo={msg => { setSerie(null); setAviso(msg); recargar() }} />}
      {pagar && <RegistrarPago pago={pagar} onCerrar={() => setPagar(null)} onListo={() => { setPagar(null); setAviso('Pago registrado; ya quedó programado el siguiente.'); recargar() }} />}
      {editar && <EditarPago pago={editar} inmuebleId={editar.inmueble_id} empresaId={editar.empresa_id} onCerrar={() => setEditar(null)} onListo={() => { setEditar(null); recargar() }} />}
      {nuevo && <NuevoPago fecha={nuevo} lista={lista} onCerrar={() => setNuevo(null)} onListo={() => { setNuevo(null); setAviso('Pago agregado al calendario.'); recargar() }} />}
    </div>
  )
}

/** Opciones de un pago del calendario: pagar, mover, cambiar el día de aquí en adelante, editar o quitar. */
function AccionesPago({ e, puedeEditar, onCerrar, onPagar, onEditar, onSerie, onListo }: { e: Evento; puedeEditar: boolean; onCerrar: () => void; onPagar: (p: Pago) => void; onEditar: (p: Pago) => void; onSerie: (s: Serie) => void; onListo: (msg: string) => void }) {
  const { s, c } = e, T = TIPOS_PAGO[s.tipo] ?? TIPOS_PAGO.otro
  const [fecha, setFecha] = useState(c.fecha)
  const [confirmar, setConfirmar] = useState(false)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const correr = async (f: () => Promise<unknown>, msg: string) => { setOcupado(true); setError(''); try { await f(); onListo(msg) } catch (x) { setError(mensajeError(x)); setOcupado(false) } }
  const editable = puedeEditar && c.estado !== 'pagado'
  const registro = c.real ?? s.pendientes[0] ?? s.ultimo
  return (
    <Modal abierto titulo={`${s.concepto} · ${s.inm.nombre}`} onCerrar={onCerrar} ancho="max-w-lg">
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-stone-200 p-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-marca/10 text-marca"><T.i size={18} /></span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium first-letter:uppercase">{fechaLarga(c.fecha)}</p>
            <p className="text-xs text-stone-500">{[s.proveedor, s.cuenta && `No. ${s.cuenta}`, PERIODOS[s.periodicidad]?.[0], s.dia && `día ${s.dia}`, etiquetaFiscal(s.fiscal)].filter(Boolean).join(' · ')}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2"><span className={`rounded-full border px-2 py-0.5 text-xs ${ESTILO[c.estado].c}`}>{ESTILO[c.estado].t}</span>{c.monto ? <span className="cifra text-sm font-semibold">{dinero(c.monto)}</span> : null}</p>
            {c.real?.pagado && <p className="mt-1 text-xs text-emerald-700">Pagado el {c.real.pagado_at}{c.real.referencia_pago ? ` · Ref. ${c.real.referencia_pago}` : ''}</p>}
          </div>
        </div>
        {!puedeEditar ? <p className="text-sm text-stone-500">Solo quien puede editar inmuebles cambia el calendario.</p> : c.estado === 'omitido' ? (
          <button className="btn-primario w-full justify-center" disabled={ocupado} onClick={() => correr(() => restaurarPago(e), 'El pago volvió al calendario.')}><RotateCcw size={15} />Regresar este pago al calendario</button>
        ) : <>
          {c.real && !c.real.pagado && <button className="btn-primario w-full justify-center" onClick={() => onPagar(c.real!)}><Check size={15} />Marcar como pagado</button>}
          {editable && <div className="rounded-xl border border-stone-200 p-3">
            <p className="mb-2 text-sm font-medium">Mover solo este pago a otro día</p>
            <div className="flex flex-wrap gap-2"><input type="date" className="campo !w-auto flex-1" value={fecha} onChange={x => setFecha(x.target.value)} />
              <button className="btn-sec" disabled={ocupado || !fecha || fecha === c.fecha} onClick={() => correr(() => moverPago(e, fecha), `Se movió al ${fechaLarga(fecha)}.`)}><MoveRight size={15} />Mover</button></div>
            <div className="mt-2 flex flex-wrap gap-1.5">{[-7, -1, 1, 7].map(d => <button key={d} className="rounded-full px-2.5 py-0.5 text-xs ring-1 ring-inset ring-stone-200 hover:ring-marca" onClick={() => setFecha(sumarDias(c.fecha, d))}>{d > 0 ? '+' : ''}{d} {Math.abs(d) === 1 ? 'día' : 'días'}</button>)}</div>
          </div>}
          <div className="grid gap-2 sm:grid-cols-2">
            <button className="btn-sec justify-center" onClick={() => onSerie(s)}><CalendarClock size={15} />Cambiar día de pago, cada cuándo o monto</button>
            {registro ? <button className="btn-sec justify-center" onClick={() => onEditar(registro)}><Pencil size={15} />Editar datos del servicio</button> : <Link to={`/inmuebles/${s.inm.id}`} className="btn-sec justify-center"><Pencil size={15} />Editar renta en el inmueble</Link>}
          </div>
          {editable && (confirmar ? <div className="rounded-xl border border-red-200 bg-red-50/60 p-3 text-sm">
            <p>¿Quitar el pago del <b>{fechaLarga(c.fecha)}</b>? Los demás meses siguen igual.</p>
            <div className="mt-2 flex justify-end gap-2"><button className="btn-sec" onClick={() => setConfirmar(false)}>Cancelar</button><button className="btn-peligro" disabled={ocupado} onClick={() => correr(() => quitarPago(e), 'Pago quitado del calendario. Activa «Ver quitados» para regresarlo.')}><Trash2 size={15} />Sí, quitar</button></div>
          </div> : <button className="btn-sec w-full justify-center !text-red-700" onClick={() => setConfirmar(true)}><Trash2 size={15} />Quitar solo este pago</button>)}
        </>}
        {error && <Aviso>{error}</Aviso>}
      </div>
    </Modal>
  )
}

/** Configura el concepto completo: día de pago, cada cuándo, monto y desde cuándo; o lo quita del calendario. */
function SerieModal({ s, onCerrar, onListo }: { s: Serie; onCerrar: () => void; onListo: (msg: string) => void }) {
  const dia0 = s.dia ?? 1
  const [f, setF] = useState({ dia: String(dia0), periodicidad: s.periodicidad, monto: s.monto != null ? String(s.monto) : '', proveedor: s.proveedor ?? '', cuenta: s.cuenta ?? '', fiscal: s.fiscal == null ? '' : s.fiscal ? 'si' : 'no',
    proximo: [...s.pendientes].sort((a, b) => a.fecha_limite.localeCompare(b.fecha_limite))[0]?.fecha_limite ?? siguienteFecha(dia0) })
  const [confirmar, setConfirmar] = useState(false)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const dia = Math.max(1, Math.min(31, Number(f.dia) || 1))
  const cambiarDia = (v: string) => { const d = Math.max(1, Math.min(31, Number(v) || 1)), p = deIso(f.proximo); setF({ ...f, dia: v, proximo: iso(p.getFullYear(), p.getMonth(), Math.min(d, finDeMes(p.getFullYear(), p.getMonth()))) }) }
  const paso = PERIODOS[f.periodicidad]?.[1] ?? 0
  const meses = paso ? Array.from({ length: 12 / paso }, (_, k) => MESES[(deIso(f.proximo).getMonth() + k * paso) % 12]) : []
  async function guardar() {
    setOcupado(true); setError('')
    try {
      await guardarSerie(s, { dia, periodicidad: f.periodicidad, monto: f.monto ? Number(f.monto) : null, proveedor: f.proveedor.trim() || null, cuenta: f.cuenta.trim() || null, fiscal: f.fiscal === '' ? null : f.fiscal === 'si', proximo: f.proximo })
      onListo(`${s.concepto} de ${s.inm.nombre}: ahora se paga el día ${dia}, ${PERIODOS[f.periodicidad]?.[0].toLowerCase()}.`)
    } catch (x) { setError(mensajeError(x)); setOcupado(false) }
  }
  async function quitarTodo() {
    setOcupado(true); setError('')
    try {
      if (s.pendientes.length) { const { error } = await supabase.from('inmueble_pagos').delete().in('id', s.pendientes.map(p => p.id)); if (error) throw error }
      onListo(`Se quitaron los pagos pendientes de ${s.concepto} de ${s.inm.nombre}. Los pagos ya hechos se conservan.`)
    } catch (x) { setError(mensajeError(x)); setOcupado(false) }
  }
  return (
    <Modal abierto titulo={`Configurar · ${s.concepto} de ${s.inm.nombre}`} onCerrar={onCerrar} ancho="max-w-lg">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Día de pago (1 a 31)"><input className="campo cifra" type="number" min={1} max={31} value={f.dia} onChange={e => cambiarDia(e.target.value)} /></Campo>
          <Campo label="Cada cuándo"><select className="campo" value={f.periodicidad} onChange={e => setF({ ...f, periodicidad: e.target.value })}>{Object.entries(PERIODOS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
          <Campo label="Próximo pago (desde aquí se repite)"><input className="campo" type="date" value={f.proximo} onChange={e => setF({ ...f, proximo: e.target.value, dia: String(deIso(e.target.value).getDate()) })} /></Campo>
          <Campo label="Monto"><input className="campo cifra" type="number" min="0" step="0.01" value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} /></Campo>
          <Campo label="A quién se paga"><input className="campo" value={f.proveedor} onChange={e => setF({ ...f, proveedor: e.target.value })} /></Campo>
          <Campo label="No. de servicio / cuenta"><input className="campo font-mono" value={f.cuenta} onChange={e => setF({ ...f, cuenta: e.target.value })} /></Campo>
          <Campo label="Fiscal / no fiscal" className="sm:col-span-2"><select className="campo" value={f.fiscal} onChange={e => setF({ ...f, fiscal: e.target.value })}><option value="">Sin definir</option><option value="si">Fiscal (con factura)</option><option value="no">No fiscal</option></select></Campo>
        </div>
        {paso > 1 && <p className="rounded-xl bg-marca/10 px-3 py-2 text-xs">Se pagará en: <b>{meses.join(', ')}</b> (día {dia}).</p>}
        <p className="text-xs text-stone-500">{s.pendientes.length ? `Se actualizan ${s.pendientes.length} pago(s) pendiente(s); los ya pagados no cambian.` : 'Se crea el próximo pago y desde ahí se repite solo cada vez que se marque pagado.'}</p>
        {error && <Aviso>{error}</Aviso>}
        {confirmar ? <div className="rounded-xl border border-red-200 bg-red-50/60 p-3 text-sm">
          <p>¿Quitar del calendario todos los pagos pendientes de <b>{s.concepto}</b>? Los pagos ya hechos se quedan en el historial.</p>
          <div className="mt-2 flex justify-end gap-2"><button className="btn-sec" onClick={() => setConfirmar(false)}>Cancelar</button><button className="btn-peligro" disabled={ocupado} onClick={quitarTodo}><Trash2 size={15} />Sí, quitar</button></div>
        </div> : <div className="flex flex-wrap justify-between gap-2">
          {s.pendientes.length ? <button className="btn-peligro" onClick={() => setConfirmar(true)}><Trash2 size={15} />Quitar concepto</button> : <span />}
          <div className="flex gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={ocupado} onClick={guardar}><Check size={15} />Guardar</button></div>
        </div>}
        {s.deRenta && <p className="text-xs text-stone-500">La renta sale de los datos del inmueble; al guardar también se actualiza su día de pago y monto.</p>}
      </div>
    </Modal>
  )
}

/** Agregar un pago en un día: primero se elige el inmueble y luego los datos. */
function NuevoPago({ fecha, lista, onCerrar, onListo }: { fecha: string; lista: Inmueble[]; onCerrar: () => void; onListo: () => void }) {
  const [inm, setInm] = useState<Inmueble | null>(null)
  const [q, setQ] = useState('')
  if (inm) return <EditarPago pago={{ fecha_limite: fecha, tipo: 'otro', periodicidad: 'mensual' }} inmuebleId={inm.id} empresaId={inm.empresa_id} onCerrar={onCerrar} onListo={onListo} />
  const vis = lista.filter(i => !q || `${i.codigo} ${i.nombre}`.toLowerCase().includes(q.toLowerCase())).slice(0, 60)
  return (
    <Modal abierto titulo={`Agregar pago · ${fechaLarga(fecha)}`} onCerrar={onCerrar} ancho="max-w-md">
      <p className="mb-2 text-sm text-stone-500">¿De qué inmueble es el pago?</p>
      <div className="relative mb-2"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input autoFocus className="campo !pl-9" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar inmueble…" /></div>
      <ul className="max-h-80 divide-y divide-stone-200 overflow-y-auto rounded-xl border border-stone-200">
        {vis.map(i => <li key={i.id}><button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-marca/10" onClick={() => setInm(i)}><span className="font-mono text-[11px] text-marca">{i.codigo}</span><span className="truncate">{i.nombre}</span></button></li>)}
        {vis.length === 0 && <li className="px-3 py-4 text-sm text-stone-500">No encontré ese inmueble.</li>}
      </ul>
    </Modal>
  )
}
