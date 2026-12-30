import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType, Link } from 'react-router-dom'
import {
  LayoutDashboard, Boxes, ClipboardSignature, MapPin, Users, Tags, Building2, Truck, UserCog, ScanLine, LogOut,
  X, ChevronDown, Factory, CalendarCheck, Sun, Moon, UserRound, ShieldAlert, ChevronUp, BookOpenText, Briefcase, Search, PanelLeftClose, PanelLeftOpen, Menu, KeyRound, PackageSearch, PackagePlus, CalendarClock, Siren, ClipboardCheck, FileClock, ShieldCheck, Repeat, Package, Wrench, Warehouse, Inbox, Map as MapaIcono, Landmark, Sparkles, Download, Activity, Truck as Camion, ListTree, IdCard, Hash, RefreshCcw, Grid3x3, Car, Archive, BarChart3, Receipt, Nfc, MailCheck, Headset, FileSignature, Hourglass, UsersRound, RotateCw, ShoppingCart, Bell, CalendarOff, ScanFace, ClipboardList, PackageOpen, ArrowLeft, History,
  Lock,
} from 'lucide-react'
import { hayBiometria, esMovil, ofrecerCara, noOfrecerCara, activarCara } from '../lib/biometria'
import { soportaPush, permisoPush, activarPush, refrescarPush, esIOS, instalada } from '../lib/push'
import { useAuth, fotoPerfil } from '../lib/auth'
import { aplicarTema, temaActual, type Tema } from '../lib/tema'
import AsistenteFlotante from './AsistenteFlotante'
import { registrarReciente } from '../lib/recientes'
import { ROLES, supabase } from '../lib/supabase'
import { LogoFirme, MonogramaFirme } from './Logo'
import Comandos, { type Destino } from './Comandos'
import { avisosAlmacen } from '../lib/almacen'
import { SugerenciaInstalar } from './Instalar'
import { rastreador } from '../lib/viaje'
import { useVersionNueva, useRefresco } from '../lib/frescura'
import { PieLegal } from '../pages/Legal'
import ErrorBoundary from './ErrorBoundary'
import { escuchar, pendientes, sincronizar, estaMandando } from '../lib/sinSenal'

type Entrada = { to: string; icono: typeof Boxes; texto: string; fin?: boolean; alerta?: 'prestamos' | 'reportes' | 'vigencias' | 'mantenimiento' | 'solicitudes' | 'almacen' | 'servicios' }
/** Menú por módulos (cada módulo se pliega); Inicio y Administración siempre abiertos. */
const grupos: { titulo: string; items: Entrada[]; fijo?: boolean }[] = [
  { titulo: 'Inicio', fijo: true, items: [
    { to: '/', icono: LayoutDashboard, texto: 'Tablero', fin: true },
    { to: '/mis-equipos', icono: UserRound, texto: 'Mis activos' },
    { to: '/preguntar', icono: Sparkles, texto: 'Pregúntale' },
    { to: '/escanear', icono: ScanLine, texto: 'Escanear QR' },
  ] },
  // las de compras, RH y requisiciones se agregan aquí según los permisos de cada quien
  { titulo: 'Formularios y procesos', items: [
    { to: '/solicitudes', icono: Inbox, texto: 'Solicitudes de equipo', alerta: 'solicitudes' },
    { to: '/reportes', icono: Siren, texto: 'Reportes de falla', alerta: 'reportes' },
    { to: '/vales', icono: Camion, texto: 'Vales de salida' },
    { to: '/tickets', icono: Headset, texto: 'Mesa de ayuda' },
  ] },
  { titulo: 'Activos', items: [
    { to: '/activos', icono: Boxes, texto: 'Activos' },
    { to: '/bienes', icono: Landmark, texto: 'Bienes Patrimoniales' },
    { to: '/catalogo', icono: PackageSearch, texto: 'Catálogo' },
    { to: '/almacen-activos', icono: PackageOpen, texto: 'Almacén de activos' },
    { to: '/etiquetas-nfc', icono: Nfc, texto: 'Etiquetas NFC' },
    { to: '/empresas', icono: Building2, texto: 'Empresas' },
    { to: '/mapa', icono: MapaIcono, texto: 'Mapa de obras' },
    { to: '/bitacoras', icono: BookOpenText, texto: 'Bitácoras' },
  ] },
  { titulo: 'Resguardos', items: [
    { to: '/resguardos', icono: ClipboardSignature, texto: 'Resguardos' },
    { to: '/movimientos', icono: History, texto: 'Últimos movimientos' },
    { to: '/prestamos', icono: CalendarClock, texto: 'Préstamos', alerta: 'prestamos' },
    { to: '/reservas', icono: CalendarClock, texto: 'Reservas de equipo' },
    { to: '/confirmaciones', icono: ShieldCheck, texto: 'Confirmaciones' },
    { to: '/traspasos', icono: Repeat, texto: 'Traspasos entre empresas' },
    { to: '/renovacion', icono: Hourglass, texto: 'Renovación de equipo' },
    { to: '/bajas', icono: Archive, texto: 'Bajas de activos' },
  ] },
  { titulo: 'Vehículos y maquinaria', items: [
    { to: '/vehiculos', icono: Car, texto: 'Panel de unidades' },
    { to: '/mantenimiento', icono: Wrench, texto: 'Mantenimiento', alerta: 'mantenimiento' },
    { to: '/confiabilidad', icono: Activity, texto: 'Confiabilidad' },
  ] },
  { titulo: 'Almacén e inventario', items: [
    { to: '/almacen', icono: Warehouse, texto: 'Almacén', alerta: 'almacen' },
    { to: '/inventarios', icono: ClipboardCheck, texto: 'Inventario físico' },
    { to: '/conteo-ciclico', icono: RefreshCcw, texto: 'Conteo cíclico' },
    { to: '/posiciones', icono: Grid3x3, texto: 'Posiciones de almacén' },
  ] },
  { titulo: 'Vigencias y contratos', items: [
    { to: '/vigencias', icono: FileClock, texto: 'Vigencias', alerta: 'vigencias' },
    { to: '/contratos', icono: FileSignature, texto: 'Contratos y pólizas' },
    { to: '/licencias', icono: KeyRound, texto: 'Licencias y cuentas' },
    { to: '/reporte-mensual', icono: BarChart3, texto: 'Reporte mensual' },
  ] },
  { titulo: 'Inmuebles', items: [
    { to: '/inmuebles', icono: Landmark, texto: 'Inmuebles' },
    { to: '/fallas-inmuebles', icono: Wrench, texto: 'Fallas en inmuebles' },
    { to: '/servicios', icono: Receipt, texto: 'Servicios por pagar', alerta: 'servicios' },
    { to: '/boveda', icono: Lock, texto: 'Bóveda' },
  ] },
  { titulo: 'Personal', items: [
    { to: '/empleados', icono: Users, texto: 'Empleados' },
    { to: '/equipos', icono: UsersRound, texto: 'Equipos de trabajo' },
    { to: '/departamentos', icono: Briefcase, texto: 'Departamentos / Áreas' },
    { to: '/puestos', icono: IdCard, texto: 'Puestos' },
    { to: '/sucursales', icono: Factory, texto: 'Sucursales' },
    { to: '/ubicaciones', icono: MapPin, texto: 'Ubicaciones' },
    { to: '/kits', icono: Package, texto: 'Kits por puesto' },
    { to: '/requisitos', icono: IdCard, texto: 'Requisitos para operar' },
  ] },
  { titulo: 'Catálogos', items: [
    { to: '/categorias', icono: Tags, texto: 'Categorías' },
    { to: '/marcas', icono: Tags, texto: 'Marcas y modelos' },
    { to: '/proveedores', icono: Truck, texto: 'Proveedores' },
    { to: '/codigos-falla', icono: ListTree, texto: 'Códigos de falla' },
    { to: '/centros-costo', icono: Hash, texto: 'Centros de costo' },
  ] },
]

