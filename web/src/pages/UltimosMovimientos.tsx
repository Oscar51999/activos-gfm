import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, PenLine, Printer, ArrowRight, MapPin, User, FileSignature, Clock } from 'lucide-react'
import { supabase, mensajeError, type TipoMov } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { nombreEmpleado } from '../lib/hooks'
import { Encabezado, Cargando, Vacio, Aviso } from '../components/ui'
import { Firmas } from '../components/Firmas'
import { TipoBadge } from './Movimientos'

type Mov = { id: string; folio: string; tipo: TipoMov; fecha: string; empresa: string; a_empleado: string | null; a_ubicacion: string | null; recibe_nombre: string | null
  num_activos: number; firma_recibe_ok: boolean; firma_entrega_ok: boolean; firmado_ambas: boolean; cancelado: boolean; capturo: string | null }
type General = { id: string; folio: string; created_at: string; empleado_id: string; activos: { codigo: string }[]; firma_recibe: string | null; firma_entrega: string | null; documento: string | null; empleados: { nombres: string; apellidos: string | null } | null }
type Item = { k: 'mov'; fecha: string; m: Mov; codigos: string[] } | { k: 'rg'; fecha: string; g: General }

const FILTROS = [['todos', 'Todos'], ['firmar', 'Por firmar'], ['asignacion', 'Asignaciones'], ['traspaso', 'Traspasos'], ['devolucion', 'Devoluciones'], ['general', 'Resguardos generales']] as const
const dia = (d: string) => {
  const f = new Date(d), h = new Date(); h.setHours(0, 0, 0, 0)
  const x = new Date(f); x.setHours(0, 0, 0, 0)
  const n = Math.round((h.getTime() - x.getTime()) / 864e5)
  return n === 0 ? 'Hoy' : n === 1 ? 'Ayer' : f.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
}
const hora = (d: string) => new Date(d).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })

