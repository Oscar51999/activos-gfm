import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Car, Wrench, CalendarDays, ClipboardCheck, Fuel, Receipt, FileSignature, Gavel, Route, Leaf, CircleDot, BatteryCharging, BarChart3, Search, Radar, AlertTriangle, Gauge, Tractor, FileSpreadsheet } from 'lucide-react'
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
            <div key={u.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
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
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-stone-500">Pasa el cursor por cada etiqueta para ver el detalle. Verde: bien · ámbar: pronto o atención · rojo: vencido o crítico · gris: sin datos todavía.</p>
    </div>
  )
}
