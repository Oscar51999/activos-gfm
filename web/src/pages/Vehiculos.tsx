import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Car, Wrench, CalendarDays, ClipboardCheck, Fuel, Receipt, FileSignature, Gavel, Route, Leaf, CircleDot, BatteryCharging, BarChart3, Search, Radar, AlertTriangle, Gauge, Tractor, FileSpreadsheet, ChevronDown, History } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { libroExcel, descargar } from '../lib/excel'
import { Cargando, Vacio } from '../components/ui'
import FotoActivo from '../components/FotoActivo'
import { estadoLlantas, useReglaLlantas, LECTURA_VIEJA, type CambioLlanta, type Ritmo } from '../components/MantenimientoExtra'
import { estadoBateria, useReglaBaterias, type CambioBateria } from '../components/Baterias'
import { tipoEquipo } from '../lib/mantenimiento'
import { TIPOS_DOC } from '../components/Documentos'
const nombreDoc = (t: string) => TIPOS_DOC[t]?.texto.replace(' (comprobante)', '') ?? t

/* Módulo "Vehículos y maquinaria": todas las unidades con su semáforo y la entrada a todo lo de flotilla. */

type U = { id: string; codigo: string; numero_economico: string | null; descripcion: string; marca: string | null; modelo: string | null; placa: string | null; empresa: string; empresa_id: string
  categoria: string; es_vehiculo: boolean; responsable: string | null; estatus: string; foto_principal: string | null; modelo_foto: string | null; ultimo_uso: string | null }