/** Lo más reciente de resguardos: asignaciones, traspasos, devoluciones y resguardos generales, con acceso directo a firmar e imprimir. */
export default function UltimosMovimientos() {
  const { puedeResguardar } = useAuth()
  const [items, setItems] = useState<Item[] | null>(null)
  const [filtro, setFiltro] = useState<string>(() => { try { return localStorage.getItem('ultimos-filtro') ?? 'todos' } catch { return 'todos' } })
  const [error, setError] = useState('')

  useEffect(() => {
    (async () => {
      const [rm, rg] = await Promise.all([
        supabase.from('v_movimientos').select('id,folio,tipo,fecha,empresa,a_empleado,a_ubicacion,recibe_nombre,num_activos,firma_recibe_ok,firma_entrega_ok,firmado_ambas,cancelado,capturo').order('fecha', { ascending: false }).limit(80),
        supabase.from('resguardos_generales').select('id,folio,created_at,empleado_id,activos,firma_recibe,firma_entrega,documento,empleados(nombres,apellidos)').order('created_at', { ascending: false }).limit(30),
      ])
      if (rm.error) setError(mensajeError(rm.error))
      const movs = (rm.data as Mov[]) ?? []
      const ids = movs.map(m => m.id)
      const { data: la } = ids.length ? await supabase.from('movimiento_activos').select('movimiento_id, activos(codigo)').in('movimiento_id', ids) : { data: [] }
      const cod = new Map<string, string[]>()
      for (const l of (la as unknown as { movimiento_id: string; activos: { codigo: string } | null }[]) ?? []) {
        if (!l.activos) continue
        cod.set(l.movimiento_id, [...(cod.get(l.movimiento_id) ?? []), l.activos.codigo])
      }
      const lista: Item[] = [
        ...movs.map(m => ({ k: 'mov' as const, fecha: m.fecha, m, codigos: (cod.get(m.id) ?? []).sort() })),
        ...(((rg.data as unknown as General[]) ?? []).map(g => ({ k: 'rg' as const, fecha: g.created_at, g }))),
      ].sort((a, b) => b.fecha.localeCompare(a.fecha))
      setItems(lista)
    })()
  }, [])

  const elegir = (f: string) => { setFiltro(f); try { localStorage.setItem('ultimos-filtro', f) } catch { /* sin almacenamiento */ } }
  const vis = useMemo(() => (items ?? []).filter(i => {
    if (filtro === 'todos') return true
    if (filtro === 'general') return i.k === 'rg'
    if (i.k === 'rg') return false
    if (filtro === 'firmar') return !i.m.firmado_ambas && !i.m.cancelado
    return i.m.tipo === filtro
  }), [items, filtro])

  if (!items) return <Cargando />
  const hoy = items.filter(i => dia(i.fecha) === 'Hoy').length
  const porFirmar = items.filter(i => i.k === 'mov' && !i.m.firmado_ambas && !i.m.cancelado).length
  const grupos: [string, Item[]][] = []
  for (const i of vis) { const d = dia(i.fecha); const g = grupos.find(x => x[0] === d); if (g) g[1].push(i); else grupos.push([d, [i]]) }

  return (
    <div className="mx-auto max-w-5xl">
      <Encabezado titulo="Últimos movimientos" sub="Lo más reciente de asignaciones, traspasos y devoluciones, con acceso directo a sus firmas."
        acciones={<div className="flex flex-wrap gap-2"><Link className="btn-sec" to="/resguardos">Todos los resguardos</Link>{puedeResguardar && <Link className="btn-primario" to="/resguardos/nuevo"><Plus size={16} />Nuevo movimiento</Link>}</div>} />
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="tarjeta p-4"><Clock size={18} className="text-marca" /><p className="cifra mt-1 text-2xl font-semibold">{hoy}</p><p className="text-xs text-stone-500">Movimientos de hoy</p></div>
        <button className={`tarjeta p-4 text-left transition hover:border-marca/50 ${porFirmar ? '!border-amber-200' : ''}`} onClick={() => elegir('firmar')}><PenLine size={18} className={porFirmar ? 'text-amber-600' : 'text-marca'} /><p className={`cifra mt-1 text-2xl font-semibold ${porFirmar ? 'text-amber-700' : ''}`}>{porFirmar}</p><p className="text-xs text-stone-500">Recientes por firmar</p></button>
        <button className="tarjeta col-span-2 p-4 text-left transition hover:border-marca/50 sm:col-span-1" onClick={() => elegir('general')}><FileSignature size={18} className="text-marca" /><p className="cifra mt-1 text-2xl font-semibold">{items.filter(i => i.k === 'rg').length}</p><p className="text-xs text-stone-500">Resguardos generales firmados</p></button>
      </div>

      <div className="mb-5 flex flex-wrap gap-1.5" role="tablist">
        {FILTROS.map(([k, t]) => <button key={k} role="tab" aria-selected={filtro === k} onClick={() => elegir(k)}
          className={`rounded-full border px-3.5 py-1.5 text-sm transition ${filtro === k ? 'border-marca bg-marca/15 font-medium text-tinta' : 'border-stone-200 text-stone-500 hover:text-tinta'}`}>{t}</button>)}
      </div>

      {vis.length === 0 ? <div className="tarjeta"><Vacio titulo="Nada por aquí" texto={filtro === 'firmar' ? 'Todos los movimientos recientes ya tienen sus firmas.' : 'No hay movimientos recientes con este filtro.'} /></div> : (
        <div className="space-y-6">
          {grupos.map(([d, l]) => (
            <section key={d}>
              <h2 className="mb-2 text-[11px] font-medium uppercase tracking-[.16em] text-stone-500 first-letter:uppercase">{d}</h2>
              <ul className="tarjeta divide-y divide-stone-100">
                {l.map(i => i.k === 'mov' ? <FilaMov key={i.m.id} m={i.m} codigos={i.codigos} /> : <FilaGeneral key={i.g.id} g={i.g} />)}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function Codigos({ c }: { c: string[] }) {
  if (!c.length) return null
  return <span className="flex flex-wrap gap-1">{c.slice(0, 4).map(x => <span key={x} className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] text-stone-600">{x}</span>)}{c.length > 4 && <span className="text-[11px] text-stone-500">+{c.length - 4}</span>}</span>
}

function FilaMov({ m, codigos }: { m: Mov; codigos: string[] }) {
  const falta = !m.firmado_ambas && !m.cancelado
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${m.cancelado ? 'opacity-50' : ''}`}>
      <span className="w-16 shrink-0 whitespace-nowrap text-xs tabular-nums text-stone-500">{hora(m.fecha)}</span>
      <Link to={`/resguardos/${m.id}`} className="min-w-0 flex-1 basis-64">
        <span className="flex flex-wrap items-center gap-2"><TipoBadge tipo={m.tipo} /><span className="font-mono text-xs text-marca">{m.folio}</span>{m.cancelado && <span className="text-xs text-red-700">Cancelado</span>}</span>
        <span className="mt-1 flex items-center gap-1.5 text-sm font-medium">{m.a_empleado ? <><User size={13} className="shrink-0 text-stone-400" /><span className="truncate">{m.a_empleado}</span></> : m.a_ubicacion ? <><MapPin size={13} className="shrink-0 text-stone-400" /><span className="truncate">{m.a_ubicacion}</span></> : <span className="text-stone-500">{m.recibe_nombre ?? '—'}</span>}</span>
        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500"><Codigos c={codigos} /><span>{m.num_activos} activo(s) · {m.empresa}{m.capturo ? ` · capturó ${m.capturo}` : ''}</span></span>
      </Link>
      <Firmas m={m} />
      <span className="flex shrink-0 gap-1.5">
        {falta && <Link to={`/resguardos/${m.id}`} className="btn-primario !px-3 !py-1.5 text-xs"><PenLine size={14} />Firmar</Link>}
        <Link to={`/resguardos/${m.id}?imprimir=1`} className="btn-sec !px-3 !py-1.5 text-xs" title="Imprimir carta"><Printer size={14} /></Link>
        <Link to={`/resguardos/${m.id}`} className="btn-sec !px-3 !py-1.5 text-xs" title="Ver"><ArrowRight size={14} /></Link>
      </span>
    </li>
  )
}

function FilaGeneral({ g }: { g: General }) {
  const n = g.empleados ? nombreEmpleado(g.empleados) : 'Empleado'
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className="w-16 shrink-0 whitespace-nowrap text-xs tabular-nums text-stone-500">{hora(g.created_at)}</span>
      <Link to={`/empleados/${g.empleado_id}/resguardo?rg=${g.id}`} className="min-w-0 flex-1 basis-64">
        <span className="flex flex-wrap items-center gap-2"><span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200">Resguardo general</span><span className="font-mono text-xs text-marca">{g.folio}</span></span>
        <span className="mt-1 flex items-center gap-1.5 text-sm font-medium"><User size={13} className="shrink-0 text-stone-400" /><span className="truncate">{n}</span></span>
        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500"><Codigos c={g.activos.map(a => a.codigo)} /><span>{g.activos.length} activo(s){g.documento ? ' · carta escaneada' : ''}</span></span>
      </Link>
      <Firmas m={{ firma_recibe_ok: !!g.firma_recibe || !!g.documento, firma_entrega_ok: !!g.firma_entrega || !!g.documento }} />
      <span className="flex shrink-0 gap-1.5">
        <Link to={`/empleados/${g.empleado_id}/resguardo?rg=${g.id}`} className="btn-sec !px-3 !py-1.5 text-xs" title="Ver e imprimir"><Printer size={14} /></Link>
        <Link to={`/empleados/${g.empleado_id}/resguardo?rg=${g.id}`} className="btn-sec !px-3 !py-1.5 text-xs" title="Ver"><ArrowRight size={14} /></Link>
      </span>
    </li>
  )
}