const VEH_EXTRA = ['/checklist-vehicular', '/combustible', '/costo-vehiculos', '/documentos-vehiculos', '/carga-documentos', '/multas', '/viajes', '/huella-carbono']
const enGrupo = (g: { titulo: string; items: Entrada[] }, path: string) => g.items.some(i => i.to !== '/' && path.startsWith(i.to)) || (g.titulo === 'Vehículos y maquinaria' && VEH_EXTRA.some(r => path.startsWith(r)))
const leer = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* sin almacenamiento */ } }

/** Estado de la conexión y capturas guardadas en el equipo. */
function Conexion() {
  const [enLinea, setEnLinea] = useState(navigator.onLine !== false)
  const [n, setN] = useState(pendientes().length)
  const [mandando, setMandando] = useState(false)
  useEffect(() => {
    const f = () => { setEnLinea(navigator.onLine !== false); setN(pendientes().length); setMandando(estaMandando()) }
    window.addEventListener('online', f); window.addEventListener('offline', f)
    const quitar = escuchar(f)
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); quitar() }
  }, [])
  if (!enLinea) return (
    <span className="flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-medium text-amber-800" title="Puedes seguir consultando lo último que se cargó; los conteos y entregas se guardan y se mandan al volver la señal.">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />Sin señal{n ? ` · ${n} por mandar` : ''}
    </span>
  )
  if (n) return (
    <button onClick={() => sincronizar()} className="flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-medium text-sky-700">
      <span className={`h-1.5 w-1.5 rounded-full bg-sky-400 ${mandando ? 'animate-pulso' : ''}`} />{mandando ? 'Mandando…' : `${n} por mandar`}
    </button>
  )
  return (
    <span className="hidden items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-700 xl:flex">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulso" />En línea
    </span>
  )
}

function Instalar({ mini }: { mini: boolean }) {
  const [listo, setListo] = useState(() => !!(window as unknown as { __instalar?: Event }).__instalar)
  useEffect(() => { const f = () => setListo(true); window.addEventListener('gfm-instalable', f); return () => window.removeEventListener('gfm-instalable', f) }, [])
  if (!listo) return null
  return (
    <button title="Instalar la app en este equipo" onClick={async () => { const e = (window as unknown as { __instalar?: { prompt: () => Promise<void> } }).__instalar; await e?.prompt(); setListo(false) }}
      className="mb-1 flex w-full items-center justify-center gap-2 rounded-lg border border-marca/40 bg-marca/10 px-2 py-2 text-xs font-medium text-marca hover:bg-marca/20"><Download size={15} />{!mini && 'Instalar app'}</button>
  )
}

