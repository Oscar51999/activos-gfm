import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Wrench, CalendarClock, Gauge, Plus, Play, PauseCircle, CheckCircle2, XCircle, Camera, Trash2, Pencil, Search, AlertOctagon, Hourglass, ClipboardList } from 'lucide-react'
import { supabase, mensajeError, type Estatus } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fotoProducto } from '../lib/logos'
import { useLista } from '../lib/hooks'
import { RefaccionesOT } from '../components/Refacciones'
import { ESTATUS_OT, DISPARO, ORIGENES, ORIGEN_POR_TIPO, origenDePlan, SISTEMAS, REVISABLES, RESULTADOS, type Revision, type PiezaComprada, type EstatusOT, type Disparo } from '../lib/mantenimiento'
import { Cargando, Vacio, Modal, Campo, Aviso, EstatusBadge, Regreso } from '../components/ui'
import FotoActivo from '../components/FotoActivo'
import { fechaCorta } from '../components/Prestamo'
import ServicioVehiculos from '../components/ServicioVehiculos'
import { CalendarioServicios } from '../components/CalendarioServicios'
import { BateriasFlota } from '../components/Baterias'
import ReporteCostos from '../components/ReporteCostos'
import { nombresUsuarios } from '../lib/nombresUsuarios'
import BitacoraMantenimiento from '../components/BitacoraMantenimiento'
import { Desglose, PlanAnual, LlantasFlota, Indicadores, useRitmos, fechaEstimada, Criticidad, LECTURA_VIEJA } from '../components/MantenimientoExtra'

type Prog = { plan_id: string; plan: string; disparo: Disparo; intervalo: number; avisar_antes: number; tareas: string[]; activo_id: string; codigo: string; descripcion: string; empresa_id: string; empresa: string
  estatus: Estatus; marca: string | null; modelo: string | null; modelo_foto: string | null; foto_principal: string | null; categoria: string; numero_economico: string | null
  fecha_ultimo: string | null; lectura_ultimo: number | null; lectura_actual: number | null; proxima_fecha: string | null; proxima_lectura: number | null; restante: number; estado: 'vencido' | 'proximo' | 'ok'; ot_abierta: string | null; ot_folio: string | null }
type OT = { id: string; folio: string; activo_id: string; empresa_id: string; tipo: 'preventivo' | 'correctivo'; plan_id: string | null; reporte_id: string | null; titulo: string; descripcion: string | null
  prioridad: 'baja' | 'media' | 'alta'; estatus: EstatusOT; proveedor_id: string | null; responsable: string | null; fecha_programada: string | null; fecha_inicio: string | null; fecha_fin: string | null
  lectura: number | null; costo?: number | null; tecnico_id?: string | null; hh_estimadas?: number | null; hh_reales?: number | null; costo_mano_obra?: number | null; costo_refacciones?: number | null; costo_externo?: number | null; fecha_compromiso?: string | null; calificacion?: number | null
  tecnico?: { nombres: string; apellidos: string | null; costo_hora: number | null } | null; checklist: { tarea: string; hecho: boolean }[]; fotos_antes: string[]; fotos_despues: string[]; refacciones: string | null; notas_cierre: string | null; created_at: string; dano_id?: string | null; causa_id?: string | null; accion_id?: string | null; paro?: boolean; origen?: string | null; sistemas?: string[]; revisiones?: Revision[]; piezas?: PiezaComprada[]; costo_piezas?: number | null; iva_tasa?: number; iva?: number | null; total?: number | null; fecha_realizado?: string | null; cerrado_at?: string | null; cerrado_por?: string | null
  activos?: { codigo: string; numero_economico?: string | null; descripcion: string; estatus: Estatus; responsable_id: string | null; foto_principal: string | null; modelos: { nombre: string; foto_path: string | null } | null; marcas: { nombre: string } | null; categorias: { nombre: string } | null } | null
  proveedores?: { nombre: string } | null }
type Plan = { id: string; nombre: string; modelo_id: string | null; activo_id: string | null; disparo: Disparo; intervalo: number; avisar_antes: number; tareas: string[]; activo: boolean
  modelos?: { nombre: string; marcas: { nombre: string } | null } | null; activos?: { codigo: string; descripcion: string } | null }

const SEL_OT = '*, activos(codigo,numero_economico,descripcion,estatus,responsable_id,foto_principal,modelos(nombre,foto_path),marcas(nombre),categorias(nombre)), proveedores(nombre), tecnico:empleados!ordenes_trabajo_tecnico_id_fkey(nombres,apellidos,costo_hora)'
const n = (x: number) => Math.round(x).toLocaleString('es-MX')
const pesos = (x: number) => x.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })
const PRI = { alta: 0, media: 1, baja: 2 } as const
const ORD_CRIT = (c?: string) => c === 'alta' ? 0 : c === 'media' ? 1 : c === 'baja' ? 3 : 2
function textoRestante(p: Prog) {
  const u = p.disparo === 'dias' ? 'día' : p.disparo === 'km' ? 'km' : 'hora'
  const pl = (v: number) => p.disparo === 'km' ? 'km' : `${u}${Math.abs(v) === 1 ? '' : 's'}`
  if (p.restante < 0) return `Vencido por ${n(-p.restante)} ${pl(p.restante)}`
  return p.disparo === 'dias' ? `Faltan ${n(p.restante)} ${pl(p.restante)}` : `Faltan ${n(p.restante)} ${pl(p.restante)}`
}
function avance(p: Prog) {
  if (p.disparo === 'dias') return Math.min(1, Math.max(0, (p.intervalo - p.restante) / p.intervalo))
  return Math.min(1, Math.max(0, ((p.lectura_actual ?? 0) - (p.lectura_ultimo ?? 0)) / p.intervalo))
}
const COLOR_EST = { vencido: '#FF5A5F', proximo: '#E2A64B', ok: '#34D399' }