type Nivel = 'ok' | 'aviso' | 'mal' | 'nd'
const COLOR: Record<Nivel, string> = { ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200', aviso: 'bg-amber-50 text-amber-800 ring-amber-200', mal: 'bg-red-50 text-red-700 ring-red-200', nd: 'bg-stone-100 text-stone-400 ring-stone-200' }
const PUNTO: Record<Nivel, string> = { ok: 'bg-emerald-500', aviso: 'bg-amber-500', mal: 'bg-red-500', nd: 'bg-stone-300' }
const peor = (ns: Nivel[]): Nivel => ns.includes('mal') ? 'mal' : ns.includes('aviso') ? 'aviso' : ns.every(n => n === 'nd') ? 'nd' : 'ok'
type Sem = { k: string; t: string; n: Nivel; d: string }

const MODULOS: { to: string; t: string; d: string; i: typeof Car; ruta: string }[] = [
  { to: '/mantenimiento', t: 'Mantenimiento', d: 'Programa, órdenes y planes', i: Wrench, ruta: '/mantenimiento' },
  { to: '/mantenimiento?tab=calendario', t: 'Calendario', d: 'Servicios, documentos y llantas', i: CalendarDays, ruta: '/mantenimiento' },
  { to: '/checklist-vehicular', t: 'Checklist vehicular', d: 'Fotos, km y golpes', i: ClipboardCheck, ruta: '/checklist-vehicular' },
  { to: '/documentos-vehiculos', t: 'Expediente', d: 'Póliza, tarjeta, revista, costos', i: FileSignature, ruta: '/documentos-vehiculos' },
  { to: '/combustible', t: 'Combustible', d: 'Cargas y rendimiento', i: Fuel, ruta: '/combustible' },
  { to: '/mantenimiento?tab=llantas', t: 'Llantas', d: 'Cambios y avisos', i: CircleDot, ruta: '/mantenimiento' },
  { to: '/mantenimiento?tab=baterias', t: 'Baterías', d: 'Cambios y garantías', i: BatteryCharging, ruta: '/mantenimiento' },
  { to: '/mantenimiento?tab=costos', t: 'Costos por unidad', d: 'Tipo, marca, modelo y año', i: BarChart3, ruta: '/mantenimiento' },
  { to: '/costo-vehiculos', t: 'Costo por vehículo', d: 'Gasto total por unidad', i: Receipt, ruta: '/costo-vehiculos' },
  { to: '/multas', t: 'Multas y siniestros', d: 'Infracciones y percances', i: Gavel, ruta: '/multas' },
  { to: '/viajes', t: 'Bitácora de viajes', d: 'Recorridos con GPS', i: Route, ruta: '/viajes' },
  { to: '/huella-carbono', t: 'Huella de carbono', d: 'Emisiones de la flotilla', i: Leaf, ruta: '/huella-carbono' },
]

export default function Vehiculos() {
  const { puedeVer } = useAuth()
  const [sp, setSp] = useSearchParams()
  const reglaLl = useReglaLlantas(), mesesBat = useReglaBaterias()
  const [us, setUs] = useState<U[] | null>(null)
  const [mant, setMant] = useState<{ activo_id: string; estado: string; plan: string; restante: number; disparo: string }[]>([])
  const [docs, setDocs] = useState<{ activo_id: string; faltan: string[]; vencidos: string[] }[]>([])
  const [llantas, setLlantas] = useState<CambioLlanta[]>([])
  const [bats, setBats] = useState<CambioBateria[]>([])
  const [ritmos, setRitmos] = useState<Ritmo[]>([])
  const [ots, setOts] = useState<{ activo_id: string; folio: string; tipo: string }[]>([])
  const [hechas, setHechas] = useState<OTh[]>([])
  const [abierto, setAbierto] = useState<string | null>(null)
  const vista = sp.get('vista') ?? 'unidades'
  const q = sp.get('q') ?? '', tipo = sp.get('tipo') ?? '', empresa = sp.get('empresa') ?? '', estado = sp.get('estado') ?? ''
  const setP = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }

  useEffect(() => {
    supabase.from('v_activos').select('id,codigo,numero_economico,descripcion,marca,modelo,placa,empresa,empresa_id,categoria,es_vehiculo,responsable,estatus,foto_principal,modelo_foto,ultimo_uso').eq('es_vehiculo', true).neq('estatus', 'baja').order('codigo').limit(3000).then(({ data }) => setUs((data as U[]) ?? []))
    supabase.from('v_mantenimiento').select('activo_id,estado,plan,restante,disparo').limit(10000).then(({ data }) => setMant((data as typeof mant) ?? []))
    supabase.rpc('vehiculos_documentos_faltantes').then(({ data }) => setDocs((data as typeof docs) ?? []))
    supabase.from('llantas_cambios').select('*').order('fecha', { ascending: false }).limit(10000).then(({ data }) => setLlantas((data as CambioLlanta[]) ?? []))
    supabase.from('baterias_cambios').select('*').order('fecha', { ascending: false }).limit(10000).then(({ data }) => setBats((data as CambioBateria[]) ?? []))
    supabase.from('v_ritmo_lecturas').select('*').limit(10000).then(({ data }) => setRitmos((data as Ritmo[]) ?? []))
    supabase.from('ordenes_trabajo').select('activo_id,folio,tipo').in('estatus', ['abierta', 'en_proceso', 'espera_refaccion']).limit(5000).then(({ data }) => setOts((data as typeof ots) ?? []))
    supabase.from('ordenes_trabajo').select(SEL_OTH).eq('estatus', 'terminada').order('fecha_fin', { ascending: false }).limit(5000).then(({ data }) => setHechas((data as unknown as OTh[]) ?? []))
  }, [])

  const filas = useMemo(() => {
    if (!us) return []
    const ll = new Map<string, CambioLlanta>(); for (const c of llantas) if (!ll.has(c.activo_id)) ll.set(c.activo_id, c)
    const bt = new Map<string, CambioBateria>(); for (const c of bats) if (!bt.has(c.activo_id)) bt.set(c.activo_id, c)
    const dc = new Map(docs.map(d => [d.activo_id, d]))
    return us.map(u => {
      const maq = tipoEquipo(u.categoria, u.es_vehiculo) === 'maquinaria', unidad = maq ? 'horas' : 'km'
      const r = ritmos.find(x => x.activo_id === u.id && x.tipo === unidad)
      const ms = mant.filter(m => m.activo_id === u.id)
      const serv: Sem = { k: 'serv', t: 'Servicio', n: ms.length === 0 ? 'nd' : ms.some(m => m.estado === 'vencido') ? 'mal' : ms.some(m => m.estado === 'proximo') ? 'aviso' : 'ok',
        d: ms.length === 0 ? 'Sin plan de mantenimiento' : ms.filter(m => m.estado !== 'ok').map(m => `${m.plan}: ${m.restante < 0 ? 'vencido' : 'próximo'}`).join(' · ') || 'Al día' }
      const d = dc.get(u.id)
      const doc: Sem = { k: 'docs', t: 'Documentos', n: d ? (d.vencidos?.length || d.faltan?.length ? (d.vencidos?.length ? 'mal' : 'aviso') : 'ok') : 'ok',
        d: d && (d.faltan?.length || d.vencidos?.length) ? [d.vencidos?.length ? `Vencidos: ${d.vencidos.map(nombreDoc).join(', ')}` : '', d.faltan?.length ? `Faltan: ${d.faltan.map(nombreDoc).join(', ')}` : ''].filter(Boolean).join(' · ') : 'En regla' }
      const el = estadoLlantas(ll.get(u.id), r?.ultima_lectura ?? null, reglaLl)
      const lla: Sem = { k: 'llantas', t: 'Llantas', n: el.nivel === 'revisar' ? 'mal' : el.nivel === 'pronto' ? 'aviso' : el.nivel === 'ok' ? 'ok' : 'nd', d: el.texto }
      const eb = estadoBateria(bt.get(u.id), mesesBat)
      const bat: Sem = { k: 'bat', t: 'Batería', n: eb.nivel === 'revisar' ? 'mal' : eb.nivel === 'pronto' ? 'aviso' : eb.nivel === 'ok' ? 'ok' : 'nd', d: eb.texto + (eb.garantia ? ` · garantía ${eb.garantia}` : '') }
      const lec: Sem = { k: 'lect', t: maq ? 'Horómetro' : 'Kilometraje', n: !r ? 'nd' : r.dias_sin_lectura > 30 ? 'mal' : r.dias_sin_lectura > LECTURA_VIEJA ? 'aviso' : 'ok', d: r ? `${Math.round(r.ultima_lectura).toLocaleString('es-MX')} ${unidad} · hace ${r.dias_sin_lectura} días` : 'Sin lecturas' }
      const abiertas = ots.filter(o => o.activo_id === u.id)
      const sem = [serv, doc, lla, bat, lec]
      return { u, maq, sem, abiertas, nivel: peor(sem.map(s => s.n).filter(n => n !== 'nd').length ? sem.map(s => s.n) : ['nd']) }
    })
  }, [us, mant, docs, llantas, bats, ritmos, ots, reglaLl, mesesBat])

  if (!us) return <Cargando />
  const t = q.trim().toLowerCase()
  const vis = filas.filter(f => (!tipo || (tipo === 'maquinaria') === f.maq) && (!empresa || f.u.empresa_id === empresa)
    && (!estado || (estado === 'atencion' ? f.nivel === 'mal' || f.nivel === 'aviso' : estado === 'taller' ? f.abiertas.length > 0 || f.u.estatus === 'mantenimiento' : f.nivel === estado))
    && (!t || [f.u.codigo, f.u.numero_economico, f.u.descripcion, f.u.marca, f.u.modelo, f.u.placa, f.u.responsable].some(x => x?.toLowerCase().includes(t))))
    .sort((a, b) => ({ mal: 0, aviso: 1, ok: 2, nd: 3 }[a.nivel] - { mal: 0, aviso: 1, ok: 2, nd: 3 }[b.nivel]) || (a.u.numero_economico || a.u.codigo).localeCompare(b.u.numero_economico || b.u.codigo))
  const empresas = [...new Map(us.map(u => [u.empresa_id, u.empresa])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const cuenta = (k: string, n: Nivel[]) => filas.filter(f => n.includes(f.sem.find(s => s.k === k)!.n)).length
  const kpis: [string, number, string, string, typeof Car][] = [
    ['Unidades', filas.length, `${filas.filter(f => !f.maq).length} vehículos · ${filas.filter(f => f.maq).length} máquinas`, '', Car],
    ['Servicio vencido', cuenta('serv', ['mal']), `${cuenta('serv', ['aviso'])} próximos`, 'serv', Wrench],
    ['Documentos', cuenta('docs', ['mal', 'aviso']), 'vencidos o faltantes', 'docs', FileSignature],
    ['Llantas / batería', cuenta('llantas', ['mal']) + cuenta('bat', ['mal']), 'por revisar', 'llantas', CircleDot],
    ['En taller', filas.filter(f => f.abiertas.length || f.u.estatus === 'mantenimiento').length, 'con orden abierta', 'taller', Gauge],
  ]
  const excel = () => descargar(libroExcel<typeof vis[number]>([{ nombre: 'Unidades', titulo: 'Vehículos y maquinaria · estado de cada unidad', filas: vis, columnas: [
    { titulo: 'Código', valor: f => f.u.codigo, ancho: 12 }, { titulo: 'No. económico', valor: f => f.u.numero_economico ?? '', ancho: 12 }, { titulo: 'Unidad', valor: f => [f.u.marca, f.u.modelo].filter(Boolean).join(' ') || f.u.descripcion, ancho: 28 },
    { titulo: 'Tipo', valor: f => f.u.categoria, ancho: 20 }, { titulo: 'Placa', valor: f => f.u.placa ?? '', ancho: 11 }, { titulo: 'Empresa', valor: f => f.u.empresa, ancho: 22 }, { titulo: 'Responsable', valor: f => f.u.responsable ?? '', ancho: 24 },
    ...['serv', 'docs', 'llantas', 'bat', 'lect'].map(k => ({ titulo: filas[0]?.sem.find(s => s.k === k)?.t ?? k, valor: (f: typeof vis[number]) => { const s = f.sem.find(x => x.k === k)!; return `${{ ok: 'Bien', aviso: 'Atención', mal: 'Crítico', nd: 'Sin dato' }[s.n]} · ${s.d}` }, ancho: 34 })),
    { titulo: 'Órdenes abiertas', valor: f => f.abiertas.map(o => o.folio).join(', '), ancho: 16 },
  ] }]), 'vehiculos-y-maquinaria.xlsx')

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold sm:text-3xl">Vehículos y maquinaria</h1>
          <p className="mt-1 text-sm text-stone-500">Todas las unidades con su semáforo de servicio, documentos, llantas, batería y lecturas, y la entrada a todo lo de flotilla.</p>
        </div>
        <button className="btn-sec" onClick={excel}><FileSpreadsheet size={16} />Excel</button>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {kpis.map(([tt, v, sub, filtro, I]) => (
          <button key={tt} onClick={() => setP('estado', filtro === 'taller' ? (estado === 'taller' ? '' : 'taller') : filtro ? (estado === 'atencion' ? '' : 'atencion') : '')} className="tarjeta p-4 text-left transition hover:ring-2 hover:ring-marca/30">
            <I size={18} className={v && filtro ? 'text-red-700' : 'text-marca'} /><p className={`cifra mt-2 text-3xl font-semibold ${v && filtro && filtro !== 'taller' ? 'text-red-700' : ''}`}>{v}</p><p className="text-[11px] uppercase tracking-wider text-stone-500">{tt}</p><p className="text-[11px] text-stone-400">{sub}</p>
          </button>
        ))}
      </div>

      <section className="mb-6">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[.14em] text-stone-500">Ir a</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {MODULOS.filter(m => puedeVer(m.ruta)).map(m => (
            <Link key={m.to} to={m.to} className="tarjeta viva flex items-center gap-3 p-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-marca/15 text-marca"><m.i size={17} /></span>
              <span className="min-w-0"><span className="block truncate text-sm font-medium">{m.t}</span><span className="block truncate text-[11px] text-stone-500">{m.d}</span></span>
            </Link>
          ))}
        </div>
      </section>

      <div className="mb-3 inline-flex rounded-2xl border border-stone-200 bg-stone-50 p-1" role="tablist">
        {([['unidades', 'Unidades', Car], ['historial', 'Historial de registros', History]] as const).map(([k, txt, I]) => <button key={k} role="tab" aria-selected={vista === k} onClick={() => setP('vista', k === 'unidades' ? '' : k)} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium ${vista === k ? 'bg-marca text-[#120D04]' : 'text-stone-500 hover:text-tinta'}`}><I size={15} />{txt}</button>)}
      </div>
      {vista === 'historial' ? <HistorialFlota unidades={filas.map(f => f.u)} llantas={llantas} bats={bats} ots={hechas} q={q} tipoEq={tipo} empresa={empresa} esMaq={id => filas.find(f => f.u.id === id)?.maq ?? false} setQ={v => setP('q', v)} /> : <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1 sm:max-w-sm"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" value={q} onChange={e => setP('q', e.target.value)} placeholder="No. económico, placa, marca, responsable…" /></div>
        <div className="flex rounded-xl border border-stone-200 p-0.5 text-xs">
          {([['', 'Todas', Car], ['vehiculo', 'Vehículos', Car], ['maquinaria', 'Maquinaria', Tractor]] as const).map(([k, txt, I]) => <button key={k} onClick={() => setP('tipo', k)} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${tipo === k ? 'bg-marca text-[#120D04]' : 'text-stone-500'}`}><I size={13} />{txt}</button>)}
        </div>
        <select className="campo !w-auto" value={estado} onChange={e => setP('estado', e.target.value)}><option value="">Cualquier estado</option><option value="atencion">Requieren atención</option><option value="mal">Críticas</option><option value="ok">Todo bien</option><option value="taller">En taller</option></select>
        <select className="campo !w-auto" value={empresa} onChange={e => setP('empresa', e.target.value)}><option value="">Todas las empresas</option>{empresas.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
        <span className="text-xs text-stone-500">{vis.length} unidades</span>
      </div>

      {vis.length === 0 ? <div className="tarjeta"><Vacio titulo="Sin unidades" texto="Cambia la búsqueda o los filtros." /></div> : (
        <div className="tarjeta divide-y divide-stone-100 overflow-hidden">
          {vis.slice(0, 500).map(({ u, sem, abiertas, nivel, maq }) => (
            <Fragment key={u.id}>
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              <button onClick={() => setAbierto(abierto === u.id ? null : u.id)} className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-marca" aria-label="Ver lo último registrado" aria-expanded={abierto === u.id}><ChevronDown size={16} className={`transition ${abierto === u.id ? '' : '-rotate-90'}`} /></button>
              <span className={`h-10 w-1.5 shrink-0 rounded-full ${PUNTO[nivel]}`} title="Estado general" />
              <FotoActivo foto={u.foto_principal} fotoModelo={u.modelo_foto} categoria={u.categoria} className="h-12 w-14 shrink-0 rounded-lg" icono={18} />
              <Link to={`/activos/${u.id}`} className="min-w-0 flex-1 basis-56">
                <p className="font-mono text-[11px] text-marca">{u.numero_economico || u.codigo}{u.numero_economico ? ` · ${u.codigo}` : ''}{u.placa ? ` · ${u.placa}` : ''}</p>
                <p className="truncate text-sm font-medium">{[u.marca, u.modelo].filter(Boolean).join(' ') || u.descripcion}</p>
                <p className="truncate text-xs text-stone-500">{[maq ? 'Maquinaria' : u.categoria, u.responsable || 'Sin responsable', u.empresa].filter(Boolean).join(' · ')}</p>
              </Link>
              <div className="flex flex-wrap gap-1">
                {sem.map(s => <span key={s.k} title={`${s.t}: ${s.d}`} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${COLOR[s.n]}`}><span className={`h-1.5 w-1.5 rounded-full ${PUNTO[s.n]}`} />{s.t}</span>)}
                {abiertas.length > 0 && <Link to="/mantenimiento?tab=ordenes" className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 ring-1 ring-inset ring-sky-200"><Wrench size={10} />{abiertas.length} en taller</Link>}
              </div>
              <div className="flex gap-1.5">
                <Link to={`/activos/${u.id}/reporte`} className="btn-sec !px-2.5 !py-1.5 text-xs" title="Reporte visual"><Radar size={14} />Reporte</Link>
                {nivel === 'mal' && <span className="grid place-items-center text-red-600" title="Requiere atención"><AlertTriangle size={16} /></span>}
              </div>
            </div>
            {abierto === u.id && <UltimoRegistrado u={u} maq={maq} bat={bats.find(b => b.activo_id === u.id)} ll={llantas.find(l => l.activo_id === u.id)} ot={hechas.find(o => o.activo_id === u.id)} sem={sem} />}
            </Fragment>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-stone-500">Toca la flecha de una unidad para ver lo último registrado (batería, llantas, servicio). Pasa el cursor por cada etiqueta para ver el detalle. Verde: bien · ámbar: pronto o atención · rojo: vencido o crítico · gris: sin datos todavía.</p>
      </>}
    </div>
  )
}

type OTh = { id: string; folio: string; activo_id: string; titulo: string; tipo: 'preventivo' | 'correctivo'; sistemas: string[] | null; fecha_realizado: string | null; fecha_fin: string | null; costo: number | null; iva: number | null; total: number | null; proveedores: { nombre: string } | null }
const SEL_OTH = 'id,folio,activo_id,titulo,tipo,sistemas,fecha_realizado,fecha_fin,costo,iva,total,proveedores(nombre)'
const pesos = (x: number | null | undefined) => x != null ? x.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }) : '—'
const fc = (f: string | null | undefined) => f ? new Date(f.slice(0, 10) + 'T12:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

/** Lo último que se registró de la unidad: batería, llantas y servicio, con marca, modelo y precio. */
function UltimoRegistrado({ u, maq, bat, ll, ot, sem }: { u: U; maq: boolean; bat?: CambioBateria; ll?: CambioLlanta; ot?: OTh; sem: Sem[] }) {
  const tarjeta = (titulo: string, I: typeof Car, hay: boolean, filas: [string, string | null | undefined][], pie?: string, link?: string) => (
    <div className="rounded-xl border border-stone-200 bg-panel p-3">
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><I size={15} className="text-marca" />{titulo}</p>
      {hay ? <dl className="space-y-0.5 text-xs">{filas.filter(f => f[1]).map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-stone-500">{k}</dt><dd className="cifra truncate text-right">{v}</dd></div>)}</dl> : <p className="text-xs text-stone-400">Sin registro todavía.</p>}
      {pie && <p className="mt-2 text-[11px] text-stone-500">{pie}</p>}
      {link && <Link to={link} className="mt-1 inline-block text-[11px] text-marca hover:underline">Registrar / ver más</Link>}
    </div>
  )
  return (
    <div className="grid gap-2 bg-stone-50/60 px-4 pb-4 pt-1 sm:grid-cols-2 lg:grid-cols-4">
      {tarjeta('Batería', BatteryCharging, !!bat, bat ? [['Fecha', fc(bat.fecha)], ['Marca', bat.marca], ['Modelo', bat.modelo], ['Capacidad', [bat.capacidad, bat.voltaje ? `${bat.voltaje} V` : null].filter(Boolean).join(' · ')], ['Cantidad', String(bat.cantidad)], ['Precio c/u (sin IVA)', bat.costo_unitario != null ? pesos(bat.costo_unitario) : null], ['Servicio', bat.costo_servicio != null ? pesos(bat.costo_servicio) : null], ['Subtotal', pesos(bat.costo)], ['IVA', pesos(bat.iva)], ['Total', pesos(bat.total)], ['Garantía hasta', bat.garantia_hasta ? fc(bat.garantia_hasta) : null], ['Proveedor', bat.proveedor]] : [], sem.find(s => s.k === 'bat')?.d, `/activos/${u.id}`)}
      {tarjeta('Llantas', CircleDot, !!ll, ll ? [['Fecha', fc(ll.fecha)], ['Cuáles', `${ll.cantidad} · ${ll.posicion ?? ''}`], ['Marca', ll.marca], ['Modelo', ll.modelo], ['Medida', ll.medida], ['Precio c/u (sin IVA)', ll.costo_unitario != null ? pesos(ll.costo_unitario) : null], ['Servicio', ll.costo_servicio != null ? pesos(ll.costo_servicio) : null], ['Subtotal', pesos(ll.costo)], ['IVA', pesos(ll.iva)], ['Total', pesos(ll.total ?? ll.costo)], ['Kilometraje', ll.km != null ? Math.round(ll.km).toLocaleString('es-MX') : null], ['Proveedor', ll.proveedor]] : [], sem.find(s => s.k === 'llantas')?.d, `/activos/${u.id}`)}
      {tarjeta('Último servicio', Wrench, !!ot, ot ? [['Orden', ot.folio], ['Tipo', ot.tipo], ['Fecha', fc(ot.fecha_realizado ?? ot.fecha_fin)], ['Qué se atendió', (ot.sistemas ?? []).join(', ') || ot.titulo], ['Taller', ot.proveedores?.nombre], ['Subtotal', pesos(ot.costo)], ['IVA', pesos(ot.iva)], ['Total', pesos(ot.total ?? ot.costo)]] : [], sem.find(s => s.k === 'serv')?.d, ot ? `/mantenimiento/ot/${ot.id}` : '/mantenimiento')}
      {tarjeta(maq ? 'Horómetro y documentos' : 'Kilometraje y documentos', Gauge, true, [[maq ? 'Horómetro' : 'Kilometraje', sem.find(s => s.k === 'lect')?.d], ['Documentos', sem.find(s => s.k === 'docs')?.d], ['Placa', u.placa], ['Responsable', u.responsable], ['Último uso', u.ultimo_uso ? fc(u.ultimo_uso) : null]], undefined, `/documentos-vehiculos?v=${u.id}`)}
    </div>
  )
}

type Reg = { k: string; fecha: string; activo_id: string; clase: string; detalle: string; marca: string | null; modelo: string | null; proveedor: string | null; cantidad: number | null; unitario: number | null; sub: number | null; iva: number | null; total: number | null; link: string }
const CLASES = ['Batería', 'Llantas', 'Servicio preventivo', 'Servicio correctivo', 'Combustible', 'Documento']
/** Todo lo que se registra de vehículos y maquinaria en una sola lista: baterías, llantas, servicios, combustible y documentos. */
function HistorialFlota({ unidades, llantas, bats, ots, q, tipoEq, empresa, esMaq, setQ }: { unidades: U[]; llantas: CambioLlanta[]; bats: CambioBateria[]; ots: OTh[]; q: string; tipoEq: string; empresa: string; esMaq: (id: string) => boolean; setQ: (v: string) => void }) {
  const [clase, setClase] = useState('')
  const [anio, setAnio] = useState(String(new Date().getFullYear()))
  const [comb, setComb] = useState<{ id: string; activo_id: string; fecha: string; litros: number; importe: number | null; estacion: string | null; combustible: string | null }[]>([])
  const [docs, setDocs] = useState<{ id: string; activo_id: string; tipo: string; numero: string | null; emisor: string | null; fecha_emision: string | null; costo: number | null }[]>([])
  useEffect(() => {
    const ids = unidades.map(u => u.id)
    if (!ids.length) return
    supabase.from('cargas_combustible').select('id,activo_id,fecha,litros,importe,estacion,combustible').order('fecha', { ascending: false }).limit(10000).then(({ data }) => setComb((data as typeof comb) ?? []))
    supabase.from('documentos').select('id,activo_id,tipo,numero,emisor,fecha_emision,costo').not('activo_id', 'is', null).order('fecha_emision', { ascending: false }).limit(10000).then(({ data }) => setDocs((data as typeof docs) ?? []))
  }, [unidades.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const porId = useMemo(() => new Map(unidades.map(u => [u.id, u])), [unidades])
  const regs = useMemo<Reg[]>(() => [
    ...bats.map(b => ({ k: 'b' + b.id, fecha: b.fecha, activo_id: b.activo_id, clase: 'Batería', detalle: [b.capacidad, b.voltaje ? `${b.voltaje} V` : null, b.motivo, b.garantia_hasta ? `garantía hasta ${fc(b.garantia_hasta)}` : null].filter(Boolean).join(' · '), marca: b.marca, modelo: b.modelo, proveedor: b.proveedor, cantidad: b.cantidad, unitario: b.costo_unitario, sub: b.costo, iva: b.iva, total: b.total, link: `/activos/${b.activo_id}` })),
    ...llantas.map(l => ({ k: 'l' + l.id, fecha: l.fecha, activo_id: l.activo_id, clase: 'Llantas', detalle: [l.posicion, l.medida, l.motivo, l.km != null ? `${Math.round(l.km).toLocaleString('es-MX')} km` : null].filter(Boolean).join(' · '), marca: l.marca, modelo: l.modelo ?? null, proveedor: l.proveedor, cantidad: l.cantidad, unitario: l.costo_unitario ?? null, sub: l.costo, iva: l.iva ?? null, total: l.total ?? l.costo, link: `/activos/${l.activo_id}` })),
    ...ots.map(o => ({ k: 'o' + o.id, fecha: (o.fecha_realizado ?? o.fecha_fin ?? '').slice(0, 10), activo_id: o.activo_id, clase: o.tipo === 'preventivo' ? 'Servicio preventivo' : 'Servicio correctivo', detalle: `${o.folio} · ${(o.sistemas ?? []).join(', ') || o.titulo}`, marca: null, modelo: null, proveedor: o.proveedores?.nombre ?? null, cantidad: null, unitario: null, sub: o.costo, iva: o.iva, total: o.total ?? o.costo, link: `/mantenimiento/ot/${o.id}` })),
    ...comb.map(c => ({ k: 'c' + c.id, fecha: c.fecha.slice(0, 10), activo_id: c.activo_id, clase: 'Combustible', detalle: [`${Number(c.litros).toLocaleString('es-MX')} L`, c.combustible, c.estacion].filter(Boolean).join(' · '), marca: null, modelo: null, proveedor: c.estacion, cantidad: Number(c.litros), unitario: c.importe && c.litros ? c.importe / c.litros : null, sub: null, iva: null, total: c.importe, link: '/combustible' })),
    ...docs.map(d => ({ k: 'd' + d.id, fecha: (d.fecha_emision ?? '').slice(0, 10), activo_id: d.activo_id, clase: 'Documento', detalle: `${TIPOS_DOC[d.tipo]?.texto ?? d.tipo}${d.numero ? ` · ${d.numero}` : ''}`, marca: null, modelo: null, proveedor: d.emisor, cantidad: null, unitario: null, sub: null, iva: null, total: d.costo, link: `/documentos-vehiculos?v=${d.activo_id}` })),
  ].filter(r => r.fecha && porId.has(r.activo_id)).sort((a, b) => b.fecha.localeCompare(a.fecha)), [bats, llantas, ots, comb, docs, porId])
  const t = q.trim().toLowerCase()
  const vis = regs.filter(r => (!clase || r.clase === clase) && (!anio || r.fecha.startsWith(anio)) && (!empresa || porId.get(r.activo_id)?.empresa_id === empresa) && (!tipoEq || (tipoEq === 'maquinaria') === esMaq(r.activo_id))
    && (!t || [r.detalle, r.marca, r.modelo, r.proveedor, porId.get(r.activo_id)?.codigo, porId.get(r.activo_id)?.numero_economico, porId.get(r.activo_id)?.placa, porId.get(r.activo_id)?.marca, porId.get(r.activo_id)?.modelo].some(x => x?.toLowerCase().includes(t))))
  const nombre = (id: string) => { const u = porId.get(id); return u ? `${u.numero_economico || u.codigo} · ${[u.marca, u.modelo].filter(Boolean).join(' ') || u.descripcion}` : '' }
  const suma = (k: 'sub' | 'iva' | 'total') => vis.reduce((s, r) => s + (r[k] ?? 0), 0)
  const anios = [...new Set(regs.map(r => r.fecha.slice(0, 4)))].sort().reverse()
  const excel = () => descargar(libroExcel<Reg>([{ nombre: 'Historial', titulo: `Historial de registros de vehículos y maquinaria${anio ? ` · ${anio}` : ''}${clase ? ` · ${clase}` : ''}`, filas: vis, columnas: [
    { titulo: 'Fecha', valor: r => r.fecha, ancho: 11 }, { titulo: 'Unidad', valor: r => nombre(r.activo_id), ancho: 30 }, { titulo: 'Placa', valor: r => porId.get(r.activo_id)?.placa ?? '', ancho: 11 }, { titulo: 'Qué', valor: r => r.clase, ancho: 18 },
    { titulo: 'Marca', valor: r => r.marca ?? '', ancho: 14 }, { titulo: 'Modelo', valor: r => r.modelo ?? '', ancho: 14 }, { titulo: 'Detalle', valor: r => r.detalle, ancho: 36 }, { titulo: 'Proveedor / taller', valor: r => r.proveedor ?? '', ancho: 20 },
    { titulo: 'Cantidad', valor: r => r.cantidad ?? '', ancho: 9 }, { titulo: 'Precio unitario', valor: r => r.unitario != null ? Math.round(r.unitario * 100) / 100 : '', ancho: 12 }, { titulo: 'Subtotal', valor: r => r.sub ?? '', ancho: 12 }, { titulo: 'IVA', valor: r => r.iva ?? '', ancho: 11 }, { titulo: 'Total', valor: r => r.total ?? '', ancho: 12 },
  ] }]), `historial-vehiculos-${anio || 'todo'}.xlsx`)
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1 sm:max-w-sm"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" value={q} onChange={e => setQ(e.target.value)} placeholder="Unidad, placa, marca, modelo, proveedor…" /></div>
        <select className="campo !w-auto" value={clase} onChange={e => setClase(e.target.value)}><option value="">Todo lo registrado</option>{CLASES.map(c => <option key={c}>{c}</option>)}</select>
        <select className="campo !w-auto" value={anio} onChange={e => setAnio(e.target.value)}><option value="">Todos los años</option>{(anios.includes(anio) || !anio ? anios : [anio, ...anios]).map(a => <option key={a}>{a}</option>)}</select>
        <button className="btn-sec ml-auto" onClick={excel}><FileSpreadsheet size={16} />Excel</button>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">{CLASES.map(c => { const n = regs.filter(r => r.clase === c && (!anio || r.fecha.startsWith(anio))).length; return <button key={c} onClick={() => setClase(clase === c ? '' : c)} className={`rounded-full px-3 py-1 text-xs ${clase === c ? 'bg-marca text-[#120D04]' : 'bg-stone-100 text-stone-600'}`}>{c} · {n}</button> })}</div>
      <div className="tarjeta overflow-x-auto">
        <table className="w-full min-w-[1050px] text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wider text-stone-500"><th className="p-2 pl-4">Fecha</th><th className="p-2">Unidad</th><th className="p-2">Qué</th><th className="p-2">Marca · modelo</th><th className="p-2">Detalle</th><th className="p-2">Proveedor</th><th className="p-2 text-right">Cant.</th><th className="p-2 text-right">P. unitario</th><th className="p-2 text-right">Subtotal</th><th className="p-2 text-right">IVA</th><th className="p-2 pr-4 text-right">Total</th></tr></thead>
          <tbody className="divide-y divide-stone-100">
            {vis.length === 0 && <tr><td colSpan={11} className="p-6 text-center text-stone-500">No hay registros con estos filtros.</td></tr>}
            {vis.slice(0, 800).map(r => (
              <tr key={r.k} className="hover:bg-marca/5">
                <td className="cifra whitespace-nowrap p-2 pl-4 text-xs">{fc(r.fecha)}</td>
                <td className="max-w-[14rem] truncate p-2 text-xs"><Link to={`/activos/${r.activo_id}`} className="hover:text-marca">{nombre(r.activo_id)}</Link></td>
                <td className="whitespace-nowrap p-2 text-xs"><Link to={r.link} className="text-marca hover:underline">{r.clase}</Link></td>
                <td className="max-w-[10rem] truncate p-2 text-xs">{[r.marca, r.modelo].filter(Boolean).join(' · ') || '—'}</td>
                <td className="max-w-[16rem] truncate p-2 text-xs text-stone-600" title={r.detalle}>{r.detalle}</td>
                <td className="max-w-[9rem] truncate p-2 text-xs">{r.proveedor ?? '—'}</td>
                <td className="cifra p-2 text-right text-xs">{r.cantidad ?? '—'}</td>
                <td className="cifra p-2 text-right text-xs">{r.unitario != null ? pesos(r.unitario) : '—'}</td>
                <td className="cifra p-2 text-right text-xs">{r.sub != null ? pesos(r.sub) : '—'}</td>
                <td className="cifra p-2 text-right text-xs text-stone-500">{r.iva != null ? pesos(r.iva) : '—'}</td>
                <td className="cifra p-2 pr-4 text-right text-xs font-semibold">{r.total != null ? pesos(r.total) : '—'}</td>
              </tr>))}
          </tbody>
          <tfoot><tr className="border-t-2 border-stone-200 text-xs font-semibold"><td className="p-2 pl-4" colSpan={8}>{vis.length} registros</td><td className="cifra p-2 text-right">{pesos(suma('sub'))}</td><td className="cifra p-2 text-right">{pesos(suma('iva'))}</td><td className="cifra p-2 pr-4 text-right">{pesos(suma('total'))}</td></tr></tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-stone-500">Combustible y documentos se muestran con el importe que se capturó (total). Baterías, llantas y servicios llevan subtotal, IVA y total.</p>
    </div>
  )
}