type Notis = { oc_por_autorizar: number; comp_por_revisar: number; sol_pendientes: number; propuestas: number; rh_por_registrar?: number; req_pendientes?: number; decisiones_error: number; km_pendiente?: number; bajas_con_equipo?: number; docs_vehiculos?: number; mis_docs?: number; multas_pendientes?: number }
/** Campana con lo que espera una decisión tuya (órdenes de compra, comprobaciones, solicitudes de recurso y propuestas de alta). */
function Campana() {
  const loc = useLocation()
  const [n, setN] = useState<Notis | null>(null)
  const [abierta, setAbierta] = useState(false)
  useEffect(() => {
    const leer = () => supabase.rpc('mis_notificaciones').then(({ data }) => { if (data) setN(data as Notis) }, () => {})
    void leer(); const t = window.setInterval(leer, 120_000)
    return () => window.clearInterval(t)
  }, [loc.pathname])
  useEffect(() => { setAbierta(false) }, [loc.pathname])
  if (!n) return null
  const items = [
    { k: n.req_pendientes ?? 0, t: 'requisiciones pendientes', to: '/requisiciones' },
    { k: n.oc_por_autorizar, t: 'órdenes de compra por autorizar', to: '/compras?v=oc' },
    { k: n.comp_por_revisar, t: 'comprobaciones por revisar', to: '/compras?v=comp' },
    { k: n.sol_pendientes, t: 'solicitudes de recurso pendientes', to: '/compras?v=sol' },
    { k: n.propuestas, t: 'compras con equipo para dar de alta', to: '/compras?v=alta' },
    { k: n.rh_por_registrar ?? 0, t: 'incidencias de RH por registrar', to: '/incidencias' },
    { k: n.decisiones_error, t: 'decisiones que no llegaron a la app', to: '/compras' },
    { k: n.bajas_con_equipo ?? 0, t: 'ex-empleados con equipo por recibir', to: '/bajas-con-equipo' },
    { k: n.km_pendiente ?? 0, t: 'vehículo(s) tuyo(s) sin kilometraje esta semana', to: '/mis-equipos?km=1' },
    { k: n.mis_docs ?? 0, t: 'documento(s) de tu vehículo por vencer', to: '/mis-equipos' },
    { k: n.multas_pendientes ?? 0, t: 'multa(s) o siniestro(s) pendientes', to: '/multas' },
    { k: n.docs_vehiculos ?? 0, t: 'vehículo(s) con documentos por registrar (póliza, revista…)', to: '/documentos-vehiculos' },
  ].filter(x => x.k > 0)
  const total = items.reduce((s, x) => s + x.k, 0)
  return (
    <div className="relative">
      <button onClick={() => setAbierta(a => !a)} title="Pendientes por decidir" aria-label={`Pendientes por decidir: ${total}`}
        className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-stone-300 text-stone-500 transition hover:border-marca/60 hover:text-tinta">
        <Bell size={16} />{total > 0 && <span className="absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[10px] font-bold leading-[18px] text-[#fff]">{total > 99 ? '99+' : total}</span>}
      </button>
      {abierta && (
        <div className="absolute right-0 top-12 z-50 w-72 rounded-xl border border-stone-200 bg-panel p-2 shadow-xl">
          <p className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[.16em] text-stone-400">Por decidir</p>
          {items.length === 0 ? <p className="px-2 py-3 text-sm text-stone-500">Nada pendiente.</p> : items.map(x => (
            <Link key={x.to + x.t} to={x.to} className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-stone-100">
              <span className="cifra min-w-[28px] rounded-md bg-marca/15 px-1.5 text-center font-semibold text-tinta">{x.k}</span><span className="min-w-0">{x.t}</span></Link>))}
        </div>
      )}
    </div>
  )
}

/** En el celular: ofrece activar los avisos (autorizaciones, km del vehículo, bajas…). Si ya dio permiso, renueva la suscripción en silencio. */
function OfrecerAvisos() {
  const [ver, setVer] = useState<'pedir' | 'ios' | null>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (!esMovil()) return
    let no = false; try { no = localStorage.getItem('gfm.avisos.no') === '1' } catch { /* sin almacenamiento */ }
    if (soportaPush() && permisoPush() === 'granted') { void refrescarPush(); return }
    if (no) return
    if (soportaPush() && permisoPush() === 'default') setVer('pedir')
    else if (esIOS() && !instalada()) setVer('ios')
  }, [])
  if (!ver) return null
  const cerrar = () => { try { localStorage.setItem('gfm.avisos.no', '1') } catch { /* sin almacenamiento */ } setVer(null) }
  async function activar() { setMsg(''); try { const ok = await activarPush(); if (ok) setVer(null); else setMsg('No diste permiso. Lo puedes activar en los ajustes del navegador.') } catch (e) { setMsg((e as Error).message) } }
  return (
    <div className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-marca/40 bg-marca/10 p-3 text-sm">
      <Bell size={18} className="shrink-0 text-marca" />
      <span className="min-w-0 flex-1">{ver === 'pedir' ? 'Recibe un aviso en este celular solo cuando llegue una solicitud nueva para ti (requisiciones, compras, comprobaciones, RH).' : 'Para recibir avisos en iPhone, agrega la app a tu pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde ahí.'}{msg && <span className="block text-xs text-red-600">{msg}</span>}</span>
      {ver === 'pedir' && <button className="btn-primario !py-1.5 text-xs" onClick={activar}>Activar avisos</button>}
      <button className="btn-sec !py-1.5 text-xs" onClick={cerrar}>Ahora no</button>
    </div>
  )
}

/** En el teléfono, después de entrar con contraseña, ofrece una vez entrar la próxima vez con la cara o la huella. */
function OfrecerCara() {
  const [ver, setVer] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { if (esMovil() && ofrecerCara()) void hayBiometria().then(setVer) }, [])
  if (!ver) return null
  async function activar() { setMsg(''); try { await activarCara(); setVer(false) } catch (e) { setMsg((e as Error).message) } }
  return (
    <div className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-marca/40 bg-marca/10 p-3 text-sm">
      <ScanFace size={22} className="shrink-0 text-marca" />
      <span className="min-w-0 flex-1"><b>¿Entrar con tu cara la próxima vez?</b><span className="block text-xs text-stone-600">{msg || 'Usa Face ID o tu huella en lugar de la contraseña. Tu cara nunca sale del teléfono.'}</span></span>
      <span className="flex gap-2"><button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => { noOfrecerCara(); setVer(false) }}>Ahora no</button><button className="btn-primario !px-3 !py-1.5 text-xs" onClick={activar}>Activar</button></span>
    </div>
  )
}