/** Mantenimiento: programa de preventivos, tablero de órdenes y planes. */
export default function Mantenimiento() {
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') ?? 'programa'
  const { puedeEditar, puedeResguardar } = useAuth()
  const [prog, setProg] = useState<Prog[] | null>(null)
  const [ots, setOts] = useState<OT[]>([])
  const [planes, setPlanes] = useState<Plan[]>([])
  const [nueva, setNueva] = useState<Partial<OT> | null>(sp.get('nuevo') ? { activo_id: sp.get('activo') ?? undefined, reporte_id: sp.get('reporte') ?? null, tipo: 'correctivo', titulo: sp.get('titulo') ?? '' } : null)
  const [plan, setPlan] = useState<Plan | 'nuevo' | null>(null)
  const [q, setQ] = useState('')
  const ritmos = useRitmos()
  const listoNueva = useRef<(() => void) | null>(null)
  const [crit, setCrit] = useState<Map<string, string>>(new Map())
  useEffect(() => { supabase.from('activos').select('id,criticidad').not('criticidad', 'is', null).limit(10000).then(({ data }) => setCrit(new Map(((data as { id: string; criticidad: string }[]) ?? []).map(x => [x.id, x.criticidad])))) }, [])

  const cargar = () => {
    supabase.from('v_mantenimiento').select('*').order('restante').limit(2000).then(({ data }) => setProg((data as Prog[]) ?? []))
    supabase.from('ordenes_trabajo').select(SEL_OT).order('created_at', { ascending: false }).limit(300).then(({ data }) => setOts((data as unknown as OT[]) ?? []))
    supabase.from('planes_mantenimiento').select('*, modelos(nombre, marcas(nombre)), activos(codigo,descripcion)').eq('activo', true).order('nombre').then(({ data }) => setPlanes((data as unknown as Plan[]) ?? []))
  }
  useEffect(cargar, [])

  if (!prog) return <Cargando />
  const t = q.trim().toLowerCase()
  const venc = prog.filter(p => p.estado === 'vencido'), prox = prog.filter(p => p.estado === 'proximo')
  const abiertas = ots.filter(o => ['abierta', 'en_proceso', 'espera_refaccion'].includes(o.estatus))
  const TABS = [['programa', `Programa · ${venc.length + prox.length}`], ['calendario', 'Calendario'], ['anual', 'Plan anual'], ['vehiculos', 'Servicio de vehículos'], ['ordenes', `Órdenes · ${abiertas.length}`], ['llantas', 'Llantas'], ['baterias', 'Baterías'], ['costos', 'Costos por unidad'], ['bitacora', 'Bitácora'], ['indicadores', 'Indicadores'], ['planes', `Planes · ${planes.length}`]] as const

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold sm:text-3xl">Mantenimiento</h1>
          <p className="mt-1 text-sm text-stone-500">Preventivos por fecha, kilometraje u horas de motor, y órdenes de trabajo con checklist y fotos.</p>
        </div>
        {puedeResguardar && <button className="btn-primario" onClick={() => setNueva({ tipo: 'correctivo' })}><Plus size={16} />Nueva orden</button>}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([['Preventivos vencidos', venc.length, AlertOctagon, 'text-red-700'], ['Próximos', prox.length, Hourglass, 'text-amber-700'], ['Órdenes abiertas', abiertas.length, ClipboardList, 'text-sky-700'], ['Terminadas este mes', ots.filter(o => o.estatus === 'terminada' && o.fecha_fin && o.fecha_fin.slice(0, 7) === new Date().toISOString().slice(0, 7)).length, CheckCircle2, 'text-emerald-700']] as const).map(([tt, v, I, c]) => (
          <div key={tt} className="tarjeta p-4"><I size={18} className={v ? c : 'text-stone-400'} /><p className={`cifra mt-2 text-3xl font-semibold ${v && c !== 'text-emerald-700' && c !== 'text-sky-700' ? c : ''}`}>{v}</p><p className="text-[11px] uppercase tracking-wider text-stone-500">{tt}</p></div>
        ))}
      </div>

      <nav className="mb-5 flex gap-1 overflow-x-auto rounded-2xl border border-stone-200 bg-stone-50 p-1">
        {TABS.map(([k, txt]) => <button key={k} onClick={() => { if (k !== tab) setSp(k === 'programa' ? {} : { tab: k }) }} className={`flex-1 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium transition ${tab === k ? 'bg-marca text-[#120D04]' : 'text-stone-500 hover:text-tinta'}`}>{txt}</button>)}
      </nav>

      {!['planes', 'indicadores', 'costos'].includes(tab) && <div className="relative mb-4"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo pl-10" placeholder="Buscar código, equipo, No. económico…" value={q} onChange={e => setQ(e.target.value)} /></div>}

      <div key={tab} className="animate-entrar">
        {tab === 'programa' && (
          prog.length === 0 ? <div className="tarjeta"><Vacio titulo="Sin preventivos programados" texto="Crea un plan (por ejemplo, servicio cada 10,000 km para las Hilux) y el programa se arma solo." accion={puedeEditar && <button className="btn-primario" onClick={() => { setSp({ tab: 'planes' }); setPlan('nuevo') }}><Plus size={16} />Crear plan</button>} /></div> : (
            <div className="tarjeta divide-y divide-stone-100 overflow-hidden">
              {prog.filter(p => !t || [p.codigo, p.descripcion, p.marca, p.modelo, p.numero_economico, p.plan].some(x => x?.toLowerCase().includes(t))).sort((a, b) => (a.estado === 'vencido' ? 0 : a.estado === 'proximo' ? 1 : 2) - (b.estado === 'vencido' ? 0 : b.estado === 'proximo' ? 1 : 2) || ORD_CRIT(crit.get(a.activo_id)) - ORD_CRIT(crit.get(b.activo_id)) || a.restante - b.restante).map(p => { const r = p.disparo !== 'dias' ? ritmos.get(p.activo_id + '|' + p.disparo) : undefined, est = p.disparo !== 'dias' && p.restante > 0 ? fechaEstimada(p.restante, r) : null, vieja = r && r.dias_sin_lectura > LECTURA_VIEJA ? r.dias_sin_lectura : 0; return (
                <div key={p.plan_id + p.activo_id} className="flex flex-wrap items-center gap-4 px-4 py-3">
                  <FotoActivo foto={p.foto_principal} fotoModelo={p.modelo_foto} categoria={p.categoria} className="h-12 w-14 shrink-0 rounded-lg" icono={18} />
                  <Link to={`/activos/${p.activo_id}`} className="min-w-0 flex-1 basis-48">
                    <p className="flex items-center gap-1.5 font-mono text-[11px] text-marca">{p.codigo}{p.numero_economico ? ` · ${p.numero_economico}` : ''}<Criticidad c={crit.get(p.activo_id)} /></p>
                    <p className="truncate text-sm font-medium">{[p.marca, p.modelo].filter(Boolean).join(' ') || p.descripcion}</p>
                    <p className="truncate text-xs text-stone-500">{p.plan} · cada {n(p.intervalo)} {DISPARO[p.disparo]} · {p.empresa}</p>
                  </Link>
                  <div className="w-full sm:w-56">
                    <div className="mb-1 flex justify-between text-[11px]"><span style={{ color: COLOR_EST[p.estado] }} className="font-medium">{textoRestante(p)}</span>
                      <span className="text-stone-500">{p.disparo === 'dias' ? (p.proxima_fecha ? fechaCorta(p.proxima_fecha) : '') : `${n(p.lectura_actual ?? 0)} / ${n(p.proxima_lectura ?? 0)} ${DISPARO[p.disparo]}`}</span></div>
                    {p.disparo !== 'dias' && (est || vieja > 0) && <p className="mb-1 flex flex-wrap justify-between gap-1 text-[10px]">{est ? <span className="text-stone-500" title="Según lo que ha avanzado en los últimos 90 días">≈ {fechaCorta(est)}</span> : <span />}{vieja > 0 && <span className="rounded bg-amber-50 px-1 font-medium text-amber-800" title="Actualiza el kilometraje u horómetro">Lectura de hace {vieja} días</span>}</p>}
                    <span className="block h-1.5 overflow-hidden rounded-full bg-stone-100"><span className="block h-full origin-left rounded-full" style={{ width: `${avance(p) * 100}%`, background: COLOR_EST[p.estado], boxShadow: `0 0 10px ${COLOR_EST[p.estado]}`, animation: 'crecer .8s cubic-bezier(.2,.8,.2,1) both' }} /></span>
                  </div>
                  {p.ot_abierta
                    ? <Link to={`/mantenimiento/ot/${p.ot_abierta}`} className="btn-sec !px-3 !py-1.5 text-xs"><Wrench size={14} />{p.ot_folio}</Link>
                    : puedeResguardar && <button className={`${p.estado === 'ok' ? 'btn-sec' : 'btn-primario'} !px-3 !py-1.5 text-xs`} onClick={() => setNueva({ activo_id: p.activo_id, plan_id: p.plan_id, tipo: 'preventivo', titulo: p.plan, checklist: p.tareas.map(x => ({ tarea: x, hecho: false })) })}><Plus size={14} />Programar</button>}
                </div>
              ) })}
            </div>
          )
        )}

        {tab === 'vehiculos' && <ServicioVehiculos q={q} />}
        {tab === 'calendario' && <CalendarioServicios prog={prog} ritmos={ritmos} abrirNueva={(ini, listo) => { listoNueva.current = listo; setNueva(ini as Partial<OT>) }} />}
        {tab === 'anual' && <PlanAnual prog={prog} ritmos={ritmos} q={q} />}
        {tab === 'llantas' && <LlantasFlota q={q} ritmos={ritmos} />}
        {tab === 'indicadores' && <Indicadores />}
        {tab === 'bitacora' && <BitacoraMantenimiento q={q} />}
        {tab === 'baterias' && <BateriasFlota q={q} ritmos={ritmos} />}
        {tab === 'costos' && <ReporteCostos />}

        {tab === 'ordenes' && (
          <div className="grid gap-4 lg:grid-cols-4">
            {(['abierta', 'en_proceso', 'espera_refaccion', 'terminada'] as EstatusOT[]).map(est => {
              const col = ots.filter(o => o.estatus === est && (!t || [o.folio, o.titulo, o.activos?.codigo, o.activos?.numero_economico, o.activos?.descripcion, o.activos?.modelos?.nombre].some(x => x?.toLowerCase().includes(t)))).sort((x, y) => est === 'terminada' ? 0 : (PRI[x.prioridad] - PRI[y.prioridad]) || (ORD_CRIT(crit.get(x.activo_id)) - ORD_CRIT(crit.get(y.activo_id)))).slice(0, est === 'terminada' ? 12 : 100)
              return (
                <section key={est} className="min-w-0">
                  <h2 className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.14em] text-stone-500"><span className="h-2 w-2 rounded-full" style={{ background: ESTATUS_OT[est].color, boxShadow: `0 0 8px ${ESTATUS_OT[est].color}` }} />{ESTATUS_OT[est].texto} · {col.length}</h2>
                  <div className="space-y-2">
                    {col.length === 0 && <p className="rounded-xl border border-dashed border-stone-300 px-3 py-6 text-center text-xs text-stone-400">Nada aquí</p>}
                    {col.map(o => (
                      <Link key={o.id} to={`/mantenimiento/ot/${o.id}`} className="tarjeta viva block p-3">
                        <div className="mb-2 flex items-center gap-2"><span className="font-mono text-[11px] text-stone-500">{o.folio}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${o.tipo === 'preventivo' ? 'bg-sky-50 text-sky-700' : 'bg-amber-50 text-amber-800'}`}>{o.tipo}{o.origen ? ` · ${ORIGENES[o.origen]}` : ''}</span>
                          {o.prioridad === 'alta' && <span className="ml-auto text-[10px] font-bold uppercase text-red-700">● alta</span>}{o.prioridad !== 'alta' && crit.get(o.activo_id) === 'alta' && <span className="ml-auto"><Criticidad c="alta" /></span>}</div>
                        <div className="flex items-center gap-2.5">
                          <FotoActivo foto={o.activos?.foto_principal} fotoModelo={o.activos?.modelos?.foto_path} categoria={o.activos?.categorias?.nombre} className="h-10 w-11 shrink-0 rounded-lg" icono={15} />
                          <div className="min-w-0"><p className="truncate text-sm font-medium">{o.titulo}</p><p className="truncate text-[11px] text-stone-500">{o.activos?.codigo} · {[o.activos?.marcas?.nombre, o.activos?.modelos?.nombre].filter(Boolean).join(' ') || o.activos?.descripcion}</p></div>
                        </div>
                        {o.checklist.length > 0 && <div className="mt-2 flex items-center gap-2 text-[10px] text-stone-500"><span className="block h-1 flex-1 overflow-hidden rounded-full bg-stone-100"><span className="block h-full bg-marca" style={{ width: `${(o.checklist.filter(c => c.hecho).length / o.checklist.length) * 100}%` }} /></span>{o.checklist.filter(c => c.hecho).length}/{o.checklist.length}</div>}
                        <p className="mt-1.5 text-[10px] text-stone-400">{o.proveedores?.nombre ?? (o.tecnico ? [o.tecnico.nombres, o.tecnico.apellidos].filter(Boolean).join(' ') : null) ?? o.responsable ?? 'Sin asignar'}{o.fecha_programada ? ` · ${fechaCorta(o.fecha_programada)}` : ''}{o.fecha_compromiso && est !== 'terminada' && o.fecha_compromiso < new Date().toISOString().slice(0, 10) ? <b className="text-red-700"> · compromiso vencido</b> : ''}{o.costo ? ` · ${pesos(o.total ?? o.costo)} c/IVA` : ''}</p>
                      </Link>
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        )}

        {tab === 'planes' && (
          <div>
            {puedeEditar && <div className="mb-4 flex justify-end"><button className="btn-sec" onClick={() => setPlan('nuevo')}><Plus size={16} />Nuevo plan</button></div>}
            {planes.length === 0 ? <div className="tarjeta"><Vacio titulo="Sin planes" texto="Un plan dice cada cuánto se le da servicio a un producto o a una unidad." /></div> : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {planes.map(p => (
                  <div key={p.id} className="tarjeta p-4">
                    <div className="mb-2 flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-stone-100 text-marca">{p.disparo === 'dias' ? <CalendarClock size={18} /> : <Gauge size={18} />}</span>
                      <div className="min-w-0 flex-1"><p className="truncate font-semibold">{p.nombre}</p><p className="truncate text-xs text-stone-500">{p.activo_id ? `Unidad ${p.activos?.codigo}` : `Todas las ${p.modelos?.marcas?.nombre ?? ''} ${p.modelos?.nombre ?? ''}`}</p></div>
                      {puedeEditar && <button onClick={() => setPlan(p)} className="text-stone-400 hover:text-marca" aria-label="Editar"><Pencil size={15} /></button>}
                    </div>
                    <p className="text-sm">Cada <b className="cifra text-marca">{n(p.intervalo)}</b> {DISPARO[p.disparo]} · aviso {n(p.avisar_antes)} {DISPARO[p.disparo]} antes</p>
                    {p.tareas.length > 0 && <ul className="mt-2 space-y-0.5 text-xs text-stone-500">{p.tareas.slice(0, 5).map(x => <li key={x}>· {x}</li>)}{p.tareas.length > 5 && <li>+{p.tareas.length - 5} más</li>}</ul>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {nueva && <NuevaOT inicial={nueva} onCerrar={() => { setNueva(null); listoNueva.current = null; if (sp.get('nuevo')) setSp({}, { replace: true }) }} onCreada={listoNueva.current ? () => { const l = listoNueva.current; listoNueva.current = null; setNueva(null); cargar(); l?.() } : undefined} />}
      {plan && <PlanModal plan={plan === 'nuevo' ? null : plan} onCerrar={() => setPlan(null)} onGuardado={() => { setPlan(null); cargar() }} />}
    </div>
  )
}

export function NuevaOT({ inicial, onCerrar, onCreada }: { inicial: Partial<OT>; onCerrar: () => void; onCreada?: (id: string) => void }) {
  const nav = useNavigate()
  const [acts, setActs] = useState<{ id: string; codigo: string; numero_economico?: string | null; descripcion: string; marca: string | null; modelo: string | null; empresa_id: string; estatus: Estatus }[]>([])
  const [talleres, setTalleres] = useState<{ id: string; nombre: string }[]>([])
  const [f, setF] = useState({ activo_id: inicial.activo_id ?? '', tipo: inicial.tipo ?? 'correctivo', titulo: inicial.titulo ?? '', descripcion: '', prioridad: 'media', proveedor_id: '', responsable: '', fecha_programada: inicial.fecha_programada ?? new Date().toISOString().slice(0, 10), tecnico_id: '', hh_estimadas: '', fecha_compromiso: '' })
  const [tecs, setTecs] = useState<Tec[]>([])
  const [crit, setCrit] = useState<string | null>(null)
  const tocoPrioridad = useRef(false)
  const [tareas, setTareas] = useState((inicial.checklist ?? []).map(c => c.tarea).join('\n'))
  const [origen, setOrigen] = useState<string>(inicial.origen ?? (inicial.reporte_id ? 'averia' : ''))
  const [sistemas, setSistemas] = useState<string[]>(inicial.sistemas ?? [])
  const [revisar, setRevisar] = useState<string[]>([])
  useEffect(() => { if (inicial.plan_id && !inicial.origen) supabase.from('planes_mantenimiento').select('disparo,nombre').eq('id', inicial.plan_id).maybeSingle().then(({ data }) => { const d = data as { disparo: string; nombre: string } | null; if (d) { setOrigen(o => o || origenDePlan(d.disparo)); if (/aceite/i.test(d.nombre)) setSistemas(x => x.length ? x : ['Cambio de aceite y filtros']) } }) }, [inicial.plan_id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    supabase.from('v_activos').select('id,codigo,numero_economico,descripcion,marca,modelo,empresa_id,estatus').neq('estatus', 'baja').order('codigo').limit(5000).then(({ data }) => setActs((data as never) ?? []))
    supabase.from('proveedores').select('id,nombre').eq('activo', true).order('nombre').then(({ data }) => setTalleres((data as never) ?? []))
    supabase.from('empleados').select('id,nombres,apellidos,costo_hora,puesto').eq('activo', true).order('nombres').limit(3000).then(({ data }) => setTecs((data as Tec[]) ?? []))
    if (inicial.reporte_id) supabase.from('reportes').select('descripcion,prioridad').eq('id', inicial.reporte_id).single().then(({ data }) => {
      const r = data as { descripcion: string; prioridad: string } | null
      if (r) setF(x => ({ ...x, titulo: x.titulo || r.descripcion.slice(0, 70), descripcion: r.descripcion, prioridad: r.prioridad }))
    })
  }, [inicial.reporte_id])
  const sel = acts.find(a => a.id === f.activo_id)
  const t = q.trim().toLowerCase()
  useEffect(() => {
    setCrit(null)
    if (!f.activo_id) return
    supabase.from('activos').select('criticidad').eq('id', f.activo_id).maybeSingle().then(({ data }) => {
      const c = (data as { criticidad: string | null } | null)?.criticidad ?? null
      setCrit(c)
      if (c && !tocoPrioridad.current && !inicial.reporte_id) setF(x => ({ ...x, prioridad: c }))
    })
  }, [f.activo_id]) // eslint-disable-line react-hooks/exhaustive-deps
  async function crear() {
    setError('')
    if (!sel) { setError('Elige el equipo.'); return }
    if (!origen || !ORIGEN_POR_TIPO[f.tipo].includes(origen)) { setError(`Elige el origen del ${f.tipo}.`); return }
    if (f.tipo === 'preventivo' && !sistemas.length) { setError('Marca qué se va a atender (aceite y filtros, llantas, frenos…).'); return }
    const checklist = tareas.split('\n').map(x => x.trim()).filter(Boolean).map(tarea => ({ tarea, hecho: false }))
    const { data, error } = await supabase.from('ordenes_trabajo').insert({ activo_id: sel.id, empresa_id: sel.empresa_id, tipo: f.tipo, plan_id: inicial.plan_id ?? null, reporte_id: inicial.reporte_id ?? null,
      titulo: f.titulo.trim() || (f.tipo === 'preventivo' ? 'Servicio preventivo' : 'Reparación'), descripcion: f.descripcion.trim() || null, prioridad: f.prioridad,
      proveedor_id: f.proveedor_id || null, responsable: f.responsable.trim() || (tecs.find(x => x.id === f.tecnico_id) ? [tecs.find(x => x.id === f.tecnico_id)!.nombres, tecs.find(x => x.id === f.tecnico_id)!.apellidos].filter(Boolean).join(' ') : null), fecha_programada: f.fecha_programada || null, checklist,
      tecnico_id: f.tecnico_id || null, hh_estimadas: f.hh_estimadas ? Number(f.hh_estimadas) : null, fecha_compromiso: f.fecha_compromiso || null,
      origen, sistemas, revisiones: revisar.map(sistema => ({ sistema, resultado: null })) }).select('id').single()
    if (error) { setError(mensajeError(error)); return }
    if (inicial.reporte_id) await supabase.from('reportes').update({ estatus: 'en_proceso' }).eq('id', inicial.reporte_id)
    if (onCreada) onCreada((data as { id: string }).id); else nav(`/mantenimiento/ot/${(data as { id: string }).id}`)
  }
  return (
    <Modal abierto onCerrar={onCerrar} titulo={inicial.tipo === 'preventivo' ? 'Programar servicio preventivo' : 'Nueva orden de trabajo'} ancho="max-w-3xl">
      <div className="space-y-4">
        {sel ? (
          <div className="flex items-center gap-3 rounded-xl border border-stone-200 p-3"><span className="font-mono text-xs text-marca">{sel.codigo}</span><span className="min-w-0 flex-1 truncate text-sm">{[sel.marca, sel.modelo].filter(Boolean).join(' ') || sel.descripcion}</span><EstatusBadge estatus={sel.estatus} />
            {!inicial.activo_id && <button className="text-xs text-marca hover:underline" onClick={() => setF({ ...f, activo_id: '' })}>Cambiar</button>}</div>
        ) : (
          <div>
            <span className="etiqueta">Equipo *</span>
            <input className="campo mb-2" placeholder="Busca por código, No. económico, marca, modelo…" value={q} onChange={e => setQ(e.target.value)} autoFocus />
            <ul className="max-h-48 space-y-1 overflow-y-auto">{acts.filter(a => !t || [a.codigo, a.numero_economico, a.descripcion, a.marca, a.modelo].some(x => x?.toLowerCase().includes(t))).slice(0, 30).map(a => (
              <li key={a.id}><button onClick={() => setF({ ...f, activo_id: a.id })} className="flex w-full items-center gap-3 rounded-lg border border-stone-200 px-3 py-1.5 text-left text-sm hover:border-marca"><span className="font-mono text-xs text-marca">{a.codigo}</span><span className="truncate">{[a.marca, a.modelo].filter(Boolean).join(' ') || a.descripcion}</span></button></li>
            ))}</ul>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo label="Tipo"><select className="campo" value={f.tipo} onChange={e => { const t = e.target.value as 'preventivo' | 'correctivo'; setF({ ...f, tipo: t }); if (!ORIGEN_POR_TIPO[t].includes(origen)) setOrigen('') }}><option value="correctivo">Correctivo (reparación)</option><option value="preventivo">Preventivo (servicio)</option></select></Campo>
          <Campo label="Origen *"><select className="campo" value={origen} onChange={e => setOrigen(e.target.value)}><option value="">— Elige —</option>{ORIGEN_POR_TIPO[f.tipo].map(k => <option key={k} value={k}>{ORIGENES[k]}</option>)}</select></Campo>
          <Campo label={crit ? `Prioridad · equipo de criticidad ${crit}` : 'Prioridad'}><select className="campo" value={f.prioridad} onChange={e => { tocoPrioridad.current = true; setF({ ...f, prioridad: e.target.value }) }}><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></select></Campo>
          <Campo label="Fecha programada"><input type="date" className="campo" value={f.fecha_programada} onChange={e => setF({ ...f, fecha_programada: e.target.value })} /></Campo>
        </div>
        <Chips titulo={f.tipo === 'preventivo' ? 'Qué se atiende * (puedes marcar varios)' : 'Qué se atiende (puedes marcar varios)'} opciones={SISTEMAS} valor={sistemas} onCambio={setSistemas} />
        <Chips titulo="Revisiones que se piden en este servicio (se registra el resultado al hacerlo)" opciones={REVISABLES} valor={revisar} onCambio={setRevisar} tenue />
        <Campo label="¿Qué hay que hacer? *"><input className="campo" value={f.titulo} onChange={e => setF({ ...f, titulo: e.target.value })} placeholder="Ej. Servicio de 10,000 km / Revisar fuga hidráulica" /></Campo>
        <Campo label="Detalle"><textarea className="campo" rows={2} value={f.descripcion} onChange={e => setF({ ...f, descripcion: e.target.value })} /></Campo>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo label="Taller externo"><select className="campo" value={f.proveedor_id} onChange={e => setF({ ...f, proveedor_id: e.target.value })}><option value="">— Interno —</option>{talleres.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></Campo>
          <Campo label="Técnico (empleado)"><select className="campo" value={f.tecnico_id} onChange={e => setF({ ...f, tecnico_id: e.target.value })}><option value="">— Sin asignar —</option>{tecs.map(x => <option key={x.id} value={x.id}>{[x.nombres, x.apellidos].filter(Boolean).join(' ')}{x.costo_hora != null ? ` · $${x.costo_hora}/h` : ''}</option>)}</select></Campo>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo label="Responsable (si no es empleado)"><input className="campo" value={f.responsable} onChange={e => setF({ ...f, responsable: e.target.value })} placeholder="Mecánico del taller, etc." /></Campo>
          <Campo label="Horas-hombre estimadas"><input type="number" min="0" step="0.25" className="campo cifra" value={f.hh_estimadas} onChange={e => setF({ ...f, hh_estimadas: e.target.value })} /></Campo>
          <Campo label="Fecha compromiso"><input type="date" className="campo" value={f.fecha_compromiso} onChange={e => setF({ ...f, fecha_compromiso: e.target.value })} /></Campo>
        </div>
        <Campo label="Tareas (una por renglón)"><textarea className="campo font-mono text-xs" rows={4} value={tareas} onChange={e => setTareas(e.target.value)} placeholder={'Cambio de aceite\nFiltro de aire\nRevisar frenos'} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" onClick={crear}><Wrench size={16} />Crear orden</button></div>
      </div>
    </Modal>
  )
}

function PlanModal({ plan, onCerrar, onGuardado }: { plan: Plan | null; onCerrar: () => void; onGuardado: () => void }) {
  const [modelos, setModelos] = useState<{ id: string; nombre: string; marcas: { nombre: string } | null }[]>([])
  const [acts, setActs] = useState<{ id: string; codigo: string; descripcion: string; numero_economico: string | null; placa: string | null; modelo_id: string | null; categoria_id: string }[]>([])
  const [cats, setCats] = useState<{ id: string; nombre: string; padre_id: string | null; es_vehiculo: boolean | null }[]>([])
  const [f, setF] = useState({ nombre: plan?.nombre ?? '', aplica: plan ? (plan.activo_id ? 'activo' : 'modelo') : 'activo', modelo_id: plan?.modelo_id ?? '', activo_id: plan?.activo_id ?? '', disparo: plan?.disparo ?? 'km' as Disparo, intervalo: String(plan?.intervalo ?? 10000), avisar_antes: String(plan?.avisar_antes ?? 1000) })
  const [tareas, setTareas] = useState((plan?.tareas ?? []).join('\n'))
  const [error, setError] = useState('')
  useEffect(() => {
    supabase.from('modelos').select('id,nombre,marcas(nombre)').eq('activo', true).order('nombre').then(({ data }) => setModelos((data as never) ?? []))
    supabase.from('v_activos').select('id,codigo,descripcion,numero_economico,placa,modelo_id,categoria_id').neq('estatus', 'baja').order('codigo').limit(5000).then(({ data }) => setActs((data as never) ?? []))
    supabase.from('categorias').select('id,nombre,padre_id,es_vehiculo').then(({ data }) => setCats((data as never) ?? []))
  }, [])
  async function guardar() {
    setError('')
    const datos = { nombre: f.nombre.trim(), modelo_id: f.aplica === 'modelo' ? f.modelo_id || null : null, activo_id: f.aplica === 'activo' ? f.activo_id || null : null,
      disparo: f.disparo, intervalo: Number(f.intervalo), avisar_antes: Number(f.avisar_antes || 0), tareas: tareas.split('\n').map(x => x.trim()).filter(Boolean) }
    if (!datos.nombre || (!datos.modelo_id && !datos.activo_id) || !datos.intervalo) { setError('Completa nombre, a qué aplica e intervalo.'); return }
    const { error } = plan ? await supabase.from('planes_mantenimiento').update(datos).eq('id', plan.id) : await supabase.from('planes_mantenimiento').insert(datos)
    if (error) setError(mensajeError(error)); else onGuardado()
  }
  async function quitar() { if (plan && confirm('¿Quitar este plan?')) { await supabase.from('planes_mantenimiento').update({ activo: false }).eq('id', plan.id); onGuardado() } }
  const u = DISPARO[f.disparo]
  // Por kilómetros solo se ofrecen vehículos; por horas, maquinaria; por días, todo.
  const esDe = (id: string, prueba: (c: { nombre: string; es_vehiculo: boolean | null }) => boolean) => {
    let c = cats.find(x => x.id === id)
    for (let i = 0; c && i < 5; i++) { if (prueba(c)) return true; c = cats.find(x => x.id === c!.padre_id) }
    return false
  }
  const filtro = f.disparo === 'km' ? (id: string) => esDe(id, c => /veh[ií]culo/i.test(c.nombre))
    : f.disparo === 'horas' ? (id: string) => esDe(id, c => /maquinaria/i.test(c.nombre)) : null
  const actsVis = filtro && cats.length ? acts.filter(a => filtro(a.categoria_id) || a.id === f.activo_id) : acts
  const modelosConUnidad = new Set(actsVis.map(a => a.modelo_id).filter(Boolean))
  const modelosVis = filtro && cats.length ? modelos.filter(m => modelosConUnidad.has(m.id) || m.id === f.modelo_id) : modelos
  const queSon = f.disparo === 'km' ? 'vehículos' : f.disparo === 'horas' ? 'maquinaria' : ''
  return (
    <Modal abierto onCerrar={onCerrar} titulo={plan ? 'Editar plan' : 'Nuevo plan de mantenimiento'}>
      <div className="space-y-4">
        <Campo label="Nombre *"><input className="campo" value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} placeholder="Ej. Servicio de 10,000 km" /></Campo>
        {/* Por kilómetros el plan es de un carro en específico; "todas las unidades" solo queda para planes viejos o por días/horas */}
        {(f.disparo !== 'km' || f.aplica === 'modelo') && <div className="flex gap-2">{(['activo', 'modelo'] as const).map(k => <button key={k} onClick={() => setF({ ...f, aplica: k })} className={`flex-1 rounded-xl border px-3 py-2 text-sm ${f.aplica === k ? 'border-marca bg-marca/10 text-marca' : 'border-stone-300 text-stone-600'}`}>{k === 'modelo' ? 'Todas las unidades de un producto' : 'Una unidad en específico'}</button>)}</div>}
        {f.aplica === 'modelo'
          ? <Campo label={queSon ? `Producto (solo ${queSon})` : 'Producto'}><select className="campo" value={f.modelo_id} onChange={e => setF({ ...f, modelo_id: e.target.value })}><option value="">— Elige —</option>{modelosVis.map(m => <option key={m.id} value={m.id}>{m.marcas?.nombre} {m.nombre}</option>)}</select></Campo>
          : <Campo label={f.disparo === 'km' ? 'Carro (el plan es solo para este carro)' : queSon ? `Unidad (solo ${queSon})` : 'Unidad'}><select className="campo" value={f.activo_id} onChange={e => setF({ ...f, activo_id: e.target.value })}><option value="">— Elige —</option>{actsVis.map(a => <option key={a.id} value={a.id}>{[a.codigo, a.numero_economico && `No. ${a.numero_economico}`, a.placa, a.descripcion].filter(Boolean).join(' · ')}</option>)}</select></Campo>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo label="Cada"><select className="campo" value={f.disparo} onChange={e => setF({ ...f, disparo: e.target.value as Disparo })}><option value="km">Kilómetros</option><option value="horas">Horas de motor</option><option value="dias">Días</option></select></Campo>
          <Campo label={`Intervalo (${u})`}><input type="number" min="1" className="campo" value={f.intervalo} onChange={e => setF({ ...f, intervalo: e.target.value })} /></Campo>
          <Campo label={`Avisar antes (${u})`}><input type="number" min="0" className="campo" value={f.avisar_antes} onChange={e => setF({ ...f, avisar_antes: e.target.value })} /></Campo>
        </div>
        <Campo label="Tareas del servicio (una por renglón)"><textarea className="campo font-mono text-xs" rows={5} value={tareas} onChange={e => setTareas(e.target.value)} placeholder={'Cambio de aceite y filtro\nFiltro de aire\nRotación de llantas'} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex items-center gap-2">{plan && <button onClick={quitar} className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-red-700"><Trash2 size={14} />Quitar</button>}
          <div className="ml-auto flex gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" onClick={guardar}>Guardar plan</button></div></div>
      </div>
    </Modal>
  )
}

/** Detalle de una orden de trabajo: avance, checklist, fotos y cierre. */
export function OrdenTrabajo() {
  const { id } = useParams()
  const { puedeResguardar, puedeEditar } = useAuth()
  const [o, setO] = useState<OT | null>(null)
  const [cerrar, setCerrar] = useState(false)
  const [fc, setFc] = useState({ realizado: new Date().toLocaleDateString('en-CA'), lectura: '', hh: '', externo: '', calificacion: 0, refacciones: '', notas: '', dano_id: '', causa_id: '', accion_id: '', paro: true })
  const { items: codigos } = useLista('codigos_falla', 'id,nombre,grupo,codigo', 'codigo')
  const [error, setError] = useState('')
  const inAntes = useRef<HTMLInputElement>(null), inDesp = useRef<HTMLInputElement>(null)
  const cargar = () => { supabase.from('ordenes_trabajo').select(SEL_OT).eq('id', id!).single().then(({ data }) => setO(data as unknown as OT)) }
  useEffect(cargar, [id])
  const [registro, setRegistro] = useState('')
  useEffect(() => { if (o?.cerrado_por) nombresUsuarios().then(m => setRegistro(m[o.cerrado_por!] ?? '')) }, [o?.cerrado_por])
  const tipoLect = useMemo(() => (o?.activos?.categorias?.nombre ?? '').toLowerCase().includes('maquinaria') ? 'horas' : 'km', [o])

  async function guardar(cambios: Partial<OT>) {
    setError('')
    const { error } = await supabase.from('ordenes_trabajo').update(cambios).eq('id', o!.id)
    if (error) { setError(mensajeError(error)); return false }
    setO(x => x ? { ...x, ...cambios } : x); return true
  }
  async function iniciar() {
    if (!(await guardar({ estatus: 'en_proceso', fecha_inicio: o!.fecha_inicio ?? new Date().toISOString() }))) return
    if (puedeEditar && o!.activos && ['disponible', 'asignado'].includes(o!.activos.estatus)) { await supabase.from('activos').update({ estatus: 'mantenimiento' }).eq('id', o!.activo_id); cargar() }
  }
  async function terminar() {
    const hh = fc.hh ? Number(fc.hh) : (o!.hh_reales ?? null), ch = o!.tecnico?.costo_hora ?? null
    const mo = o!.costo_mano_obra ?? (hh != null && ch != null ? Math.round(hh * ch * 100) / 100 : null)
    const ext = fc.externo ? Number(fc.externo.replace(/[$,\s]/g, '')) || null : (o!.costo_externo ?? null)
    if (!fc.realizado) { setError('Escribe la fecha en que se realizó el trabajo.'); return }
    const ok = await guardar({ estatus: 'terminada', fecha_fin: new Date().toISOString(), fecha_realizado: fc.realizado, lectura: fc.lectura ? Number(fc.lectura) : null, hh_reales: hh, costo_mano_obra: mo, costo_externo: ext, calificacion: fc.calificacion || null, refacciones: fc.refacciones.trim() || null, notas_cierre: fc.notas.trim() || null, dano_id: fc.dano_id || null, causa_id: fc.causa_id || null, accion_id: fc.accion_id || null, paro: fc.paro })
    if (!ok) return
    if (fc.lectura) await supabase.from('lecturas').insert({ activo_id: o!.activo_id, empresa_id: o!.empresa_id, tipo: tipoLect, valor: Number(fc.lectura), origen: 'orden', nota: o!.folio })
    if (puedeEditar && o!.activos?.estatus === 'mantenimiento') {
      const { data: otras } = await supabase.from('ordenes_trabajo').select('id').eq('activo_id', o!.activo_id).neq('id', o!.id).in('estatus', ['en_proceso', 'espera_refaccion'])
      if (!otras?.length) await supabase.from('activos').update({ estatus: o!.activos.responsable_id ? 'asignado' : 'disponible' }).eq('id', o!.activo_id)
    }
    if (o!.reporte_id) await supabase.from('reportes').update({ estatus: 'resuelto', resolucion: `${o!.folio}: ${fc.notas.trim() || o!.titulo}`, resuelto_at: new Date().toISOString() }).eq('id', o!.reporte_id)
    setCerrar(false); cargar()
  }
  async function agregarFoto(campo: 'fotos_antes' | 'fotos_despues', file?: File | null) {
    if (!file || !o) return
    const url = await fotoProducto(file, 1000)
    await guardar({ [campo]: [...o[campo], url] } as Partial<OT>)
  }

  if (!o) return <Cargando />
  const E = ESTATUS_OT[o.estatus], hechos = o.checklist.filter(c => c.hecho).length, abierta = !['terminada', 'cancelada'].includes(o.estatus)
  const pasos: EstatusOT[] = ['abierta', 'en_proceso', 'terminada']
  return (
    <div>
      <Regreso to="/mantenimiento?tab=ordenes" className="mb-3 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-tinta">Órdenes de trabajo</Regreso>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm text-stone-500">{o.folio}</span><span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${E.clase}`}>{E.texto}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] ${o.tipo === 'preventivo' ? 'bg-sky-50 text-sky-700' : 'bg-amber-50 text-amber-800'}`}>{o.tipo}</span>{o.prioridad === 'alta' && <span className="text-[11px] font-bold uppercase text-red-700">● prioridad alta</span>}</div>
          <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">{o.titulo}</h1>
          {o.descripcion && <p className="mt-1 text-stone-500">{o.descripcion}</p>}
        </div>
        {puedeResguardar && abierta && (
          <div className="flex flex-wrap gap-2">
            {o.estatus === 'abierta' && <button className="btn-primario" onClick={iniciar}><Play size={16} />Iniciar trabajo</button>}
            {o.estatus === 'en_proceso' && <button className="btn-sec" onClick={() => guardar({ estatus: 'espera_refaccion' })}><PauseCircle size={16} />Espera refacción</button>}
            {o.estatus === 'espera_refaccion' && <button className="btn-sec" onClick={() => guardar({ estatus: 'en_proceso' })}><Play size={16} />Reanudar</button>}
            {o.estatus !== 'abierta' && <button className="btn-primario" onClick={() => setCerrar(true)}><CheckCircle2 size={16} />Terminar</button>}
            <button className="inline-flex items-center gap-1 px-2 text-xs text-stone-500 hover:text-red-700" onClick={() => confirm('¿Cancelar esta orden?') && guardar({ estatus: 'cancelada' })}><XCircle size={14} />Cancelar</button>
          </div>
        )}
      </div>
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}

      <ol className="mb-6 grid grid-cols-3 gap-2">
        {pasos.map((p, i) => {
          const idx = o.estatus === 'espera_refaccion' ? 1 : o.estatus === 'cancelada' ? -1 : pasos.indexOf(o.estatus)
          const fecha = p === 'abierta' ? o.created_at : p === 'en_proceso' ? o.fecha_inicio : o.fecha_fin
          return (
            <li key={p} className={`rounded-xl border px-3 py-2.5 ${i <= idx ? 'border-emerald-200 bg-emerald-50' : 'border-stone-200'}`}>
              <p className={`text-xs font-medium ${i <= idx ? 'text-emerald-700' : 'text-stone-500'}`}>{['Creada', 'En proceso', 'Terminada'][i]}</p>
              <p className="text-[11px] text-stone-400">{fecha ? new Date(fecha).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</p>
            </li>
          )
        })}
      </ol>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <SistemasOT o={o} editable={puedeResguardar && abierta} onGuardar={guardar} />
          <section className="tarjeta p-5">
            <h2 className="mb-3 flex items-center justify-between font-semibold">Checklist <span className="cifra text-sm text-marca">{hechos}/{o.checklist.length}</span></h2>
            {o.checklist.length === 0 ? <p className="text-sm text-stone-500">Sin tareas.</p> : (
              <ul className="space-y-1.5">{o.checklist.map((c, i) => (
                <li key={i}><label className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-sm transition ${c.hecho ? 'border-emerald-200 bg-emerald-50/50' : 'border-stone-200'} ${abierta && puedeResguardar ? 'cursor-pointer' : ''}`}>
                  <input type="checkbox" className="h-4 w-4 accent-[#34D399]" checked={c.hecho} disabled={!abierta || !puedeResguardar} onChange={() => guardar({ checklist: o.checklist.map((x, k) => k === i ? { ...x, hecho: !x.hecho } : x) })} />
                  <span className={c.hecho ? 'text-stone-500 line-through' : ''}>{c.tarea}</span>
                </label></li>
              ))}</ul>
            )}
          </section>
          {(['fotos_antes', 'fotos_despues'] as const).map(campo => (
            <section key={campo} className="tarjeta p-5">
              <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{campo === 'fotos_antes' ? 'Fotos de antes' : 'Fotos de después'}</h2>
                {puedeResguardar && abierta && <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => (campo === 'fotos_antes' ? inAntes : inDesp).current?.click()}><Camera size={14} />Agregar</button>}</div>
              {o[campo].length === 0 ? <p className="text-sm text-stone-500">Sin fotos.</p> : <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{o[campo].map((u, i) => <img key={i} src={u} alt="" className="aspect-square w-full rounded-xl object-cover" />)}</div>}
              <input ref={campo === 'fotos_antes' ? inAntes : inDesp} type="file" accept="image/*" hidden onChange={e => agregarFoto(campo, e.target.files?.[0])} />
            </section>
          ))}
          <RefaccionesOT otId={o.id} folio={o.folio} empresaId={o.empresa_id} abierta={o.estatus !== 'terminada' && o.estatus !== 'cancelada'} onCambio={cargar} />
          {o.estatus === 'terminada' && (o.refacciones || o.notas_cierre || o.dano_id) && (
            <section className="tarjeta p-5"><h2 className="mb-2 font-semibold">Cierre</h2>
              {(o.dano_id || o.causa_id || o.accion_id) && <p className="mb-2 flex flex-wrap gap-1.5">{[o.dano_id, o.causa_id, o.accion_id].map((c, i) => { const x = codigos.find(k => k.id === c); return x ? <span key={i} className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600"><span className="font-mono text-marca">{x.codigo as string}</span> {x.nombre}</span> : null })}</p>}
              {o.refacciones && <p className="text-sm"><b>Refacciones:</b> {o.refacciones}</p>}{o.notas_cierre && <p className="mt-1 text-sm text-stone-600">{o.notas_cierre}</p>}
              {o.lectura != null && <p className="mt-1 text-xs text-stone-500">{tipoLect === 'km' ? 'Kilometraje' : 'Horómetro'} al servicio: {n(o.lectura)}</p>}</section>
          )}
        </div>
        <aside className="space-y-4">
          {o.activos && <Link to={`/activos/${o.activo_id}`} className="tarjeta viva block overflow-hidden">
            <FotoActivo foto={o.activos.foto_principal} fotoModelo={o.activos.modelos?.foto_path} categoria={o.activos.categorias?.nombre} className="aspect-[16/10] w-full" icono={40} />
            <div className="p-4"><p className="font-mono text-xs text-marca">{o.activos.codigo}</p><p className="font-medium">{[o.activos.marcas?.nombre, o.activos.modelos?.nombre].filter(Boolean).join(' ') || o.activos.descripcion}</p><div className="mt-2"><EstatusBadge estatus={o.activos.estatus} /></div></div>
          </Link>}
          <div className="tarjeta space-y-2 p-4 text-sm">
            <p><span className="text-stone-500">Taller:</span> {o.proveedores?.nombre ?? 'Interno'}</p>
            <p><span className="text-stone-500">Responsable:</span> {o.responsable ?? '—'}</p>
            <p><span className="text-stone-500">Programada:</span> {o.fecha_programada ? fechaCorta(o.fecha_programada) : '—'}</p>
            {o.fecha_compromiso && <p><span className="text-stone-500">Compromiso:</span> <span className={abierta && o.fecha_compromiso < new Date().toISOString().slice(0, 10) ? 'font-medium text-red-700' : ''}>{fechaCorta(o.fecha_compromiso)}</span></p>}
            {o.calificacion != null && <p><span className="text-stone-500">Calificación:</span> <span className="text-amber-500">{'★'.repeat(o.calificacion)}</span><span className="text-stone-300">{'★'.repeat(5 - o.calificacion)}</span></p>}
            {o.reporte_id && <p><Link to="/reportes" className="text-marca hover:underline">Viene de un reporte de falla</Link></p>}
            {o.fecha_realizado && <p><span className="text-stone-500">Realizado:</span> {fechaCorta(o.fecha_realizado)}</p>}
            {o.cerrado_at && <p><span className="text-stone-500">Registrado:</span> {new Date(o.cerrado_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}{(() => { const d = o.fecha_realizado ? Math.round((Date.parse(new Date(o.cerrado_at).toLocaleDateString('en-CA')) - Date.parse(o.fecha_realizado)) / 864e5) : 0; return d > 0 ? <span className={d > 3 ? 'text-red-700' : 'text-amber-700'}> · {d} día(s) después</span> : null })()}{registro ? <span className="text-stone-500"> · por {registro}</span> : null}</p>}
          </div>
          <CostosOT o={o} editable={puedeResguardar} onGuardar={async c => { const ok = await guardar(c); if (ok) cargar(); return ok }} />
        </aside>
      </div>

      <Modal abierto={cerrar} onCerrar={() => setCerrar(false)} titulo={`Terminar ${o.folio}`}>
        <div className="space-y-4">
          {hechos < o.checklist.length && <Aviso tipo="info">Faltan {o.checklist.length - hechos} tarea(s) del checklist por marcar.</Aviso>}
          {(o.revisiones ?? []).some(r => !r.resultado) && <Aviso tipo="info">Hay revisiones sin resultado ({(o.revisiones ?? []).filter(r => !r.resultado).map(r => r.sistema).join(', ')}). Regístralas en “Qué se atiende y revisiones” antes de terminar.</Aviso>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo label="¿Qué día se realizó el trabajo? *"><input type="date" className="campo" max={new Date().toLocaleDateString('en-CA')} value={fc.realizado} onChange={e => setFc({ ...fc, realizado: e.target.value })} /></Campo>
            <div className="rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500"><span className="etiqueta !mb-0.5">Se registra</span>Hoy, {new Date().toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}{fc.realizado && fc.realizado < new Date().toLocaleDateString('en-CA') && <b className="block text-amber-700">Captura {Math.round((Date.parse(new Date().toLocaleDateString('en-CA')) - Date.parse(fc.realizado)) / 864e5)} día(s) después del trabajo</b>}</div>
          </div>
          <Campo label={tipoLect === 'km' ? 'Kilometraje al terminar' : 'Horómetro al terminar'}><input type="number" min="0" step="0.1" className="campo" value={fc.lectura} onChange={e => setFc({ ...fc, lectura: e.target.value })} /></Campo>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo label="Horas-hombre reales"><input type="number" min="0" step="0.25" className="campo cifra" placeholder={o.hh_reales != null ? String(o.hh_reales) : 'Ej. 3.5'} value={fc.hh} onChange={e => setFc({ ...fc, hh: e.target.value })} /></Campo>
            <Campo label="Servicio externo / otros ($)"><input className="campo cifra" inputMode="decimal" placeholder={o.costo_externo != null ? String(o.costo_externo) : 'Taller, grúa, viáticos…'} value={fc.externo} onChange={e => setFc({ ...fc, externo: e.target.value })} /></Campo>
          </div>
          {(() => { const hh = fc.hh ? Number(fc.hh) : o.hh_reales ?? 0, ch = o.tecnico?.costo_hora ?? 0, mo = o.costo_mano_obra ?? hh * ch, ext = fc.externo ? Number(fc.externo.replace(/[$,\s]/g, '')) || 0 : o.costo_externo ?? 0, ref = (o.costo_refacciones ?? 0) + (o.costo_piezas ?? 0)
            return <p className="rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">Mano de obra <b className="cifra">{pesos(mo)}</b>{!o.tecnico && ' (elige técnico con costo por hora en “Costos”)'} · piezas <b className="cifra">{pesos(ref)}</b> · externo <b className="cifra">{pesos(ext)}</b> → subtotal <b className="cifra text-tinta">{pesos(mo + ref + ext)}</b> + IVA {o.iva_tasa ?? 16}% = total <b className="cifra text-tinta">{pesos((mo + ref + ext) * (1 + (o.iva_tasa ?? 16) / 100))}</b></p> })()}
          <div><span className="etiqueta">¿Cómo quedó el trabajo?</span><div className="flex gap-1">{[1, 2, 3, 4, 5].map(k => <button key={k} type="button" onClick={() => setFc({ ...fc, calificacion: fc.calificacion === k ? 0 : k })} className={`text-2xl leading-none ${k <= fc.calificacion ? 'text-amber-500' : 'text-stone-300'}`} aria-label={`${k} de 5`}>★</button>)}</div></div>
          <div className="grid gap-3 sm:grid-cols-3">
            {([['dano_id', 'dano', '¿Qué falló?'], ['causa_id', 'causa', '¿Por qué?'], ['accion_id', 'accion', '¿Qué se hizo?']] as const).map(([k, g, t]) => (
              <Campo key={k} label={t}><select className="campo" value={fc[k]} onChange={e => setFc({ ...fc, [k]: e.target.value })}><option value="">—</option>{codigos.filter(c => c.grupo === g).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></Campo>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[#E2A64B]" checked={fc.paro} onChange={e => setFc({ ...fc, paro: e.target.checked })} />El equipo estuvo parado mientras duró la orden (cuenta para la disponibilidad)</label>
          <Campo label="Refacciones cambiadas"><input className="campo" value={fc.refacciones} onChange={e => setFc({ ...fc, refacciones: e.target.value })} placeholder="Ej. Aceite 15W40, filtro de aceite y aire" /></Campo>
          <Campo label="Notas"><textarea className="campo" rows={2} value={fc.notas} onChange={e => setFc({ ...fc, notas: e.target.value })} /></Campo>
          <p className="text-xs text-stone-500">Al terminar, el equipo regresa a {o.activos?.responsable_id ? '“Asignado”' : '“Disponible”'} (si no tiene otra orden en proceso) y el siguiente preventivo se calcula desde este servicio.</p>
          <div className="flex justify-end gap-2"><button className="btn-sec" onClick={() => setCerrar(false)}>Cancelar</button><button className="btn-primario" onClick={terminar}><CheckCircle2 size={16} />Terminar orden</button></div>
        </div>
      </Modal>
    </div>
  )
}

type Tec = { id: string; nombres: string; apellidos: string | null; costo_hora: number | null; puesto: string | null }
/** Costo real de la orden: técnico, horas-hombre, mano de obra, refacciones del almacén y servicio externo. */
function CostosOT({ o, editable, onGuardar }: { o: OT; editable: boolean; onGuardar: (c: Partial<OT>) => Promise<boolean> }) {
  const [tecs, setTecs] = useState<Tec[]>([])
  const [ed, setEd] = useState(false)
  const ini = () => ({ tecnico_id: o.tecnico_id ?? '', hh_estimadas: o.hh_estimadas?.toString() ?? '', hh_reales: o.hh_reales?.toString() ?? '', mo: o.costo_mano_obra?.toString() ?? '', externo: o.costo_externo?.toString() ?? '', fecha_compromiso: o.fecha_compromiso ?? '' })
  const [f, setF] = useState(ini)
  const [pz, setPz] = useState<PiezaComprada[]>(o.piezas ?? [])
  const [tasa, setTasa] = useState<number>(o.iva_tasa ?? 16)
  useEffect(() => { if (ed && !tecs.length) supabase.from('empleados').select('id,nombres,apellidos,costo_hora,puesto').eq('activo', true).order('nombres').limit(3000).then(({ data }) => setTecs((data as Tec[]) ?? [])) }, [ed, tecs.length])
  const tec = tecs.find(t => t.id === f.tecnico_id)
  const ch = ed ? tec?.costo_hora ?? null : o.tecnico?.costo_hora ?? null
  const moAuto = f.hh_reales && ch != null ? Number(f.hh_reales) * ch : null
  const mo = ed ? (f.mo !== '' ? Number(f.mo) : moAuto) : o.costo_mano_obra ?? null
  const piezasEd = pz.reduce((t, p) => t + (Number(p.cantidad) || 0) * (Number(p.costo_unitario) || 0), 0)
  const compradas = ed ? (piezasEd || null) : o.costo_piezas ?? null
  const ref = o.costo_refacciones ?? null, ext = ed ? (f.externo !== '' ? Number(f.externo) : null) : o.costo_externo ?? null
  const partes = mo != null || ref != null || ext != null || compradas != null
  const total = partes ? (mo ?? 0) + (ref ?? 0) + (compradas ?? 0) + (ext ?? 0) : o.costo ?? null
  async function guardarCostos() {
    const ok = await onGuardar({ tecnico_id: f.tecnico_id || null, hh_estimadas: f.hh_estimadas ? Number(f.hh_estimadas) : null, hh_reales: f.hh_reales ? Number(f.hh_reales) : null,
      costo_mano_obra: f.mo !== '' ? Number(f.mo) : moAuto != null ? Math.round(moAuto * 100) / 100 : null, costo_externo: f.externo !== '' ? Number(f.externo) : null, fecha_compromiso: f.fecha_compromiso || null, iva_tasa: tasa,
      piezas: pz.filter(p => p.descripcion.trim()).map(p => ({ descripcion: p.descripcion.trim(), cantidad: Number(p.cantidad) || 1, costo_unitario: p.costo_unitario == null || (p.costo_unitario as unknown) === '' ? null : Number(p.costo_unitario), proveedor: p.proveedor?.trim() || undefined })) })
    if (ok) setEd(false)
  }
  const fila = (k: string, v: number | null, nota?: string) => <p className="flex items-baseline justify-between gap-2"><span className="text-stone-500">{k}{nota && <span className="block text-[10px] text-stone-400">{nota}</span>}</span><span className="cifra">{v != null ? pesos(v) : '—'}</span></p>
  return (
    <section className="tarjeta space-y-2 p-4 text-sm">
      <div className="flex items-center justify-between"><h2 className="font-semibold">Costos y mano de obra</h2>
        {editable && !ed && <button className="text-xs text-marca hover:underline" onClick={() => { setF(ini()); setPz(o.piezas ?? []); setEd(true) }}>Editar</button>}</div>
      {ed ? (
        <div className="space-y-3">
          <Campo label="Técnico / mecánico"><select className="campo" value={f.tecnico_id} onChange={e => setF({ ...f, tecnico_id: e.target.value })}><option value="">— Sin asignar —</option>{tecs.map(t => <option key={t.id} value={t.id}>{[t.nombres, t.apellidos].filter(Boolean).join(' ')}{t.costo_hora != null ? ` · $${t.costo_hora}/h` : ''}</option>)}</select></Campo>
          {tec && tec.costo_hora == null && <p className="text-[11px] text-amber-700">Este empleado no tiene costo por hora: ponlo en Personal → Editar para que la mano de obra se calcule sola.</p>}
          <div className="grid grid-cols-2 gap-2">
            <Campo label="HH estimadas"><input type="number" min="0" step="0.25" className="campo cifra" value={f.hh_estimadas} onChange={e => setF({ ...f, hh_estimadas: e.target.value })} /></Campo>
            <Campo label="HH reales"><input type="number" min="0" step="0.25" className="campo cifra" value={f.hh_reales} onChange={e => setF({ ...f, hh_reales: e.target.value })} /></Campo>
          </div>
          <Campo label={`Mano de obra ($)${moAuto != null ? ` · calculada ${pesos(moAuto)}` : ''}`}><input type="number" min="0" step="0.01" className="campo cifra" placeholder={moAuto != null ? 'Vacío = horas × costo por hora' : ''} value={f.mo} onChange={e => setF({ ...f, mo: e.target.value })} /></Campo>
          <div>
            <span className="etiqueta">Piezas compradas (fuera del almacén)</span>
            <div className="space-y-1.5">{pz.map((p, i) => (
              <div key={i} className="grid grid-cols-[1fr_3.5rem_5.5rem_1.25rem] items-center gap-1">
                <input className="campo !px-2 !py-1.5 text-xs" placeholder="Pieza" value={p.descripcion} onChange={e => setPz(pz.map((x, k) => k === i ? { ...x, descripcion: e.target.value } : x))} />
                <input type="number" min="0" step="any" className="campo cifra !px-2 !py-1.5 text-xs" title="Cantidad" value={p.cantidad} onChange={e => setPz(pz.map((x, k) => k === i ? { ...x, cantidad: e.target.value as unknown as number } : x))} />
                <input type="number" min="0" step="0.01" className="campo cifra !px-2 !py-1.5 text-xs" placeholder="$ c/u" value={p.costo_unitario ?? ''} onChange={e => setPz(pz.map((x, k) => k === i ? { ...x, costo_unitario: e.target.value as unknown as number } : x))} />
                <button className="text-stone-300 hover:text-red-700" onClick={() => setPz(pz.filter((_, k) => k !== i))} aria-label="Quitar"><Trash2 size={13} /></button>
              </div>))}</div>
            <button className="mt-1.5 text-xs text-marca hover:underline" onClick={() => setPz([...pz, { descripcion: '', cantidad: 1, costo_unitario: null }])}>+ Agregar pieza</button>
          </div>
          <Campo label="Servicio externo / otros ($)"><input type="number" min="0" step="0.01" className="campo cifra" value={f.externo} onChange={e => setF({ ...f, externo: e.target.value })} /></Campo>
          <Campo label="Fecha compromiso"><input type="date" className="campo" value={f.fecha_compromiso} onChange={e => setF({ ...f, fecha_compromiso: e.target.value })} /></Campo>
          <div className="flex justify-end gap-2"><button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => setEd(false)}>Cancelar</button><button className="btn-primario !px-3 !py-1.5 text-xs" onClick={guardarCostos}>Guardar</button></div>
        </div>
      ) : (
        <>
          <p><span className="text-stone-500">Técnico:</span> {o.tecnico ? [o.tecnico.nombres, o.tecnico.apellidos].filter(Boolean).join(' ') : '—'}{ch != null && <span className="text-xs text-stone-400"> · ${ch}/h</span>}</p>
          <p><span className="text-stone-500">Horas-hombre:</span> <span className="cifra">{o.hh_reales ?? '—'}</span>{o.hh_estimadas != null && <span className="text-xs text-stone-400"> de {o.hh_estimadas} estimadas{o.hh_reales != null && o.hh_reales > o.hh_estimadas ? ' ⚠' : ''}</span>}</p>
        </>
      )}
      <div className="space-y-1 border-t border-stone-100 pt-2">
        {fila('Mano de obra', mo)}
        {fila('Piezas del almacén', ref, 'Sale sola del almacén')}
        {fila('Piezas compradas', compradas)}
        {!ed && (o.piezas ?? []).length > 0 && <ul className="ml-2 border-l border-stone-200 pl-2 text-[11px] text-stone-500">{(o.piezas ?? []).map((p, i) => <li key={i} className="flex justify-between gap-2"><span className="truncate">{p.cantidad} × {p.descripcion}</span><span className="cifra">{p.costo_unitario != null ? pesos(p.cantidad * p.costo_unitario) : '—'}</span></li>)}</ul>}
        <p className="flex justify-between text-xs text-stone-500"><span>Total piezas</span><span className="cifra">{pesos((ref ?? 0) + (compradas ?? 0))}</span></p>
        {fila('Servicio externo', ext)}
        <Desglose className="mt-1.5" sub={total} tasa={ed ? tasa : o.iva_tasa ?? 16} onTasa={ed ? setTasa : undefined} />
      </div>
    </section>
  )
}

/** Botones para marcar uno o varios. */
function Chips({ titulo, opciones, valor, onCambio, tenue, deshabilitado }: { titulo: string; opciones: string[]; valor: string[]; onCambio: (v: string[]) => void; tenue?: boolean; deshabilitado?: boolean }) {
  return (
    <div>
      <span className="etiqueta">{titulo}</span>
      <div className="flex flex-wrap gap-1.5">{opciones.map(o => { const on = valor.includes(o); return (
        <button key={o} type="button" disabled={deshabilitado} onClick={() => onCambio(on ? valor.filter(x => x !== o) : [...valor, o])}
          className={`rounded-full border px-3 py-1 text-xs transition ${on ? (tenue ? 'border-sky-400 bg-sky-50 text-sky-800' : 'border-marca bg-marca/15 font-medium text-tinta') : 'border-stone-200 text-stone-500 hover:border-stone-300'} disabled:cursor-default`}>{on ? '✓ ' : ''}{o}</button>) })}</div>
    </div>
  )
}

/** Tipo, origen, qué se atiende y revisiones pedidas con su resultado y la posible fecha del siguiente mantenimiento o rotación. */
function SistemasOT({ o, editable, onGuardar }: { o: OT; editable: boolean; onGuardar: (c: Partial<OT>) => Promise<boolean> }) {
  const revs = o.revisiones ?? []
  const [nueva, setNueva] = useState('')
  const setRev = (i: number, c: Partial<Revision>) => onGuardar({ revisiones: revs.map((r, k) => k === i ? { ...r, ...c } : r) })
  return (
    <section className="tarjeta space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Qué se atiende y revisiones</h2>
        <div className="flex items-center gap-2 text-sm"><span className={`rounded-full px-2 py-0.5 text-[11px] ${o.tipo === 'preventivo' ? 'bg-sky-50 text-sky-700' : 'bg-amber-50 text-amber-800'}`}>{o.tipo}</span>
          {editable ? <select className="campo !w-auto !py-1 text-xs" value={o.origen ?? ''} onChange={e => onGuardar({ origen: e.target.value || null })}><option value="">Origen…</option>{ORIGEN_POR_TIPO[o.tipo].map(k => <option key={k} value={k}>{ORIGENES[k]}</option>)}</select>
            : <span className="text-xs text-stone-500">Origen: <b className={o.origen ? 'text-tinta' : 'text-red-700'}>{o.origen ? ORIGENES[o.origen] : 'sin capturar'}</b></span>}</div></div>
      {editable ? <Chips titulo="Qué se atiende" opciones={SISTEMAS} valor={o.sistemas ?? []} onCambio={v => onGuardar({ sistemas: v })} />
        : <p className="flex flex-wrap gap-1.5">{(o.sistemas ?? []).length ? (o.sistemas ?? []).map(x => <span key={x} className="rounded-full bg-marca/15 px-3 py-1 text-xs">{x}</span>) : <span className="text-sm text-stone-500">Sin capturar qué se atendió.</span>}</p>}
      <div>
        <span className="etiqueta">Revisiones durante el servicio</span>
        {revs.length === 0 && <p className="text-sm text-stone-500">Ninguna pedida.</p>}
        <ul className="space-y-2">{revs.map((r, i) => (
          <li key={i} className="rounded-xl border border-stone-200 p-3">
            <div className="flex flex-wrap items-center gap-2"><b className="min-w-0 flex-1 text-sm">{r.sistema}</b>
              {(Object.keys(RESULTADOS) as (keyof typeof RESULTADOS)[]).map(k => <button key={k} type="button" disabled={!editable} onClick={() => setRev(i, { resultado: r.resultado === k ? null : k })} className={`rounded-full px-2.5 py-0.5 text-[11px] ring-1 ring-inset ${r.resultado === k ? RESULTADOS[k].c + ' font-semibold' : 'text-stone-400 ring-stone-200'} disabled:cursor-default`}>{RESULTADOS[k].t}</button>)}
              {!r.resultado && <span className="text-[11px] text-red-700">sin resultado</span>}
              {editable && <button className="text-stone-300 hover:text-red-700" onClick={() => onGuardar({ revisiones: revs.filter((_, k) => k !== i) })} aria-label="Quitar"><Trash2 size={13} /></button>}</div>
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_10rem_8rem]">
              <input className="campo !py-1.5 text-xs" disabled={!editable} defaultValue={r.nota ?? ''} placeholder="Observación (ej. balatas al 30%, rotar en 5,000 km)" onBlur={e => e.target.value !== (r.nota ?? '') && setRev(i, { nota: e.target.value })} />
              <input type="date" className="campo !py-1.5 text-xs" disabled={!editable} title="Posible fecha del siguiente mantenimiento o rotación" value={r.proxima_fecha ?? ''} onChange={e => setRev(i, { proxima_fecha: e.target.value || null })} />
              <input type="number" min="0" className="campo !py-1.5 text-xs" disabled={!editable} placeholder="o a los km" defaultValue={r.proxima_km ?? ''} onBlur={e => setRev(i, { proxima_km: e.target.value ? Number(e.target.value) : null })} />
            </div>
          </li>))}</ul>
        {editable && <div className="mt-2 flex gap-2"><select className="campo !w-auto !py-1.5 text-xs" value={nueva} onChange={e => setNueva(e.target.value)}><option value="">+ Agregar revisión…</option>{REVISABLES.filter(x => !revs.some(r => r.sistema === x)).map(x => <option key={x}>{x}</option>)}</select>
          {nueva && <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => { onGuardar({ revisiones: [...revs, { sistema: nueva, resultado: null }] }); setNueva('') }}><Plus size={13} />Agregar</button>}</div>}
        <p className="mt-1 text-[11px] text-stone-500">La fecha que pongas en cada revisión aparece en el Calendario como “Revisión / rotación”.</p>
      </div>
    </section>
  )
}
