import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search, FileSpreadsheet, CalendarDays, CalendarRange, GripVertical, X, Plus, Wrench, CalendarClock, FileWarning, CircleDot, AlertTriangle, Check, ExternalLink, ClipboardCheck, BatteryCharging } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { libroExcel, descargar } from '../lib/excel'
import { Cargando, Modal, Aviso } from './ui'
import { TIPOS_DOC } from './Documentos'
import { proyectar, fechaEstimada, useReglaLlantas, type ProgMin, type Ritmo } from './MantenimientoExtra'
import { tipoEquipo } from '../lib/mantenimiento'
import { useReglaBaterias } from './Baterias'

/* Calendario de vehículos y maquinaria: servicios del plan, órdenes de trabajo, vencimientos de documentos y llantas.
   Lo que se mueve aquí se refleja en Mantenimiento (y al revés): mover una orden cambia su fecha programada,
   soltar un servicio del plan en un día crea la orden de trabajo para ese día. */

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const DIAS_S = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const isoDe = (d: Date) => iso(d.getFullYear(), d.getMonth(), d.getDate())
const deIso = (f: string) => new Date(f.slice(0, 10) + 'T12:00')
const finDeMes = (y: number, m: number) => new Date(y, m + 1, 0).getDate()
const hoyIso = () => isoDe(new Date())
const dias = (f: string) => Math.round((deIso(f).getTime() - deIso(hoyIso()).getTime()) / 864e5)
const sumarDias = (f: string, n: number) => { const d = deIso(f); d.setDate(d.getDate() + n); return isoDe(d) }
const lunesDe = (f: string) => { const d = deIso(f); return sumarDias(f, -((d.getDay() + 6) % 7)) }
const fechaLarga = (f: string) => deIso(f).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const pesos = (x: number | null | undefined) => x ? x.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }) : ''

type Veh = { id: string; codigo: string; numero_economico: string | null; descripcion: string; marca: string | null; modelo: string | null; empresa_id: string; empresa: string; categoria: string; es_vehiculo: boolean; placa: string | null }
type OT = { id: string; folio: string; activo_id: string; titulo: string; tipo: 'preventivo' | 'correctivo'; estatus: string; fecha_programada: string | null; fecha_fin: string | null; fecha_realizado: string | null; created_at: string; plan_id: string | null; costo: number | null; prioridad: string; revisiones: { sistema: string; resultado?: string | null; nota?: string; proxima_fecha?: string | null }[] | null }
type Doc = { id: string; activo_id: string; tipo: string; numero: string | null; fecha_vencimiento: string; costo: number | null }
type Clase = 'orden' | 'servicio' | 'revision' | 'documento' | 'llantas' | 'bateria'
type Estado = 'hecho' | 'vencido' | 'pronto' | 'pendiente' | 'proyectado'
type Evento = { k: string; clase: Clase; fecha: string; v: Veh; titulo: string; estado: Estado; monto?: number | null; ot?: OT; prog?: ProgMin & { tareas?: string[] }; doc?: Doc; nota?: string; movible: boolean }