function Reloj() {
  const [ahora, setAhora] = useState(new Date())
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 30_000); return () => clearInterval(t) }, [])
  return (
    <span className="hidden text-right leading-tight md:block">
      <span className="cifra block text-sm text-tinta">{ahora.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
      <span className="block text-[10px] uppercase tracking-wider text-stone-400">{ahora.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
    </span>
  )
}

/** Reflejo que sigue al cursor en cualquier tarjeta .viva */
function useReflejo() {
  useEffect(() => {
    const f = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('.viva') as HTMLElement | null
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    document.addEventListener('pointermove', f, { passive: true })
    return () => document.removeEventListener('pointermove', f)
  }, [])
}

function SinAcceso() {
  return (
    <div className="tarjeta mx-auto max-w-md p-8 text-center">
      <ShieldAlert size={32} className="mx-auto mb-3 text-marca" />
      <h1 className="text-lg font-semibold">Tu área no tiene acceso a esta sección</h1>
      <p className="mt-1 text-sm text-stone-500">Si la necesitas, pídele al Departamento de TICS que te la habilite.</p>
      <Link to="/" className="btn-sec mt-4 inline-flex">Ir al inicio</Link>
    </div>
  )
}

export default function Layout() {
  const { esAdmin, esSuper, puedeEditar, salir, compras, puedeVer, modulos, puedeBoveda } = useAuth()
  const verCompras = puedeEditar || compras('oc_ver') || compras('oc_autorizar') || compras('comp_ver') || compras('comp_autorizar')
  const verRH = compras('rh_ver') || compras('rh_registrar')
  const verReq = compras('req_ver') || compras('req_autorizar')
  const salirRef = useRef(salir); salirRef.current = salir
  // Por seguridad: sin usar el sistema 30 minutos se cierra la sesión (salvo con un viaje GPS en curso)
  useEffect(() => {
    let ultimo = Date.now()
    const toque = () => { ultimo = Date.now() }
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']
    evs.forEach(e => window.addEventListener(e, toque, { passive: true }))
    const t = window.setInterval(() => {
      if (Date.now() - ultimo > 30 * 60_000 && !rastreador.estado.viajeId) {
        try { sessionStorage.setItem('gfm.salida', 'inactividad') } catch { /* sin almacenamiento */ }
        void salirRef.current()
      }
    }, 60_000)
    return () => { window.clearInterval(t); evs.forEach(e => window.removeEventListener(e, toque)) }
  }, [])
  const [abierto, setAbierto] = useState(false)
  const [compacto, setCompacto] = useState(() => leer('gfm.menu') === 'compacto')
  const [buscar, setBuscar] = useState(false)
  const loc = useLocation()
  useReflejo()
  // Al regresar (atrás), la pantalla vuelve a la misma altura donde estaba; al entrar a una nueva, empieza arriba.
  const mainRef = useRef<HTMLElement>(null)
  const tipoNav = useNavigationType()
  const alturas = useRef(new Map<string, number>())
  const clavePrev = useRef(loc.key)
  useEffect(() => {
    const m = mainRef.current
    if (!m) return
    clavePrev.current = loc.key
    const y = tipoNav === 'POP' ? alturas.current.get(loc.key) ?? 0 : 0
    if (!y) { m.scrollTop = 0; return }
    let n = 0
    const t = setInterval(() => { n++; if (m.scrollHeight - m.clientHeight >= y || n > 25) { m.scrollTop = y; clearInterval(t) } }, 80)
    return () => clearInterval(t)
  }, [loc.key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = mainRef.current
    if (!m) return
    // se anota la altura justo al tocar algo (antes de cambiar de pantalla)
    const anotar = () => alturas.current.set(clavePrev.current, m.scrollTop)
    m.addEventListener('pointerdown', anotar, true); m.addEventListener('keydown', anotar, true)
    return () => { m.removeEventListener('pointerdown', anotar, true); m.removeEventListener('keydown', anotar, true) }
  }, [])
  const versionNueva = useVersionNueva()
  const { n: fresco, refrescar } = useRefresco()
  const [girando, setGirando] = useState(false)
  const [alertas, setAlertas] = useState({ prestamos: 0, reportes: 0, vigencias: 0, mantenimiento: 0, solicitudes: 0, almacen: 0, servicios: 0 })
  useEffect(() => {
    const hoy = new Date(); const iso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
    Promise.all([
      supabase.from('v_prestamos').select('activo_id').lt('fecha_devolucion', iso),
      supabase.from('reportes').select('id').eq('estatus', 'abierto'),
      supabase.from('v_vigencias').select('id').lt('fecha_vencimiento', iso),
      supabase.from('v_mantenimiento').select('plan_id').eq('estado', 'vencido'),
      supabase.from('inmueble_pagos').select('id').eq('pagado', false).lt('fecha_limite', iso),
      avisosAlmacen(),
    ]).then(([p, r, v, m, sv, a]) => setAlertas({ prestamos: p.data?.length ?? 0, reportes: r.data?.length ?? 0, vigencias: v.data?.length ?? 0, mantenimiento: m.data?.length ?? 0, solicitudes: a.pendientes, almacen: a.bajo, servicios: sv.data?.length ?? 0 }))
  }, [loc.pathname])

  const todos = useMemo(() => ([...grupos.map(g => g.titulo !== 'Formularios y procesos' ? g : { ...g, items: [...g.items, ...(verReq ? [{ to: '/requisiciones', icono: ClipboardList, texto: 'Requisiciones' }] : []), ...(verCompras ? [{ to: '/compras', icono: ShoppingCart, texto: 'Órdenes de compra' }] : []), ...(verRH ? [{ to: '/incidencias', icono: CalendarOff, texto: 'Incidencias de RH' }] : [])] as Entrada[] }), ...(puedeEditar ? [{ titulo: 'Administración', items: [
    { to: '/actividades', icono: CalendarCheck, texto: 'Actividades' },
    { to: '/indicadores', icono: BarChart3, texto: 'Indicadores' },
    ...(esAdmin ? [{ to: '/usuarios', icono: UserCog, texto: 'Usuarios' }, { to: '/avisos', icono: MailCheck, texto: 'Avisos por correo' }] : []),
    ...(esSuper ? [{ to: '/admin', icono: ShieldAlert, texto: 'Panel de administrador' }] : []),
  ], fijo: true }] : [])] as { titulo: string; items: Entrada[]; fijo?: boolean }[]).map(g => ({ ...g, items: g.items.filter(i => puedeVer(i.to) && (i.to !== '/boveda' || puedeBoveda)) })).filter(g => g.items.length),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [puedeEditar, esAdmin, esSuper, verCompras, verRH, verReq, modulos, puedeBoveda])
  const destinos = useMemo<Destino[]>(() => [
    ...todos.flatMap(g => g.items.map(i => ({ to: i.to, texto: i.texto, icono: i.icono, grupo: g.titulo }))),
    ...([['/checklist-vehicular', 'Checklist vehicular'], ['/combustible', 'Combustible'], ['/costo-vehiculos', 'Costo por vehículo'], ['/documentos-vehiculos', 'Expediente de vehículos'], ['/multas', 'Multas y siniestros'], ['/viajes', 'Bitácora de viajes'], ['/huella-carbono', 'Huella de carbono']] as const).map(([to, texto]) => ({ to, texto, icono: Car, grupo: 'Vehículos y maquinaria' })),
    { to: '/alta', texto: 'Alta de activos', icono: PackagePlus, grupo: 'Acción' },
    { to: '/alta/inteligente', texto: 'Alta inteligente (factura o foto)', icono: Sparkles, grupo: 'Acción' },
    { to: '/resguardos/nuevo', texto: 'Nuevo resguardo', icono: ClipboardSignature, grupo: 'Acción' },
    { to: '/etiquetas', texto: 'Imprimir etiquetas QR', icono: Tags, grupo: 'Acción' },
    { to: '/etiquetas-nfc', texto: 'Ligar stickers NFC', icono: Nfc, grupo: 'Acción' },
    { to: '/inventarios', texto: 'Nuevo conteo de inventario', icono: ClipboardCheck, grupo: 'Acción' },
    { to: '/solicitudes', texto: 'Pedir equipo o material', icono: Inbox, grupo: 'Acción' },
    { to: '/perfil', texto: 'Mi perfil', icono: UserRound, grupo: 'Cuenta' },
    { to: '/cambiar-contrasena', texto: 'Cambiar contraseña', icono: KeyRound, grupo: 'Cuenta' },
  ].filter(d => puedeVer(d.to)), [todos]) // eslint-disable-line react-hooks/exhaustive-deps
  const actual = destinos.find(d => d.to !== '/' && loc.pathname.startsWith(d.to)) ?? destinos[0]
  // Flecha para regresar en cualquier pantalla interna (fichas, detalles, formularios): vuelve a la anterior o, si se entró directo, a la sección madre.
  const navegar = useNavigate()
  const enRaiz = loc.pathname === '/' || grupos.some(g => g.items.some(i => i.to === loc.pathname))
  const regresar = () => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) { navegar(-1); return }
    const p = loc.pathname.split('/').filter(Boolean); p.pop(); navegar('/' + p.join('/'))
  }

  // Migas de pan: la ruta que fuiste siguiendo (Activos / Kevin López / Monitor Dell…). Cada una regresa a esa pantalla tal como estaba.
  type Miga = { key: string; path: string; t: string; raiz: boolean }
  const [migas, setMigas] = useState<Miga[]>(() => { try { return JSON.parse(sessionStorage.getItem('gfm.migas') ?? '[]') as Miga[] } catch { return [] } })
  useEffect(() => { try { sessionStorage.setItem('gfm.migas', JSON.stringify(migas)) } catch { /* sin almacenamiento */ } }, [migas])
  useEffect(() => {
    const path = loc.pathname + loc.search
    const menu = grupos.flatMap(g => g.items).find(i => i.to === loc.pathname)
    const nueva: Miga = { key: loc.key, path, t: menu?.texto ?? '', raiz: enRaiz }
    setMigas(prev => {
      const i = prev.findIndex(m => m.key === loc.key)
      if (i >= 0) return prev.slice(0, i + 1)
      if (tipoNav === 'REPLACE' && prev.length) return [...prev.slice(0, -1), { ...prev[prev.length - 1], key: loc.key, path }]
      if (enRaiz) return [nueva]
      return [...prev, nueva].slice(-6)
    })
    if (menu) return
    // el nombre de la pantalla sale de su título (h1) cuando termina de cargar
    let n = 0
    const iv = setInterval(() => {
      n++
      const h = mainRef.current?.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim()
      if (h) setMigas(prev => prev.map(m => m.key === loc.key ? { ...m, t: h.length > 48 ? h.slice(0, 47) + '…' : h } : m))
      if (n > 15) clearInterval(iv)
    }, 250)
    return () => clearInterval(iv)
  }, [loc.key]) // eslint-disable-line react-hooks/exhaustive-deps
  const irMiga = (j: number) => { const d = j - (migas.length - 1); if (d) navegar(d) }

  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setBuscar(b => !b) } }
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f)
  }, [])
  useEffect(() => { setAbierto(false) }, [loc.pathname])
  useEffect(() => { if (actual && actual.to !== '/' && loc.pathname === actual.to) registrarReciente(actual.to, actual.texto, actual.grupo ?? '') }, [loc.pathname, actual])

  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set((leer('gfm.menu.abiertos') ?? '').split('|').filter(Boolean)))
  const plegar = (t: string) => setAbiertos(a => { const n = new Set(a); if (n.has(t)) n.delete(t); else n.add(t); guardar('gfm.menu.abiertos', [...n].join('|')); return n })
  // el módulo de la pantalla actual queda abierto
  useEffect(() => { const g = todos.find(x => !x.fijo && enGrupo(x, loc.pathname)); if (g && !abiertos.has(g.titulo)) setAbiertos(a => { const n = new Set(a); n.add(g.titulo); guardar('gfm.menu.abiertos', [...n].join('|')); return n }) }, [loc.pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  const alternar = () => setCompacto(c => { guardar('gfm.menu', c ? 'amplio' : 'compacto'); return !c })

  const nav = (mini: boolean) => (
    <nav className="flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-3 py-2">
      {todos.map(g => { const abierto = mini || g.fijo || abiertos.has(g.titulo) || enGrupo(g, loc.pathname); const avisos = g.items.reduce((t, i) => t + (i.alerta ? alertas[i.alerta] : 0), 0); return (
        <div key={g.titulo}>
          {mini ? <div className="mx-auto mb-2 h-px w-6 bg-stone-300" /> : g.fijo ? <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[.16em] text-stone-400">{g.titulo}</p>
            : <button type="button" onClick={() => plegar(g.titulo)} aria-expanded={abierto} className="group/mod mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-1 text-left text-[10px] font-semibold uppercase tracking-[.08em] text-stone-400 hover:bg-stone-100 hover:text-tinta">
                <span className="min-w-0 flex-1 truncate">{g.titulo}</span>
                {!abierto && avisos > 0 && <span className="rounded-full bg-red-500/90 px-1.5 text-[10px] font-bold leading-4 tracking-normal text-[#fff]">{avisos}</span>}
                <ChevronDown size={13} className={`shrink-0 transition ${abierto ? '' : '-rotate-90'}`} />
              </button>}
          {abierto && <div className="space-y-0.5">
            {g.items.map(i => (
              <NavLink key={i.to} to={i.to} end={i.fin} title={mini ? i.texto : undefined}
                className={({ isActive }) => `group relative flex items-center gap-3 rounded-xl py-2 text-sm transition ${mini ? 'justify-center px-0' : 'px-3'} ${isActive ? 'bg-gradient-to-r from-marca/20 to-marca/0 text-tinta' : 'text-stone-500 hover:bg-stone-100 hover:text-tinta'}`}>
                {({ isActive }) => <>
                  {isActive && <span className="absolute -left-3 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-marca shadow-[0_0_14px_2px_rgb(226_166_75/.7)]" />}
                  <i.icono size={18} className={`shrink-0 transition ${isActive ? 'text-marca drop-shadow-[0_0_6px_rgb(226_166_75/.8)]' : 'group-hover:text-marca'}`} />
                  {!mini && <span className="truncate">{i.texto}</span>}
                  {i.alerta && alertas[i.alerta] > 0 && (mini
                    ? <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
                    : <span className="ml-auto rounded-full bg-red-500/90 px-1.5 text-[10px] font-bold leading-4 text-[#fff]">{alertas[i.alerta]}</span>)}
                </>}
              </NavLink>
            ))}
          </div>}
        </div>) })}
    </nav>
  )

  const pie = (mini: boolean) => (
    <div className="border-t border-stone-200 p-3">
      <Instalar mini={mini} />
      <MenuPerfil mini={mini} />
    </div>
  )

  const movil = [
    { to: '/', icono: LayoutDashboard, texto: 'Tablero', fin: true },
    puedeVer('/empresas') ? { to: '/empresas', icono: Building2, texto: 'Empresas' } : { to: '/mis-equipos', icono: UserRound, texto: 'Mis activos' },
    { to: '/escanear', icono: ScanLine, texto: 'Escanear', centro: true },
    puedeVer('/resguardos') ? { to: '/resguardos', icono: ClipboardSignature, texto: 'Resguardos' } : { to: '/solicitudes', icono: Inbox, texto: 'Pedir' },
  ]

  return (
    <div className="flex h-full">
      {/* Menú lateral escritorio */}
      <aside className={`no-print relative hidden shrink-0 flex-col border-r border-stone-200 bg-barra/80 backdrop-blur-xl transition-[width] duration-300 lg:flex ${compacto ? 'w-[76px]' : 'w-64'}`}>
        <div className={`flex h-20 items-center ${compacto ? 'justify-center' : 'px-6'}`}>
          {compacto ? <MonogramaFirme className="h-8 w-auto text-tinta" /> : <LogoFirme className="h-9 w-auto text-tinta" />}
        </div>
        {!compacto && <p className="-mt-3 mb-3 px-6 text-[10px] font-medium uppercase tracking-[.22em] text-marca">Control de activos</p>}
        {nav(compacto)}
        {pie(compacto)}
        <button onClick={alternar} aria-label={compacto ? 'Expandir menú' : 'Compactar menú'}
          className="absolute -right-3 top-24 grid h-6 w-6 place-items-center rounded-full border border-stone-300 bg-panel text-stone-500 transition hover:border-marca hover:text-marca">
          {compacto ? <PanelLeftOpen size={13} /> : <PanelLeftClose size={13} />}
        </button>
      </aside>

      {/* Menú deslizable en móvil */}
      <div className={`no-print fixed inset-0 z-50 lg:hidden ${abierto ? '' : 'pointer-events-none'}`}>
        <div className={`absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity ${abierto ? 'opacity-100' : 'opacity-0'}`} onClick={() => setAbierto(false)} />
        <aside className={`relative flex h-full w-72 flex-col border-r border-stone-200 bg-barra transition-transform duration-300 ${abierto ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex h-20 items-center justify-between px-6">
            <LogoFirme className="h-8 w-auto text-tinta" />
            <button className="text-stone-500" onClick={() => setAbierto(false)} aria-label="Cerrar menú"><X size={20} /></button>
          </div>
          {nav(false)}{pie(false)}
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-stone-200 bg-fondo/70 px-4 backdrop-blur-xl sm:px-6">
          <button className="lg:hidden" onClick={() => setAbierto(true)} aria-label="Abrir menú"><Menu size={22} /></button>
          <MonogramaFirme className="h-6 w-auto text-tinta lg:hidden" />
          {!enRaiz && <button onClick={regresar} title="Regresar a la pantalla anterior" aria-label="Regresar"
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-stone-300 px-2.5 text-sm text-stone-600 transition hover:border-marca/60 hover:text-tinta"><ArrowLeft size={16} /><span className="hidden md:inline">Regresar</span></button>}
          <div className="hidden min-w-0 flex-1 items-center gap-2 text-sm sm:flex">
            {migas.length < 3 && <span className="shrink-0 text-stone-400">{actual.grupo}</span>}
            {(!migas.length || !migas[0].raiz) && <><span className="text-stone-300">/</span><Link to={actual.to} className="shrink-0 text-stone-500 hover:text-marca">{actual.texto}</Link></>}
            {migas.map((m, j) => {
              const ultima = j === migas.length - 1
              if (migas.length > 4 && j > 0 && j < migas.length - 2) return j === 1 ? <span key="mas" className="flex items-center gap-2"><span className="text-stone-300">/</span><button onClick={() => irMiga(migas.length - 3)} title="Pantallas anteriores" className="text-stone-500 hover:text-marca">…</button></span> : null
              return <span key={m.key} className={`flex items-center gap-2 ${j === 0 && !ultima ? 'shrink-0' : 'min-w-0'}`}>{(j > 0 || migas.length < 3 || !migas[0].raiz) && <span className="text-stone-300">/</span>}
                {!ultima
                  ? <button onClick={() => irMiga(j)} title={`Ir a ${m.t}`} className={`truncate text-stone-500 hover:text-marca ${j === 0 ? 'shrink-0' : 'max-w-[11rem]'}`}>{m.t || '…'}</button>
                  : <span className="truncate font-medium">{m.t || actual.texto}</span>}
              </span>
            })}
          </div>
          <button onClick={() => setBuscar(true)}
            className="ml-auto flex h-10 min-w-0 shrink-0 items-center gap-2 rounded-xl border border-stone-300 bg-stone-50 px-3 text-sm text-stone-400 transition hover:border-marca/60 hover:text-tinta sm:w-56 xl:w-80">
            <Search size={16} className="shrink-0 text-marca" />
            <span className="hidden truncate sm:inline">Buscar activo, empleado…</span>
            <kbd className="ml-auto hidden rounded-md border border-stone-300 px-1.5 font-mono text-[10px] sm:inline">Ctrl K</kbd>
          </button>
          <button onClick={() => { refrescar(); setGirando(true); setTimeout(() => setGirando(false), 700) }} title="Actualizar datos" aria-label="Actualizar datos"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-stone-300 text-stone-500 transition hover:border-marca/60 hover:text-tinta"><RotateCw size={16} className={girando ? 'animate-spin' : ''} /></button>
          <Campana />
          <Conexion />
          <Reloj />
        </header>
        {versionNueva && <button onClick={() => location.reload()} className="no-print flex items-center justify-center gap-2 bg-marca px-4 py-1.5 text-sm font-medium text-[#120D04]"><RotateCw size={14} />Hay una versión nueva del sistema · toca aquí para actualizar</button>}

        <main ref={mainRef} className="flex-1 overflow-y-auto pb-24 lg:pb-0">
          <div key={loc.pathname} className="mx-auto max-w-7xl animate-entrar p-4 sm:p-6 lg:p-8"><SugerenciaInstalar /><OfrecerCara /><OfrecerAvisos />{loc.pathname !== '/viajes' && <ViajeActivo />}<ErrorBoundary key={loc.pathname + ':' + fresco}>{puedeVer(loc.pathname) ? <Outlet /> : <SinAcceso />}</ErrorBoundary><PieLegal className="mt-12 pb-24 lg:pb-2" /></div>
        </main>

        {/* Barra inferior en móvil con botón central de escaneo */}
        <nav className="no-print fixed inset-x-3 bottom-3 z-40 grid grid-cols-5 items-end rounded-2xl border border-stone-300 bg-panel/90 px-2 pb-[calc(.5rem+env(safe-area-inset-bottom,0px))] pt-2 backdrop-blur-xl lg:hidden">
          {movil.map(m => (
            <NavLink key={m.to} to={m.to} end={m.fin} className={({ isActive }) => `flex flex-col items-center gap-1 text-[10px] ${isActive ? 'text-marca' : 'text-stone-500'}`}>
              {m.centro
                ? <span className="-mt-7 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-b from-[#EBB866] to-[#CF9336] text-[#120D04] shadow-[0_8px_30px_-6px_rgb(226_166_75/.8)] ring-4 ring-fondo"><m.icono size={24} /></span>
                : <m.icono size={20} />}
              {m.texto}
            </NavLink>
          ))}
          <button onClick={() => setBuscar(true)} className="flex flex-col items-center gap-1 text-[10px] text-stone-500"><Search size={20} />Buscar</button>
        </nav>
      </div>

      <Comandos abierto={buscar} onCerrar={() => setBuscar(false)} destinos={destinos} />
      {!loc.pathname.startsWith('/preguntar') && !loc.pathname.startsWith('/alta') && <AsistenteFlotante />}
    </div>
  )
}

/** Avatar con menú: ver perfil, tema, contraseña, administración (solo el administrador principal) y salir. */
export function MenuPerfil({ mini }: { mini: boolean }) {
  const { perfil, esSuper, salir } = useAuth()
  const [abierto, setAbierto] = useState(false)
  const [tema, setTema] = useState<Tema>(temaActual())
  const caja = useRef<HTMLDivElement>(null)
  const loc = useLocation()
  useEffect(() => { setAbierto(false) }, [loc.pathname])
  useEffect(() => {
    if (!abierto) return
    const f = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false) }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false) }
    document.addEventListener('mousedown', f); document.addEventListener('keydown', k)
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k) }
  }, [abierto])
  async function cambiarTema() {
    const t: Tema = tema === 'claro' ? 'oscuro' : 'claro'
    aplicarTema(t); setTema(t)
    if (perfil) await supabase.from('perfiles').update({ preferencias: { ...(perfil.preferencias ?? {}), tema: t } }).eq('id', perfil.id)
  }
  const iniciales = (perfil?.nombre ?? '?').split(' ').filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase()
  const foto = fotoPerfil(perfil)
  const item = 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-stone-600 hover:bg-stone-100 hover:text-tinta'
  return (
    <div ref={caja} className="relative">
      <button onClick={() => setAbierto(a => !a)} aria-expanded={abierto} aria-haspopup="menu" title={mini ? perfil?.nombre : undefined}
        className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-stone-100 ${mini ? 'justify-center' : ''} ${abierto ? 'bg-stone-100' : ''}`}>
        <Avatar foto={foto} iniciales={iniciales} />
        {!mini && <>
          <div className="min-w-0 flex-1 leading-tight"><p className="truncate text-sm">{perfil?.nombre}</p><p className="truncate text-[11px] text-marca">{perfil?.es_super ? 'Administrador principal' : perfil && ROLES[perfil.rol]}</p></div>
          <ChevronUp size={15} className={`shrink-0 text-stone-400 transition ${abierto ? '' : 'rotate-180'}`} />
        </>}
      </button>
      {abierto && (
        <div role="menu" className={`absolute bottom-full z-50 mb-2 w-64 rounded-2xl border border-stone-300 bg-panel p-1.5 shadow-2xl ${mini ? 'left-0' : 'inset-x-0 w-auto'}`}>
          <div className="mb-1 flex items-center gap-3 border-b border-stone-200 px-3 pb-3 pt-2">
            <Avatar foto={foto} iniciales={iniciales} grande />
            <div className="min-w-0 leading-tight"><p className="truncate text-sm font-medium">{perfil?.nombre}</p><p className="truncate font-mono text-[10px] text-stone-500">{perfil?.usuario || perfil?.email}</p></div>
          </div>
          <Link role="menuitem" to="/perfil" className={item}><UserRound size={15} />Ver mi perfil</Link>
          <button role="menuitem" onClick={cambiarTema} className={item}>{tema === 'claro' ? <Moon size={15} /> : <Sun size={15} />}{tema === 'claro' ? 'Modo oscuro' : 'Modo claro'}</button>
          <Link role="menuitem" to="/cambiar-contrasena" className={item}><KeyRound size={15} />Cambiar contraseña</Link>
          <Link role="menuitem" to="/bitacoras" className={item}><BookOpenText size={15} />Bitácoras</Link>
          {esSuper && <Link role="menuitem" to="/admin" className={`${item} !text-marca`}><ShieldAlert size={15} />Administración</Link>}
          <div className="my-1 h-px bg-stone-200" />
          <button role="menuitem" onClick={salir} className={`${item} hover:!bg-red-50 hover:!text-red-700`}><LogOut size={15} />Cerrar sesión</button>
        </div>
      )}
    </div>
  )
}

export function Avatar({ foto, iniciales, grande }: { foto: string | null; iniciales: string; grande?: boolean }) {
  const t = grande ? 'h-11 w-11 text-sm' : 'h-9 w-9 text-xs'
  return (
    <span className={`relative grid aspect-square shrink-0 place-items-center rounded-full bg-gradient-to-br from-marca to-[#9C6B24] font-bold text-[#120D04] ${t}`}>
      {foto ? <img src={foto} alt="" className="absolute inset-0 h-full w-full rounded-full object-cover" /> : iniciales}
      {!grande && <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-barra bg-emerald-400" />}
    </span>
  )
}

/** Si este teléfono tiene un viaje en curso, sigue rastreándolo en cualquier pantalla y lo recuerda con una franja. */
function ViajeActivo() {
  const [e, setE] = useState(rastreador.estado)
  useEffect(() => rastreador.escuchar(setE), [])
  useEffect(() => { if (rastreador.estado.viajeId) rastreador.iniciar(rastreador.estado.viajeId, rastreador.estado.km, rastreador.estado.puntos) }, [])
  if (!e.viajeId) return null
  return (
    <Link to="/viajes" className="no-print mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-300/50 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
      <span className="flex items-center gap-2"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Viaje en curso · {e.km.toLocaleString('es-MX', { maximumFractionDigits: 1 })} km por GPS</span>
      <span className="text-xs font-medium">Ver o terminar</span>
    </Link>
  )
}