const CLASE: Record<Clase, { t: string; i: typeof Wrench }> = {
  orden: { t: 'Orden de trabajo', i: Wrench },
  servicio: { t: 'Servicio del plan', i: CalendarClock },
  revision: { t: 'Revisión / rotación', i: ClipboardCheck },
  documento: { t: 'Vence documento', i: FileWarning },
  llantas: { t: 'Revisar llantas', i: CircleDot },
  bateria: { t: 'Revisar batería', i: BatteryCharging },
}
const ESTILO: Record<Estado, { c: string; t: string }> = {
  hecho: { c: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30', t: 'Hecho' },
  vencido: { c: 'bg-red-500/15 text-red-700 border-red-500/40 font-semibold', t: 'Vencido / atrasado' },
  pronto: { c: 'bg-amber-400/20 text-amber-800 border-amber-500/40 font-semibold', t: 'En 7 días o menos' },
  pendiente: { c: 'bg-marca/10 text-tinta border-marca/40', t: 'Programado (orden)' },
  proyectado: { c: 'border-dashed border-stone-300 text-stone-500', t: 'Calculado por el plan' },
}
const estadoFecha = (f: string, hecho = false): Estado => hecho ? 'hecho' : dias(f) < 0 ? 'vencido' : dias(f) <= 7 ? 'pronto' : 'pendiente'

export function CalendarioServicios({ prog, ritmos, abrirNueva }: { prog: (ProgMin & { tareas?: string[]; ot_abierta?: string | null })[]; ritmos: Map<string, Ritmo>; abrirNueva: (inicial: Record<string, unknown>, listo: () => void) => void }) {
  const { puedeResguardar } = useAuth()
  const regla = useReglaLlantas()
  const hoy = new Date()
  const [anio, setAnio] = useState(hoy.getFullYear())
  const [mes, setMes] = useState(hoy.getMonth())
  const [vista, setVista] = useState<'mes' | 'semana'>('mes')
  const [semana, setSemana] = useState(lunesDe(hoyIso()))
  const [vehs, setVehs] = useState<Veh[] | null>(null)
  const [ots, setOts] = useState<OT[]>([])
  const [docs, setDocs] = useState<Doc[]>([])
  const [llantas, setLlantas] = useState<{ activo_id: string; fecha: string }[]>([])
  const [baterias, setBaterias] = useState<{ activo_id: string; fecha: string; garantia_hasta: string | null }[]>([])
  const mesesBat = useReglaBaterias()
  const [q, setQ] = useState('')
  const [empresa, setEmpresa] = useState('')
  const [clase, setClase] = useState<'' | Clase>('')
  const [equipo, setEquipo] = useState<'' | 'vehiculo' | 'maquinaria'>('')
  const [accion, setAccion] = useState<Evento | null>(null)
  const [arrastre, setArrastre] = useState<Evento | null>(null)
  const [sobre, setSobre] = useState<string | null>(null)
  const [aviso, setAviso] = useState('')
  const [n, setN] = useState(0)
  const calRef = useRef<HTMLDivElement>(null)
  const recargar = () => setN(x => x + 1)

  useEffect(() => {
    supabase.from('v_activos').select('id,codigo,numero_economico,descripcion,marca,modelo,empresa_id,empresa,categoria,es_vehiculo,placa').eq('es_vehiculo', true).neq('estatus', 'baja').order('codigo').limit(3000).then(({ data }) => setVehs((data as Veh[]) ?? []))
  }, [])
  useEffect(() => {
    Promise.all([
      supabase.from('ordenes_trabajo').select('id,folio,activo_id,titulo,tipo,estatus,fecha_programada,fecha_fin,fecha_realizado,created_at,plan_id,costo,prioridad,revisiones').neq('estatus', 'cancelada').gte('created_at', `${anio - 1}-01-01`).limit(10000),
      supabase.from('documentos').select('id,activo_id,tipo,numero,fecha_vencimiento,costo').eq('vigente', true).not('fecha_vencimiento', 'is', null).gte('fecha_vencimiento', `${anio}-01-01`).lte('fecha_vencimiento', `${anio}-12-31`).limit(10000),
      supabase.from('llantas_cambios').select('activo_id,fecha').order('fecha', { ascending: false }).limit(10000),
      supabase.from('baterias_cambios').select('activo_id,fecha,garantia_hasta').order('fecha', { ascending: false }).limit(10000),
    ]).then(([o, d, l, b]) => { setBaterias((b.data as typeof baterias) ?? []); setOts((o.data as OT[]) ?? []); setDocs((d.data as Doc[]) ?? []); setLlantas((l.data as { activo_id: string; fecha: string }[]) ?? []) })
  }, [anio, n])

  const eventos = useMemo(() => {
    if (!vehs) return []
    const porId = new Map(vehs.map(v => [v.id, v]))
    const ev: Evento[] = []
    const enAnio = (f: string | null | undefined) => !!f && f.startsWith(String(anio))
    // Órdenes de trabajo: abiertas en su fecha programada, terminadas en su fecha de cierre
    for (const o of ots) {
      const v = porId.get(o.activo_id); if (!v) continue
      for (const [i, r] of (o.revisiones ?? []).entries()) if (r.proxima_fecha && enAnio(r.proxima_fecha) && o.estatus === 'terminada')
        ev.push({ k: `r${o.id}|${i}`, clase: 'revision', fecha: r.proxima_fecha, v, titulo: `${r.sistema}${r.resultado === 'cambiar' ? ' · cambiar' : r.resultado === 'atencion' ? ' · atención' : ''}`, estado: dias(r.proxima_fecha) < 0 ? 'vencido' : dias(r.proxima_fecha) <= 7 ? 'pronto' : 'proyectado', ot: o, movible: false, nota: `de ${o.folio}${r.nota ? ` · ${r.nota}` : ''}` })
      const hecha = o.estatus === 'terminada', f = hecha ? (o.fecha_realizado ?? o.fecha_fin ?? o.fecha_programada) : (o.fecha_programada ?? o.created_at)
      if (!f || !enAnio(f)) continue
      ev.push({ k: 'o' + o.id, clase: 'orden', fecha: f.slice(0, 10), v, titulo: `${o.folio} · ${o.titulo}`, estado: estadoFecha(f, hecha), monto: o.costo, ot: o, movible: !hecha, nota: o.tipo })
    }
    // Servicios que tocan por el plan (si ya tienen orden abierta, la orden es la que se ve)
    for (const p of prog) {
      const v = porId.get(p.activo_id); if (!v) continue
      const r = ritmos.get(p.activo_id + '|' + p.disparo)
      let meses = proyectar(p, r, anio)
      const base = p.disparo === 'dias' ? p.proxima_fecha : (p.restante <= 0 ? hoyIso() : fechaEstimada(p.restante, r))
      const abierta = ots.some(o => o.plan_id === p.plan_id && o.activo_id === p.activo_id && !['terminada', 'cancelada'].includes(o.estatus))
      const dia = base ? deIso(base).getDate() : 15
      if (base && p.restante <= 0) meses = [...new Set([...meses, Number(base.slice(5, 7)) - 1])]
      for (const m of meses) {
        let f = iso(anio, m, Math.min(dia, finDeMes(anio, m)))
        if (base && base.slice(0, 7) === f.slice(0, 7)) f = base
        if (abierta && base && f === base) continue
        const hecho = ots.some(o => o.plan_id === p.plan_id && o.activo_id === p.activo_id && o.estatus === 'terminada' && (o.fecha_realizado ?? o.fecha_fin ?? '').slice(0, 7) === f.slice(0, 7))
        if (hecho) continue
        ev.push({ k: `p${p.plan_id}|${p.activo_id}|${f}`, clase: 'servicio', fecha: f, v, titulo: p.plan, estado: dias(f) < 0 ? 'vencido' : dias(f) <= 7 ? 'pronto' : 'proyectado', prog: p, movible: true,
          nota: p.disparo === 'dias' ? `cada ${p.intervalo} días` : `cada ${p.intervalo.toLocaleString('es-MX')} ${p.disparo}${r?.ritmo_dia ? '' : ' (sin ritmo, fecha aproximada)'}` })
      }
    }
    // Vencimientos de documentos
    for (const d of docs) {
      const v = porId.get(d.activo_id); if (!v) continue
      ev.push({ k: 'd' + d.id, clase: 'documento', fecha: d.fecha_vencimiento, v, titulo: TIPOS_DOC[d.tipo]?.texto ?? d.tipo, estado: estadoFecha(d.fecha_vencimiento), monto: d.costo, doc: d, movible: false, nota: d.numero ?? undefined })
    }
    // Llantas: fecha en que se cumplen los días de la regla desde el último cambio
    const vistos = new Set<string>()
    for (const l of llantas) {
      if (vistos.has(l.activo_id)) continue; vistos.add(l.activo_id)
      const v = porId.get(l.activo_id); if (!v) continue
      const f = sumarDias(l.fecha, regla.dias)
      if (!enAnio(f)) continue
      ev.push({ k: 'l' + l.activo_id, clase: 'llantas', fecha: f, v, titulo: 'Revisar / cambiar llantas', estado: estadoFecha(f), movible: false, nota: `${regla.dias} días desde el cambio del ${l.fecha}` })
    }
    const vistasB = new Set<string>()
    for (const b of baterias) {
      if (vistasB.has(b.activo_id)) continue; vistasB.add(b.activo_id)
      const v = porId.get(b.activo_id); if (!v) continue
      const f = sumarDias(b.fecha, Math.round(mesesBat * 30.4))
      if (enAnio(f)) ev.push({ k: 'b' + b.activo_id, clase: 'bateria', fecha: f, v, titulo: 'Revisar / cambiar batería', estado: estadoFecha(f), movible: false, nota: `${mesesBat} meses desde el cambio del ${b.fecha}` })
      if (b.garantia_hasta && enAnio(b.garantia_hasta)) ev.push({ k: 'bg' + b.activo_id, clase: 'bateria', fecha: b.garantia_hasta, v, titulo: 'Vence garantía de batería', estado: estadoFecha(b.garantia_hasta), movible: false, nota: `batería instalada el ${b.fecha}` })
    }
    return ev
  }, [vehs, ots, docs, llantas, baterias, mesesBat, prog, ritmos, anio, regla.dias])

  const vis = useMemo(() => eventos.filter(e => (!empresa || e.v.empresa_id === empresa) && (!clase || e.clase === clase)
    && (!equipo || (tipoEquipo(e.v.categoria, e.v.es_vehiculo) === 'maquinaria' ? 'maquinaria' : 'vehiculo') === equipo)
    && (!q || `${e.v.codigo} ${e.v.numero_economico ?? ''} ${e.v.descripcion} ${e.v.marca ?? ''} ${e.v.modelo ?? ''} ${e.v.placa ?? ''} ${e.titulo}`.toLowerCase().includes(q.toLowerCase()))), [eventos, empresa, clase, equipo, q])
  const porFecha = useMemo(() => { const m = new Map<string, Evento[]>(); for (const e of vis) m.set(e.fecha, [...(m.get(e.fecha) ?? []), e]); return m }, [vis])
  const empresas = useMemo(() => [...new Map((vehs ?? []).map(v => [v.empresa_id, v.empresa])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [vehs])
  if (!vehs) return <Cargando />

  const nombreV = (v: Veh) => `${v.numero_economico || v.codigo} · ${[v.marca, v.modelo].filter(Boolean).join(' ') || v.descripcion}`
  const porMes = MESES.map((_, m) => { const es = vis.filter(e => Number(e.fecha.slice(5, 7)) - 1 === m); return { n: es.length, serv: es.filter(e => e.clase === 'orden' || e.clase === 'servicio').length, hechos: es.filter(e => e.estado === 'hecho').length } })
  const maxBarra = Math.max(1, ...porMes.map(x => x.n))
  const atrasados = vis.filter(e => e.estado === 'vencido'), pronto = vis.filter(e => e.estado === 'pronto')
  const mesActual = anio === hoy.getFullYear() ? porMes[hoy.getMonth()] : null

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
  /** Programa el servicio del plan como orden de trabajo en esa fecha (queda en Mantenimiento → Órdenes). */
  const programar = (e: Evento, fecha: string) => abrirNueva({ activo_id: e.v.id, plan_id: e.prog!.plan_id, tipo: 'preventivo', titulo: e.prog!.plan, fecha_programada: fecha, checklist: (e.prog!.tareas ?? []).map(t => ({ tarea: t, hecho: false })) },
    () => { setAviso(`Se creó la orden de ${e.prog!.plan} para ${nombreV(e.v)} el ${fechaLarga(fecha)}. Ya aparece en Mantenimiento → Órdenes.`); recargar() })
  const moverOT = (e: Evento, fecha: string) => hacer(async () => { const { error } = await supabase.from('ordenes_trabajo').update({ fecha_programada: fecha }).eq('id', e.ot!.id); if (error) throw error }, `${e.ot!.folio} se movió al ${fechaLarga(fecha)}.`)
  const soltar = (fecha: string) => {
    const e = arrastre; setArrastre(null); setSobre(null)
    if (!e || !puedeResguardar || fecha === e.fecha) return
    if (e.clase === 'orden') moverOT(e, fecha)
    else if (e.clase === 'servicio') programar(e, fecha)
  }
  const excel = () => descargar(libroExcel<Evento>([{ nombre: `Calendario ${anio}`, titulo: `Calendario de vehículos y maquinaria · ${anio}`, filas: [...vis].sort((a, b) => a.fecha.localeCompare(b.fecha)), columnas: [
    { titulo: 'Fecha', valor: e => e.fecha, ancho: 12 }, { titulo: 'Qué', valor: e => CLASE[e.clase].t, ancho: 18 }, { titulo: 'Unidad', valor: e => nombreV(e.v), ancho: 32 }, { titulo: 'Placa', valor: e => e.v.placa ?? '', ancho: 12 },
    { titulo: 'Empresa', valor: e => e.v.empresa, ancho: 22 }, { titulo: 'Detalle', valor: e => e.titulo, ancho: 34 }, { titulo: 'Estado', valor: e => ESTILO[e.estado].t, ancho: 20 }, { titulo: 'Monto', valor: e => e.monto ?? '', ancho: 12 },
  ] }]), `calendario-vehiculos-${anio}.xlsx`)

  const chip = (e: Evento, grande?: boolean) => { const C = CLASE[e.clase]; const mov = puedeResguardar && e.movible; return (
    <button key={e.k} draggable={mov} onDragStart={ev => { ev.dataTransfer.effectAllowed = 'move'; setArrastre(e) }} onDragEnd={() => { setArrastre(null); setSobre(null) }}
      onClick={ev => { ev.stopPropagation(); setAccion(e) }} title={`${C.t} · ${e.titulo} · ${nombreV(e.v)} · ${ESTILO[e.estado].t}`}
      className={`flex w-full min-w-0 items-center gap-1 rounded-md border px-1.5 text-left ${grande ? 'py-1.5 text-xs' : 'py-0.5 text-[11px]'} ${ESTILO[e.estado].c} hover:ring-2 hover:ring-marca/40 ${mov ? 'cursor-grab active:cursor-grabbing' : ''}`}>
      {e.estado === 'hecho' ? <Check size={11} className="shrink-0" /> : <C.i size={11} className="shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{grande ? <><b className="font-semibold">{e.titulo}</b><span className="block truncate opacity-80">{nombreV(e.v)}</span></> : `${e.v.numero_economico || e.v.codigo} · ${e.titulo}`}</span>
    </button>) }
  const dia = (f: string, alto?: boolean) => {
    const es = porFecha.get(f) ?? [], fuera = !f.startsWith(primero.slice(0, 7)) && vista === 'mes', esHoy = f === hoyIso(), max = alto ? 99 : 3
    return (
      <div key={f} onDragOver={ev => { if (arrastre) { ev.preventDefault(); setSobre(f) } }} onDragLeave={() => setSobre(s => s === f ? null : s)} onDrop={ev => { ev.preventDefault(); soltar(f) }}
        className={`group/dia relative min-w-0 border-b border-r border-stone-200 p-1 ${alto ? 'min-h-[64px] sm:min-h-[260px]' : 'min-h-[92px]'} ${fuera ? 'bg-stone-100/40 opacity-60' : ''} ${sobre === f ? 'bg-marca/15 ring-2 ring-inset ring-marca' : ''}`}>
        <div className="mb-1 flex items-center justify-between">
          <span className={`cifra grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs ${esHoy ? 'bg-marca font-semibold text-[#120D04]' : 'text-stone-500'}`}>{alto ? `${DIAS_S[(deIso(f).getDay() + 6) % 7]} ${deIso(f).getDate()}` : deIso(f).getDate()}</span>
          {puedeResguardar && <button onClick={() => abrirNueva({ tipo: 'correctivo', fecha_programada: f }, () => { setAviso(`Se creó la orden para el ${fechaLarga(f)}.`); recargar() })} className="rounded p-0.5 text-stone-400 transition hover:bg-marca/15 hover:text-marca focus:opacity-100 group-hover/dia:opacity-100 sm:opacity-0" aria-label={`Nueva orden el ${fechaLarga(f)}`} title="Nueva orden de trabajo este día"><Plus size={14} /></button>}
        </div>
        <div className="hidden space-y-0.5 sm:block">{es.slice(0, max).map(e => chip(e, alto))}
          {es.length > max && <button onClick={() => abrirSemana(lunesDe(f))} className="w-full text-left text-[11px] font-medium text-marca hover:underline">+{es.length - max} más</button>}</div>
        {es.length > 0 && !alto && <button onClick={() => vista === 'mes' ? abrirSemana(lunesDe(f)) : undefined} className="cifra rounded-full bg-marca/20 px-1.5 text-[10px] font-semibold text-marca sm:hidden">{es.length}</button>}
        {alto && <div className="space-y-1 sm:hidden">{es.map(e => chip(e, true))}</div>}
      </div>)
  }

  // Tabla del año por unidad
  const unidades = [...new Map(vis.map(e => [e.v.id, e.v])).values()].sort((a, b) => (a.numero_economico || a.codigo).localeCompare(b.numero_economico || b.codigo))

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([[CalendarClock, mesActual ? `Este mes (${MESES_L[hoy.getMonth()]})` : `En ${anio}`, String(mesActual ? mesActual.n : vis.length), mesActual ? `${mesActual.serv} servicios · ${mesActual.hechos} hechos` : 'eventos', false],
          [AlertTriangle, 'Atrasados', String(atrasados.length), 'servicios, órdenes o documentos', atrasados.length > 0],
          [Wrench, 'En 7 días', String(pronto.length), 'lo que viene', false],
          [FileWarning, `Documentos que vencen en ${anio}`, String(vis.filter(e => e.clase === 'documento').length), 'pólizas, verificaciones, tenencias…', false]] as [typeof Wrench, string, string, string, boolean][]).map(([I, t, v, sub, rojo]) => (
          <div key={t} className={`tarjeta p-4 ${rojo ? '!border-red-200' : ''}`}><I size={18} className={rojo ? 'text-red-700' : 'text-marca'} /><p className={`cifra mt-2 text-xl font-semibold sm:text-2xl ${rojo ? 'text-red-700' : ''}`}>{v}</p><p className="text-xs text-stone-500">{t} · {sub}</p></div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" value={q} onChange={e => setQ(e.target.value)} placeholder="No. económico, placa, marca, servicio…" /></div>
        <select className="campo !w-auto" value={equipo} onChange={e => setEquipo(e.target.value as typeof equipo)} aria-label="Tipo de equipo"><option value="">Vehículos y maquinaria</option><option value="vehiculo">Solo vehículos</option><option value="maquinaria">Solo maquinaria</option></select>
        <select className="campo !w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{empresas.map(([id, nom]) => <option key={id} value={id}>{nom}</option>)}</select>
        <select className="campo !w-auto" value={clase} onChange={e => setClase(e.target.value as typeof clase)} aria-label="Qué ver"><option value="">Todo</option>{(Object.keys(CLASE) as Clase[]).map(k => <option key={k} value={k}>{CLASE[k].t}</option>)}</select>
        <button className="btn-sec" onClick={excel}><FileSpreadsheet size={16} />Excel</button>
        {puedeResguardar && <button className="btn-primario" onClick={() => abrirNueva({ tipo: 'correctivo', fecha_programada: vista === 'semana' ? semana : hoyIso() }, () => { setAviso('Se creó la orden de trabajo.'); recargar() })}><Plus size={16} />Nueva orden</button>}
      </div>

      <div className="tarjeta mb-5 p-4">
        <div className="mb-3 flex items-center gap-2">
          <button className="rounded-lg p-1 text-stone-500 hover:text-marca" onClick={() => setAnio(a => a - 1)} aria-label="Año anterior"><ChevronLeft size={16} /></button>
          <p className="text-sm font-semibold">Carga por mes · <span className="cifra">{anio}</span></p>
          <button className="rounded-lg p-1 text-stone-500 hover:text-marca" onClick={() => setAnio(a => a + 1)} aria-label="Año siguiente"><ChevronRight size={16} /></button>
        </div>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
          {porMes.map((x, m) => { const on = mes === m && vista === 'mes', actual = anio === hoy.getFullYear() && m === hoy.getMonth(); return (
            <button key={m} onClick={() => { setMes(m); setVista('mes'); calRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2 transition ${on ? 'border-marca bg-marca/15' : 'border-transparent hover:border-stone-200'}`}>
              <span className="flex h-16 w-full items-end justify-center"><span className={`w-5 rounded-t ${actual ? 'bg-marca' : 'bg-marca/45'}`} style={{ height: `${Math.max(4, (x.n / maxBarra) * 64)}px` }} /></span>
              <span className={`text-xs ${actual ? 'font-semibold text-marca' : 'text-stone-600'}`}>{MESES[m]}</span>
              <span className="cifra text-[11px] text-stone-500">{x.serv} serv.</span>
              <span className="cifra text-[10px] text-stone-400">{x.n} total</span>
            </button>) })}
        </div>
      </div>

      <div ref={calRef} className="tarjeta mb-5 scroll-mt-24 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-3 py-2.5">
          <div className="flex min-w-0 basis-full items-center gap-1 sm:flex-1 sm:basis-0">
            <div className="flex shrink-0 items-center">
              <button className="rounded-lg p-1.5 text-stone-500 hover:text-marca" onClick={() => vista === 'mes' ? irMes(mes - 1) : irSemana(sumarDias(semana, -7))} aria-label="Anterior"><ChevronLeft size={18} /></button>
              <button className="rounded-lg p-1.5 text-stone-500 hover:text-marca" onClick={() => vista === 'mes' ? irMes(mes + 1) : irSemana(sumarDias(semana, 7))} aria-label="Siguiente"><ChevronRight size={18} /></button>
            </div>
            <p className="min-w-0 flex-1 truncate font-semibold first-letter:uppercase">{vista === 'mes' ? `${MESES_L[mes]} ${anio}` : `Semana del ${deIso(semana).getDate()} de ${MESES_L[deIso(semana).getMonth()]} al ${deIso(diasSemana[6]).getDate()} de ${MESES_L[deIso(diasSemana[6]).getMonth()]}`}
              <span className="ml-2 text-xs font-normal text-stone-500">{listaVista.length} eventos</span></p>
          </div>
          <button className="btn-sec !py-1.5 text-xs" onClick={() => { const h = hoyIso(); setAnio(Number(h.slice(0, 4))); setMes(Number(h.slice(5, 7)) - 1); setSemana(lunesDe(h)) }}>Hoy</button>
          <div className="flex rounded-xl border border-stone-200 p-0.5 text-xs" role="tablist">
            <button role="tab" aria-selected={vista === 'mes'} onClick={() => setVista('mes')} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${vista === 'mes' ? 'bg-marca text-[#120D04]' : 'text-stone-500'}`}><CalendarDays size={14} />Mes</button>
            <button role="tab" aria-selected={vista === 'semana'} onClick={() => { if (!semana.startsWith(primero.slice(0, 7)) && !sumarDias(semana, 6).startsWith(primero.slice(0, 7))) setSemana(lunesDe(anio === hoy.getFullYear() && mes === hoy.getMonth() ? hoyIso() : primero)); setVista('semana') }} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${vista === 'semana' ? 'bg-marca text-[#120D04]' : 'text-stone-500'}`}><CalendarRange size={14} />Semana</button>
          </div>
        </div>
        {puedeResguardar && <p className="flex items-center gap-1.5 border-b border-stone-200 px-3 py-1.5 text-[11px] text-stone-500"><GripVertical size={12} />Arrastra una orden para cambiarle la fecha · arrastra un servicio del plan a un día para programarlo (se crea la orden) · toca cualquier evento para ver opciones · + en un día para una orden nueva.</p>}
        {aviso && <div className="flex items-center gap-2 border-b border-stone-200 bg-marca/10 px-3 py-2 text-xs"><span className="flex-1">{aviso}</span><button onClick={() => setAviso('')} aria-label="Cerrar aviso"><X size={14} /></button></div>}
        <div className="overflow-x-auto"><div className="min-w-[340px]">
          <div className={`grid border-l border-stone-200 ${vista === 'mes' ? 'grid-cols-[34px_repeat(7,minmax(0,1fr))]' : 'grid-cols-1 border-t sm:grid-cols-7 sm:border-t-0'}`}>
            {vista === 'mes' && <span className="border-b border-r border-stone-200" />}
            {DIAS_S.map((d, k) => <span key={d} className={`${vista === 'semana' ? 'hidden sm:block' : ''} border-b border-r border-stone-200 py-1.5 text-center text-[11px] font-medium uppercase tracking-wider ${k > 4 ? 'text-stone-400' : 'text-stone-500'}`}>{d}</span>)}
            {vista === 'mes' ? semanasMes.map(sem => [
              <button key={'s' + sem[0]} onClick={() => abrirSemana(sem[0])} title="Ver esta semana" className="grid place-items-center border-b border-r border-stone-200 text-[10px] text-stone-400 hover:bg-marca/10 hover:text-marca"><span className="-rotate-90 whitespace-nowrap">Sem {Math.ceil((deIso(sem[3]).getTime() - new Date(deIso(sem[3]).getFullYear(), 0, 1).getTime()) / 6048e5 + 0.01)}</span></button>,
              ...sem.map(f => dia(f))]) : diasSemana.map(f => dia(f, true))}
          </div>
        </div></div>
      </div>

      <div className="tarjeta mb-5 overflow-hidden">
        <p className="border-b border-stone-200 px-4 py-3 text-sm font-semibold">{vista === 'mes' ? `Lista de ${MESES_L[mes]}` : 'Lista de la semana'} <span className="font-normal text-stone-500">· {listaVista.length}</span></p>
        {listaVista.length === 0 ? <p className="px-4 py-6 text-sm text-stone-500">Nada en este periodo.</p> : <ul className="divide-y divide-stone-200">
          {listaVista.map(e => { const C = CLASE[e.clase]; return (
            <li key={e.k} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="w-12 shrink-0 text-center"><span className="cifra block text-lg font-semibold leading-none">{deIso(e.fecha).getDate()}</span><span className="text-[10px] uppercase text-stone-500">{DIAS_S[(deIso(e.fecha).getDay() + 6) % 7]}</span></span>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-marca/10 text-marca"><C.i size={15} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{e.titulo} <Link to={`/activos/${e.v.id}`} className="font-normal text-stone-500 hover:text-marca">· {nombreV(e.v)}</Link></p>
                <p className="truncate text-xs text-stone-500">{[C.t, e.nota, e.v.placa && `Placa ${e.v.placa}`, e.v.empresa].filter(Boolean).join(' · ')}</p>
              </div>
              {e.monto ? <span className="cifra text-sm">{pesos(e.monto)}</span> : null}
              <span className={`rounded-full border px-2.5 py-0.5 text-xs ${ESTILO[e.estado].c}`}>{ESTILO[e.estado].t}</span>
              <button className="btn-sec !px-2.5 !py-1.5 text-xs" onClick={() => setAccion(e)}>Opciones</button>
            </li>) })}
        </ul>}
      </div>

      <div className="tarjeta overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-stone-200 px-4 py-3 text-[11px] text-stone-500">
          <span className="text-sm font-semibold text-tinta">Todo el año {anio} por unidad</span>
          {(Object.keys(ESTILO) as Estado[]).map(k => <span key={k} className="inline-flex items-center gap-1.5"><span className={`inline-block h-3 w-5 rounded border ${ESTILO[k].c}`} />{ESTILO[k].t}</span>)}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-stone-500"><th className="sticky left-0 z-10 bg-panel px-3 py-2">Unidad</th>{MESES.map((t, m) => <th key={t} className={`px-1 py-2 text-center ${anio === hoy.getFullYear() && m === hoy.getMonth() ? 'text-marca' : ''}`}><button onClick={() => { setMes(m); setVista('mes'); calRef.current?.scrollIntoView({ behavior: 'smooth' }) }} className="uppercase hover:text-marca">{t}</button></th>)}</tr></thead>
            <tbody className="divide-y divide-stone-200">
              {unidades.slice(0, 400).map(v => (
                <tr key={v.id} className="hover:bg-marca/5">
                  <td className="sticky left-0 z-10 max-w-[260px] bg-panel px-3 py-1.5"><Link to={`/activos/${v.id}`} className="block truncate font-mono text-[11px] text-marca">{v.numero_economico || v.codigo}{v.placa ? ` · ${v.placa}` : ''}</Link><span className="block truncate text-xs">{[v.marca, v.modelo].filter(Boolean).join(' ') || v.descripcion}</span></td>
                  {MESES.map((_, m) => { const es = vis.filter(e => e.v.id === v.id && Number(e.fecha.slice(5, 7)) - 1 === m); return (
                    <td key={m} className="px-0.5 py-1 text-center align-top"><div className="flex flex-col items-center gap-0.5">{es.slice(0, 3).map(e => { const C = CLASE[e.clase]; return (
                      <button key={e.k} onClick={() => setAccion(e)} title={`${C.t} · ${e.titulo} · ${fechaLarga(e.fecha)}`} className={`cifra inline-flex w-12 items-center justify-center gap-0.5 rounded-md border py-0.5 text-[11px] ${ESTILO[e.estado].c}`}><C.i size={10} />{deIso(e.fecha).getDate()}</button>) })}
                      {es.length > 3 && <span className="text-[10px] text-stone-500">+{es.length - 3}</span>}</div></td>) })}
                </tr>))}
            </tbody>
          </table>
        </div>
      </div>

      {accion && <Opciones e={accion} puede={puedeResguardar} onCerrar={() => setAccion(null)}
        onMover={f => { const e = accion; setAccion(null); if (e.clase === 'orden') moverOT(e, f); else if (e.clase === 'servicio') programar(e, f) }} />}
    </div>
  )
}

function Opciones({ e, puede, onCerrar, onMover }: { e: Evento; puede: boolean; onCerrar: () => void; onMover: (f: string) => void }) {
  const [f, setF] = useState(e.fecha < hoyIso() && e.clase === 'servicio' ? hoyIso() : e.fecha)
  const C = CLASE[e.clase]
  return (
    <Modal abierto titulo={e.titulo} onCerrar={onCerrar} ancho="max-w-md">
      <div className="space-y-4">
        <div className="rounded-xl border border-stone-200 p-3 text-sm">
          <p className="flex items-center gap-2 font-medium"><C.i size={15} className="text-marca" />{C.t}</p>
          <p className="mt-1 text-stone-600">{e.v.numero_economico || e.v.codigo} · {[e.v.marca, e.v.modelo].filter(Boolean).join(' ') || e.v.descripcion}{e.v.placa ? ` · ${e.v.placa}` : ''}</p>
          <p className="text-xs text-stone-500 first-letter:uppercase">{fechaLarga(e.fecha)} · {ESTILO[e.estado].t}{e.nota ? ` · ${e.nota}` : ''}</p>
        </div>
        {puede && e.movible && (
          <div>
            <span className="etiqueta">{e.clase === 'orden' ? 'Cambiar la fecha programada' : 'Programar la orden de trabajo para el día'}</span>
            <div className="flex gap-2"><input type="date" className="campo" value={f} onChange={x => setF(x.target.value)} /><button className="btn-primario shrink-0" disabled={!f || (e.clase === 'orden' && f === e.fecha)} onClick={() => onMover(f)}>{e.clase === 'orden' ? 'Mover' : <><Wrench size={15} />Programar</>}</button></div>
            {e.clase === 'servicio' && <p className="mt-1 text-[11px] text-stone-500">Se crea la orden preventiva con las tareas del plan y aparece en Mantenimiento → Órdenes.</p>}
          </div>
        )}
        {e.clase === 'documento' && <Aviso tipo="info">Para renovarlo, sube el documento nuevo en el expediente del vehículo; el calendario toma la nueva fecha de vencimiento.</Aviso>}
        {e.clase === 'revision' && puede && <Aviso tipo="info">Se pidió en la orden {e.ot?.folio}. Programa la orden de trabajo con el botón “Nueva orden” o desde el + del día.</Aviso>}
        {e.clase === 'bateria' && <Aviso tipo="info">Cuando se cambie, regístralo en la ficha del vehículo (sección Batería) o en Mantenimiento → Baterías.</Aviso>}
        {e.clase === 'llantas' && <Aviso tipo="info">Cuando se cambien, regístralo en la ficha del vehículo (sección Llantas) o en Mantenimiento → Llantas.</Aviso>}
        <div className="flex flex-wrap justify-end gap-2">
          {e.ot && <Link className="btn-sec" to={`/mantenimiento/ot/${e.ot.id}`}><ExternalLink size={15} />Abrir orden</Link>}
          {e.clase === 'documento' && <Link className="btn-sec" to={`/documentos-vehiculos?v=${e.v.id}`}><ExternalLink size={15} />Expediente</Link>}
          <Link className="btn-sec" to={`/activos/${e.v.id}`}><ExternalLink size={15} />Ficha</Link>
          <button className="btn-sec" onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
    </Modal>
  )
}
