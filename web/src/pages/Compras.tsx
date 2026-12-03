import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ShoppingCart, ReceiptText, HandCoins, PackagePlus, ClipboardList, RefreshCw, ExternalLink, Search, Check, X, Eye, Copy, KeyRound, Loader2, CircleAlert, Clock3 } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLista } from '../lib/hooks'
import { Encabezado, Cargando, Vacio, Aviso, Modal, Campo } from '../components/ui'
import { type OC, type Gasto, type Decision, type Propuesta, type Requisicion, ESTADO_OC, ESTADO_COMP, ESTADO_SOL, ESTADO_REQ, TIPO_EQUIPO, dinero, fechaCorta, URL_PANEL_OC, URL_PANEL_COMP, URL_PANEL_REQ } from '../lib/compras'

type Pestana = 'oc' | 'comp' | 'sol' | 'alta'
const Chip = ({ e }: { e: { t: string; c: string } | undefined }) => e ? <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${e.c}`}>{e.t}</span> : null

/** Compras y gastos: las órdenes de compra y las comprobaciones viven en sus apps; aquí se ven, se autorizan y se convierten en activos. */
export default function Compras() {
  const { compras, puedeEditar, esAdmin } = useAuth()
  const verOC = compras('oc_ver') || compras('oc_autorizar'), verComp = compras('comp_ver') || compras('comp_autorizar')
  const [params, setParams] = useSearchParams()
  const disponibles = useMemo(() => ([verOC && 'oc', verComp && 'comp', verComp && 'sol', puedeEditar && 'alta'].filter(Boolean) as Pestana[]), [verOC, verComp, puedeEditar])
  const pestana: Pestana = disponibles.includes(params.get('v') as Pestana) ? params.get('v') as Pestana : disponibles[0]
  const [ocs, setOcs] = useState<OC[] | null>(null)
  const [gastos, setGastos] = useState<Gasto[] | null>(null)
  const [props, setProps] = useState<Propuesta[] | null>(null)
  const [decs, setDecs] = useState<Decision[]>([])
  const [sinc, setSinc] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [ultimo, setUltimo] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    const [o, g, p, d] = await Promise.all([
      verOC ? supabase.from('compras_oc').select('*').order('fecha_alta', { ascending: false, nullsFirst: false }).limit(3000) : null,
      verComp ? supabase.from('compras_gastos').select('*').order('fecha_registro', { ascending: false, nullsFirst: false }).limit(3000) : null,
      puedeEditar ? supabase.from('propuestas_alta').select('*').order('created_at', { ascending: false }).limit(1000) : null,
      supabase.from('compras_decisiones').select('*').order('created_at', { ascending: false }).limit(300),
    ])
    setOcs((o?.data as OC[]) ?? []); setGastos((g?.data as Gasto[]) ?? []); setProps((p?.data as Propuesta[]) ?? []); setDecs((d.data as Decision[]) ?? [])
    const ult = [...((o?.data as OC[]) ?? []), ...((g?.data as Gasto[]) ?? [])].map(x => x.sincronizado_at).sort().pop()
    setUltimo(ult ?? null)
  }, [verOC, verComp, puedeEditar])
  useEffect(() => { void cargar() }, [cargar])

  async function sincronizar() {
    setSinc(true); setMsg(null)
    const r1 = await supabase.rpc('compras_sincronizar')
    if (r1.error) { setMsg({ ok: false, t: mensajeError(r1.error) }); setSinc(false); return }
    // las apps contestan unos segundos después: se procesa en una segunda vuelta
    await new Promise(r => setTimeout(r, 9000))
    const r2 = await supabase.rpc('compras_sincronizar')
    setMsg(r2.error ? { ok: false, t: mensajeError(r2.error) } : { ok: true, t: 'Datos actualizados desde las apps de Órdenes de Compra y Comprobaciones.' })
    await cargar(); setSinc(false)
  }

  if (!disponibles.length) return <Vacio titulo="Sin acceso a Compras y gastos" texto="Pide al administrador que te dé permiso de ver órdenes de compra o comprobaciones." />
  if (!ocs || !gastos || !props) return <Cargando />

  const comps = gastos.filter(g => g.tipo === 'comprobacion'), sols = gastos.filter(g => g.tipo === 'solicitud')
  const cuenta = { oc: ocs.filter(o => o.estado === 'por_autorizar').length, comp: comps.filter(c => c.estado === 'recibida' || c.estado === 'revision').length, sol: sols.filter(s => s.estado === 'pendiente').length, alta: props.filter(p => p.estado === 'pendiente').length }
  const PEST: Record<Pestana, { t: string; i: typeof ShoppingCart; alerta: string }> = {
    oc: { t: 'Órdenes de compra', i: ShoppingCart, alerta: 'por autorizar' }, comp: { t: 'Comprobaciones', i: ReceiptText, alerta: 'por revisar' },
    sol: { t: 'Solicitudes de recurso', i: HandCoins, alerta: 'pendientes' }, alta: { t: 'Propuestas de alta', i: PackagePlus, alerta: 'por revisar' },
  }

  return (
    <div>
      <Encabezado titulo="Compras y gastos"
        sub={`Órdenes de compra, comprobaciones y solicitudes de recurso de sus apps (se leen solas cada 10 minutos; las apps, sus paneles y sus correos siguen igual).${ultimo ? ` Última lectura: ${new Date(ultimo).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}.` : ''}`}
        acciones={<>
          {verOC && <a className="btn-sec" href={URL_PANEL_OC} target="_blank" rel="noreferrer"><ExternalLink size={16} />Panel de OC</a>}
          {verComp && <a className="btn-sec" href={URL_PANEL_COMP} target="_blank" rel="noreferrer"><ExternalLink size={16} />Panel de comprobaciones</a>}
          <button className="btn-primario" onClick={sincronizar} disabled={sinc}><RefreshCw size={16} className={sinc ? 'animate-spin' : ''} />{sinc ? 'Actualizando…' : 'Actualizar ahora'}</button>
        </>} />
      {msg && <div className="mb-4"><Aviso tipo={msg.ok ? 'ok' : 'error'}>{msg.t}</Aviso></div>}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {disponibles.map(k => { const P = PEST[k], on = k === pestana; return (
          <button key={k} onClick={() => setParams({ v: k })} className={`tarjeta flex items-center gap-3 p-4 text-left transition ${on ? 'ring-2 ring-marca' : 'hover:ring-1 hover:ring-marca/40'}`}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-marca/10 text-marca"><P.i size={19} /></span>
            <span className="min-w-0"><span className="block text-sm font-semibold">{P.t}</span>
              <span className={`block text-xs ${cuenta[k] ? 'font-medium text-amber-700' : 'text-stone-500'}`}>{cuenta[k] ? `${cuenta[k]} ${P.alerta}` : 'Al día'}</span></span>
          </button>) })}
      </div>

      {pestana === 'oc' && <ListaOC ocs={ocs} decs={decs} puede={compras('oc_autorizar')} onCambio={cargar} />}
      {pestana === 'comp' && <ListaGastos tipo="comprobacion" lista={comps} decs={decs} puede={compras('comp_autorizar')} onCambio={cargar} />}
      {pestana === 'sol' && <ListaGastos tipo="solicitud" lista={sols} decs={decs} puede={compras('comp_autorizar')} onCambio={cargar} />}
      {pestana === 'alta' && <Propuestas lista={props} onCambio={cargar} />}

      {esAdmin && <Enlace />}
    </div>
  )
}

/* ───────── Requisiciones (módulo aparte: /requisiciones) ───────── */
export function Requisiciones() {
  const { compras, esAdmin } = useAuth()
  const ver = compras('req_ver') || compras('req_autorizar')
  const [reqs, setReqs] = useState<Requisicion[] | null>(null)
  const [decs, setDecs] = useState<Decision[]>([])
  const [sinc, setSinc] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const cargar = useCallback(async () => {
    const [q, d] = await Promise.all([
      supabase.from('compras_requisiciones').select('*').order('recibida', { ascending: false, nullsFirst: false }).limit(3000),
      supabase.from('compras_decisiones').select('*').eq('sistema', 'requisicion').order('created_at', { ascending: false }).limit(300),
    ])
    if (q.error) setMsg({ ok: false, t: mensajeError(q.error) })
    setReqs((q.data as Requisicion[]) ?? []); setDecs((d.data as Decision[]) ?? [])
  }, [])
  useEffect(() => { if (ver) void cargar() }, [cargar, ver])
  async function sincronizar() {
    setSinc(true); setMsg(null)
    const r1 = await supabase.rpc('compras_sincronizar')
    if (r1.error) { setMsg({ ok: false, t: mensajeError(r1.error) }); setSinc(false); return }
    await new Promise(r => setTimeout(r, 9000))
    const r2 = await supabase.rpc('compras_sincronizar')
    setMsg(r2.error ? { ok: false, t: mensajeError(r2.error) } : { ok: true, t: 'Requisiciones actualizadas desde su app.' })
    await cargar(); setSinc(false)
  }
  if (!ver) return <Vacio titulo="Sin acceso a Requisiciones" texto="Pide al administrador que te dé permiso de ver requisiciones." />
  if (!reqs) return <Cargando />
  const pend = reqs.filter(x => x.estado === 'pendiente'), extra = pend.filter(x => x.tipo === 'Extraordinaria').length
  const hoy = new Date(); const mesAct = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`
  const delMes = reqs.filter(x => (x.recibida ?? x.fecha ?? '').slice(0, 7) === mesAct).length
  const ult = reqs.map(x => x.sincronizado_at).sort().pop()
  return (
    <div>
      <Encabezado titulo="Requisiciones"
        sub={`Requisiciones de compra de su app (se leen solas cada 10 minutos; el formulario, el panel y los correos siguen igual).${ult ? ` Última lectura: ${new Date(ult).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}.` : ''}`}
        acciones={<>
          <a className="btn-sec" href={URL_PANEL_REQ} target="_blank" rel="noreferrer"><ExternalLink size={16} />Panel de requisiciones</a>
          <button className="btn-primario" onClick={sincronizar} disabled={sinc}><RefreshCw size={16} className={sinc ? 'animate-spin' : ''} />{sinc ? 'Actualizando…' : 'Actualizar ahora'}</button>
        </>} />
      {msg && <div className="mb-4"><Aviso tipo={msg.ok ? 'ok' : 'error'}>{msg.t}</Aviso></div>}
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {[{ k: pend.length, t: 'Pendientes', c: pend.length ? 'text-amber-700' : 'text-tinta' }, { k: extra, t: 'Extraordinarias pendientes', c: extra ? 'text-red-700' : 'text-tinta' }, { k: delMes, t: 'Recibidas este mes', c: 'text-tinta' }].map(x => (
          <div key={x.t} className="tarjeta flex items-center gap-3 p-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-marca/10 text-marca"><ClipboardList size={19} /></span>
            <span><span className={`cifra block text-2xl font-semibold ${x.c}`}>{x.k}</span><span className="text-sm text-stone-500">{x.t}</span></span></div>))}
      </div>
      <ListaReq reqs={reqs} decs={decs} puede={compras('req_autorizar')} onCambio={cargar} />
      {esAdmin && <Enlace />}
    </div>
  )
}

function ListaReq({ reqs, decs, puede, onCambio }: { reqs: Requisicion[]; decs: Decision[]; puede: boolean; onCambio: () => Promise<void> }) {
  const [q, setQ] = useState(''); const [estado, setEstado] = useState(reqs.some(x => x.estado === 'pendiente') ? 'pendiente' : ''); const [ver, setVer] = useState<Requisicion | null>(null)
  const vis = reqs.filter(x => (!estado || x.estado === estado) && (!q || [x.folio, x.solicitante, x.empresa_txt, x.cc, x.obra, x.categoria, x.insumo, ...x.items.map(i => i.descripcion)].some(v => v?.toLowerCase().includes(q.toLowerCase()))))
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" placeholder="Folio, solicitante, empresa, CC, obra o material…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select className="campo !w-auto" value={estado} onChange={e => setEstado(e.target.value)}><option value="">Todos los estados</option>{Object.entries(ESTADO_REQ).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select>
      </div>
      {vis.length === 0 ? <Vacio titulo={reqs.length ? 'Nada con esos filtros' : 'Todavía no hay requisiciones leídas'} texto={reqs.length ? undefined : 'Toca “Actualizar ahora”.'} /> : (
        <div className="tarjeta overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wide text-stone-500">
              <th className="px-4 py-2.5">Folio</th><th className="px-3">Fecha</th><th className="px-3">Solicita · CC</th><th className="px-3">Categoría</th><th className="px-3">Materiales</th><th className="px-3">Estado</th></tr></thead>
            <tbody>{vis.slice(0, 500).map(x => { const d = decs.find(y => y.sistema === 'requisicion' && y.folio === x.folio), comprados = Object.keys(x.compras ?? {}).length; return (
              <tr key={x.folio} onClick={() => setVer(x)} className="cursor-pointer border-b border-stone-100 hover:bg-stone-50">
                <td className="px-4 py-2.5 font-mono text-xs font-semibold">{x.folio}{x.tipo === 'Extraordinaria' && <span className="ml-1 rounded bg-red-50 px-1 text-[10px] text-red-700 ring-1 ring-red-200">EXTRA</span>}</td>
                <td className="whitespace-nowrap px-3 text-stone-500">{fechaCorta(x.recibida ?? x.fecha)}</td>
                <td className="max-w-[240px] truncate px-3">{x.solicitante || '—'}<span className="block truncate text-xs text-stone-400">{[x.empresa_txt, x.cc, x.obra].filter(Boolean).join(' · ')}</span></td>
                <td className="max-w-[180px] truncate px-3 text-stone-600">{x.categoria || '—'}</td>
                <td className="px-3 text-stone-600">{x.items.length}{comprados > 0 && <span className="ml-1 text-xs text-emerald-700">· {comprados} comprado(s)</span>}</td>
                <td className="px-3"><Chip e={ESTADO_REQ[x.estado] ?? { t: x.estado, c: '' }} />{d?.estado === 'enviando' && <Clock3 size={13} className="ml-1 inline text-sky-600" />}</td>
              </tr>) })}</tbody>
          </table>
        </div>
      )}
      {ver && <DetalleReq q={ver} decs={decs.filter(x => x.sistema === 'requisicion' && x.folio === ver.folio)} puede={puede} onCerrar={() => setVer(null)} onCambio={async () => { await onCambio(); setVer(null) }} />}
    </>
  )
}

function DetalleReq({ q, decs, puede, onCerrar, onCambio }: { q: Requisicion; decs: Decision[]; puede: boolean; onCerrar: () => void; onCambio: () => Promise<void> }) {
  const viaje = q.viaje && Object.entries(q.viaje).filter(([, v]) => v != null && v !== '' && typeof v !== 'object')
  return (
    <Modal abierto titulo={`Requisición ${q.folio}`} onCerrar={onCerrar} ancho="max-w-4xl">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2"><Chip e={ESTADO_REQ[q.estado]} /><span className="text-sm text-stone-500">{q.empresa_txt}</span>{q.tipo && <span className="text-sm text-stone-500">· {q.tipo}</span>}</div>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Dato k="Solicita" v={q.solicitante} /><Dato k="Autoriza" v={q.autoriza} /><Dato k="Fecha" v={fechaCorta(q.recibida ?? q.fecha)} />
          <Dato k="Centro de costo · Obra" v={[q.cc, q.obra].filter(Boolean).join(' · ')} /><Dato k="Entregar en" v={q.oficina} /><Dato k="Categoría" v={q.categoria} />
          {q.insumo && <Dato k="Insumo a utilizar" v={q.insumo} />}{q.presupuesto && <Dato k="Presupuesto disponible" v={q.presupuesto} />}
        </dl>
        {q.items.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-stone-200">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="bg-stone-50 text-left text-[11px] uppercase tracking-wide text-stone-500"><th className="px-3 py-2">Material</th><th className="px-3 text-right">Cant.</th><th className="px-3">Unidad</th><th className="px-3">Prioridad</th><th className="px-3">Compra</th></tr></thead>
              <tbody>{q.items.map((i, n) => { const c = q.compras?.[String(n)]; return (
                <tr key={n} className={`border-t border-stone-100 ${c ? 'bg-emerald-50/50' : ''}`}><td className="px-3 py-2">{i.descripcion}{i.sku && <span className="text-xs text-stone-400"> · SKU {i.sku}</span>}{i.justificacion && <span className="block text-xs text-stone-500">{i.justificacion}</span>}{!!i.imagenes && <span className="block text-xs text-stone-400">{i.imagenes} imagen(es) de referencia en el panel</span>}</td>
                  <td className="px-3 text-right tabular-nums">{String(i.cantidad ?? '')}</td><td className="px-3 text-stone-500">{i.unidad}</td><td className="px-3 text-stone-500">{i.prioridad || '—'}</td>
                  <td className="px-3 text-xs">{c ? <span className="text-emerald-700">Comprado {fechaCorta(c)}</span> : <span className="text-stone-400">Pendiente</span>}</td></tr>) })}</tbody>
            </table>
          </div>)}
        {viaje && viaje.length > 0 && <dl className="grid gap-3 rounded-xl border border-stone-200 p-3 sm:grid-cols-3">{viaje.map(([k, v]) => <Dato key={k} k={k.replace(/([A-Z])/g, ' $1')} v={String(v)} />)}</dl>}
        {q.fecha_cierre && <p className="text-xs text-stone-400">Cerrada: {fechaCorta(q.fecha_cierre)}</p>}
        <Decidir sistema="requisicion" folio={q.folio} decs={decs} abierta={q.estado === 'pendiente'} puede={puede}
          opciones={[{ v: 'autorizada', t: 'Autorizar', ok: true }, { v: 'rechazada', t: 'Rechazar', ok: false }]} onCambio={onCambio}
          nota="Se guarda en la app de Requisiciones igual que desde su panel. El comentario queda en el ERP." />
      </div>
    </Modal>
  )
}

/* ───────── Órdenes de compra ───────── */
function ListaOC({ ocs, decs, puede, onCambio }: { ocs: OC[]; decs: Decision[]; puede: boolean; onCambio: () => Promise<void> }) {
  const [q, setQ] = useState(''); const [estado, setEstado] = useState(puede && ocs.some(o => o.estado === 'por_autorizar') ? 'por_autorizar' : ''); const [ver, setVer] = useState<OC | null>(null)
  const vis = ocs.filter(o => (!estado || o.estado === estado) && (!q || [o.folio, o.proveedor, o.solicitante, o.cc, o.empresa_txt, o.servicio, ...o.items.map(i => i.descripcion)].some(x => x?.toLowerCase().includes(q.toLowerCase()))))
  const totalVis = vis.reduce((s, o) => s + (Number(o.total_mxn ?? o.total) || 0), 0)
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" placeholder="Folio, proveedor, solicitante, CC o partida…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select className="campo !w-auto" value={estado} onChange={e => setEstado(e.target.value)}><option value="">Todos los estados</option>{Object.entries(ESTADO_OC).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select>
      </div>
      {vis.length === 0 ? <Vacio titulo={ocs.length ? 'Nada con esos filtros' : 'Todavía no hay órdenes leídas'} texto={ocs.length ? undefined : 'Toca “Actualizar ahora”. Si sigue vacío, falta pegar la llave de enlace en la app (abajo).'} /> : (
        <div className="tarjeta overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wide text-stone-500">
              <th className="px-4 py-2.5">Folio</th><th className="px-3">Fecha</th><th className="px-3">Proveedor</th><th className="px-3">Solicita · CC</th><th className="px-3 text-right">Total</th><th className="px-3">Estado</th></tr></thead>
            <tbody>{vis.slice(0, 500).map(o => { const d = decs.find(x => x.sistema === 'oc' && x.folio === o.folio); return (
              <tr key={o.folio} onClick={() => setVer(o)} className="cursor-pointer border-b border-stone-100 hover:bg-stone-50">
                <td className="px-4 py-2.5 font-mono text-xs font-semibold">{o.folio}</td>
                <td className="px-3 whitespace-nowrap text-stone-500">{fechaCorta(o.fecha_alta ?? o.fecha)}</td>
                <td className="max-w-[240px] truncate px-3">{o.proveedor || '—'}<span className="block truncate text-xs text-stone-400">{o.servicio}</span></td>
                <td className="max-w-[200px] truncate px-3 text-stone-600">{o.solicitante || '—'}<span className="block text-xs text-stone-400">{[o.empresa_txt, o.cc].filter(Boolean).join(' · ')}</span></td>
                <td className="cifra px-3 text-right tabular-nums">{dinero(o.total, o.moneda)}</td>
                <td className="px-3"><Chip e={ESTADO_OC[o.estado] ?? { t: o.estado, c: '' }} />{d?.estado === 'enviando' && <Clock3 size={13} className="ml-1 inline text-sky-600" />}</td>
              </tr>) })}</tbody>
            <tfoot><tr><td colSpan={4} className="px-4 py-2.5 text-xs text-stone-500">{vis.length} orden(es){vis.length > 500 ? ' · se muestran 500' : ''}</td><td className="cifra px-3 text-right text-xs font-semibold tabular-nums">{dinero(totalVis)}</td><td /></tr></tfoot>
          </table>
        </div>
      )}
      {ver && <DetalleOC oc={ver} decs={decs.filter(x => x.sistema === 'oc' && x.folio === ver.folio)} puede={puede} onCerrar={() => setVer(null)} onCambio={async () => { await onCambio(); setVer(null) }} />}
    </>
  )
}

function Dato({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-[11px] uppercase tracking-wide text-stone-400">{k}</dt><dd className="truncate text-sm">{v || '—'}</dd></div>
}

function DetalleOC({ oc, decs, puede, onCerrar, onCambio }: { oc: OC; decs: Decision[]; puede: boolean; onCerrar: () => void; onCambio: () => Promise<void> }) {
  const mon = oc.moneda
  return (
    <Modal abierto titulo={`Orden de compra ${oc.folio}`} onCerrar={onCerrar} ancho="max-w-4xl">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2"><Chip e={ESTADO_OC[oc.estado]} /><span className="text-sm text-stone-500">{oc.empresa_txt}</span>
          {oc.pdf_url && <a className="ml-auto inline-flex items-center gap-1 text-sm text-marca hover:underline" href={oc.pdf_url} target="_blank" rel="noreferrer"><ExternalLink size={14} />PDF de la orden</a>}</div>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Dato k="Proveedor" v={oc.proveedor} /><Dato k="Solicita" v={oc.solicitante} /><Dato k="Autoriza" v={oc.autoriza} />
          <Dato k="Centro de costos" v={[oc.cc, oc.frente].filter(Boolean).join(' · ')} /><Dato k="Fecha" v={fechaCorta(oc.fecha_alta ?? oc.fecha)} /><Dato k="Tipo" v={oc.tipo_oc} />
          <Dato k="Forma de pago" v={[oc.forma_pago, oc.metodo_pago].filter(Boolean).join(' · ')} /><Dato k="Crédito" v={oc.dias_credito ? `${oc.dias_credito} días` : ''} /><Dato k="Requisición" v={oc.req_folio} />
        </dl>
        {oc.servicio && <p className="text-sm text-stone-600"><b>Concepto:</b> {oc.servicio}</p>}
        <div className="overflow-x-auto rounded-xl border border-stone-200">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="bg-stone-50 text-left text-[11px] uppercase tracking-wide text-stone-500"><th className="px-3 py-2">Partida</th><th className="px-3 text-right">Cant.</th><th className="px-3">Unidad</th><th className="px-3 text-right">P. unitario</th><th className="px-3 text-right">Importe</th></tr></thead>
            <tbody>{oc.items.map((i, n) => (
              <tr key={n} className="border-t border-stone-100"><td className="px-3 py-2">{i.descripcion}</td><td className="px-3 text-right tabular-nums">{String(i.cantidad ?? '')}</td><td className="px-3 text-stone-500">{i.unidad}</td>
                <td className="cifra px-3 text-right tabular-nums">{dinero(i.precioUnitario, mon)}</td><td className="cifra px-3 text-right tabular-nums">{dinero(i.subtotal ?? Number(i.cantidad) * Number(i.precioUnitario), mon)}</td></tr>))}</tbody>
          </table>
        </div>
        <dl className="ml-auto grid max-w-xs grid-cols-2 gap-x-6 gap-y-1 text-sm tabular-nums">
          <dt className="text-stone-500">Subtotal</dt><dd className="cifra text-right">{dinero(oc.subtotal, mon)}</dd>
          <dt className="text-stone-500">IVA</dt><dd className="cifra text-right">{dinero(oc.iva, mon)}</dd>
          {!!Number(oc.ret_isr) && <><dt className="text-stone-500">Ret. ISR</dt><dd className="cifra text-right">-{dinero(oc.ret_isr, mon)}</dd></>}
          {!!Number(oc.ret_iva) && <><dt className="text-stone-500">Ret. IVA</dt><dd className="cifra text-right">-{dinero(oc.ret_iva, mon)}</dd></>}
          <dt className="font-semibold">Total</dt><dd className="cifra text-right font-semibold">{dinero(oc.total, mon)}</dd>
          {mon === 'DOLARES' && <><dt className="text-stone-500">En pesos</dt><dd className="cifra text-right">{dinero(oc.total_mxn)}</dd></>}
        </dl>
        {oc.observaciones && <p className="text-sm text-stone-600"><b>Observaciones:</b> {oc.observaciones}</p>}
        {(oc.autorizado_por || oc.comentario_autorizacion) && <p className="text-sm text-stone-600"><b>Decisión:</b> {oc.autorizado_por} {oc.fecha_autorizacion && `· ${oc.fecha_autorizacion}`} {oc.comentario_autorizacion && `· “${oc.comentario_autorizacion}”`}</p>}
        {oc.historial.length > 0 && <Historial h={oc.historial.map(m => ({ f: m.f, t: ESTADO_OC[m.e ?? '']?.t ?? m.e, u: m.u, c: m.c }))} />}
        <Decidir sistema="oc" folio={oc.folio} decs={decs} abierta={oc.estado === 'por_autorizar'} puede={puede}
          opciones={[{ v: 'autorizar', t: 'Autorizar', ok: true }, { v: 'rechazar', t: 'Rechazar', ok: false }]} onCambio={onCambio}
          nota="Se registra en la app de Órdenes de Compra y salen los mismos correos que cuando se autoriza desde la liga." />
      </div>
    </Modal>
  )
}

function Historial({ h }: { h: { f?: string; t?: string; u?: string; c?: string }[] }) {
  return (
    <div><p className="mb-2 text-[11px] uppercase tracking-wide text-stone-400">Historial</p>
      <ol className="space-y-1.5 border-l border-stone-200 pl-4 text-sm">{h.map((m, i) => (
        <li key={i} className="relative"><span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-marca" />
          <b>{m.t}</b> <span className="text-stone-500">{m.f ? new Date(m.f).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : ''}{m.u ? ` · ${m.u}` : ''}</span>{m.c ? <span className="block text-stone-600">{m.c}</span> : null}</li>))}</ol>
    </div>
  )
}

/** Botones para decidir desde el ERP. La decisión viaja a la app de origen, que la guarda y manda sus correos de siempre. */
function Decidir({ sistema, folio, decs, abierta, puede, opciones, onCambio, nota }: {
  sistema: Decision['sistema']; folio: string; decs: Decision[]; abierta: boolean; puede: boolean; opciones: { v: string; t: string; ok: boolean | null }[]; onCambio: () => Promise<void>; nota: string
}) {
  const [com, setCom] = useState(''); const [env, setEnv] = useState<string | null>(null); const [err, setErr] = useState('')
  const ultima = decs[0]
  const enCamino = ultima?.estado === 'enviando' && Date.now() - new Date(ultima.created_at).getTime() < 10 * 60_000
  async function mandar(v: string, ok: boolean | null) {
    setErr('')
    if (ok === false && !com.trim()) { setErr('Escribe el motivo del rechazo: le llega a quien lo pidió.'); return }
    setEnv(v)
    const { error } = await supabase.rpc('compras_decidir', { p_sistema: sistema, p_folio: folio, p_decision: v, p_comentario: com.trim() || null })
    if (error) { setErr(mensajeError(error)); setEnv(null); return }
    await new Promise(r => setTimeout(r, 7000))
    await supabase.rpc('compras_sincronizar')
    setEnv(null); await onCambio()
  }
  return (
    <div className="space-y-2 border-t border-stone-200 pt-4">
      {ultima && <p className={`flex items-center gap-1.5 text-xs ${ultima.estado === 'error' ? 'text-red-700' : ultima.estado === 'hecho' ? 'text-emerald-700' : 'text-sky-700'}`}>
        {ultima.estado === 'error' ? <CircleAlert size={13} /> : ultima.estado === 'hecho' ? <Check size={13} /> : <Clock3 size={13} />}
        Desde el ERP: {ultima.decision} por {ultima.nombre ?? '—'} el {new Date(ultima.created_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })} · {ultima.estado === 'enviando' ? 'en camino a la app' : ultima.estado === 'hecho' ? 'registrada en la app' : `no se pudo: ${ultima.respuesta ?? ''}`}</p>}
      {abierta && puede && !enCamino && <>
        <Campo label="Comentario (obligatorio para rechazar)"><textarea className="campo" rows={2} value={com} onChange={e => setCom(e.target.value)} placeholder="Motivo o indicaciones…" /></Campo>
        {err && <Aviso>{err}</Aviso>}
        <div className="flex flex-wrap justify-end gap-2">
          {opciones.map(o => (
            <button key={o.v} disabled={!!env} onClick={() => mandar(o.v, o.ok)} className={o.ok === false ? 'btn-sec !border-red-300 !text-red-700' : o.ok ? 'btn-primario' : 'btn-sec'}>
              {env === o.v ? <Loader2 size={16} className="animate-spin" /> : o.ok === false ? <X size={16} /> : o.ok ? <Check size={16} /> : <Eye size={16} />}{o.t}</button>))}
        </div>
        <p className="text-right text-[11px] text-stone-400">{nota}</p>
      </>}
      {abierta && !puede && <p className="text-xs text-stone-500">Solo quien tiene permiso de autorizar puede decidir aquí.</p>}
    </div>
  )
}

/* ───────── Comprobaciones y solicitudes de recurso ───────── */
function ListaGastos({ tipo, lista, decs, puede, onCambio }: { tipo: 'comprobacion' | 'solicitud'; lista: Gasto[]; decs: Decision[]; puede: boolean; onCambio: () => Promise<void> }) {
  const EST = tipo === 'solicitud' ? ESTADO_SOL : ESTADO_COMP
  const abiertos = tipo === 'solicitud' ? ['pendiente'] : ['recibida', 'revision']
  const [q, setQ] = useState(''); const [estado, setEstado] = useState(lista.some(g => abiertos.includes(g.estado)) ? 'abiertos' : ''); const [ver, setVer] = useState<Gasto | null>(null)
  const vis = lista.filter(g => (!estado || (estado === 'abiertos' ? abiertos.includes(g.estado) : g.estado === estado))
    && (!q || [g.folio, g.solicitante, g.centro_costos, g.empresa_txt, g.motivo, g.tipo_comprobacion].some(x => x?.toLowerCase().includes(q.toLowerCase()))))
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" placeholder="Folio, solicitante, centro de costos…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select className="campo !w-auto" value={estado} onChange={e => setEstado(e.target.value)}><option value="abiertos">Por atender</option><option value="">Todos</option>{Object.entries(EST).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select>
      </div>
      {vis.length === 0 ? <Vacio titulo={lista.length ? 'Nada con esos filtros' : 'Todavía no hay registros leídos'} /> : (
        <div className="tarjeta overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wide text-stone-500">
              <th className="px-4 py-2.5">Folio</th><th className="px-3">Fecha</th><th className="px-3">Solicitante</th><th className="px-3">{tipo === 'solicitud' ? 'Motivo' : 'Tipo'}</th>
              <th className="px-3 text-right">{tipo === 'solicitud' ? 'Monto' : 'Comprobado'}</th><th className="px-3">Estado</th></tr></thead>
            <tbody>{vis.slice(0, 500).map(g => { const d = decs.find(x => x.sistema === tipo && x.folio === g.folio); return (
              <tr key={g.folio} onClick={() => setVer(g)} className="cursor-pointer border-b border-stone-100 hover:bg-stone-50">
                <td className="px-4 py-2.5 font-mono text-xs font-semibold">{g.folio}</td>
                <td className="whitespace-nowrap px-3 text-stone-500">{fechaCorta(g.fecha_registro ?? g.fecha_solicitud)}</td>
                <td className="max-w-[220px] truncate px-3">{g.solicitante || '—'}<span className="block truncate text-xs text-stone-400">{[g.empresa_txt, g.centro_costos].filter(Boolean).join(' · ')}</span></td>
                <td className="max-w-[220px] truncate px-3 text-stone-600">{tipo === 'solicitud' ? g.motivo : g.tipo_comprobacion}</td>
                <td className="cifra px-3 text-right tabular-nums">{dinero(tipo === 'solicitud' ? g.monto_solicitado : g.monto_comprobado)}</td>
                <td className="px-3"><Chip e={EST[g.estado] ?? { t: g.estado, c: '' }} />{d?.estado === 'enviando' && <Clock3 size={13} className="ml-1 inline text-sky-600" />}</td>
              </tr>) })}</tbody>
          </table>
        </div>
      )}
      {ver && <DetalleGasto g={ver} decs={decs.filter(x => x.sistema === tipo && x.folio === ver.folio)} puede={puede} onCerrar={() => setVer(null)} onCambio={async () => { await onCambio(); setVer(null) }} />}
    </>
  )
}

function DetalleGasto({ g, decs, puede, onCerrar, onCambio }: { g: Gasto; decs: Decision[]; puede: boolean; onCerrar: () => void; onCambio: () => Promise<void> }) {
  const sol = g.tipo === 'solicitud'
  const txt = (x: unknown) => x == null || x === '' ? '' : String(x)
  return (
    <Modal abierto titulo={`${sol ? 'Solicitud de recurso' : 'Comprobación'} ${g.folio}`} onCerrar={onCerrar} ancho="max-w-4xl">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2"><Chip e={(sol ? ESTADO_SOL : ESTADO_COMP)[g.estado]} /><span className="text-sm text-stone-500">{g.empresa_txt}</span>
          {g.pdf_url && <a className="ml-auto inline-flex items-center gap-1 text-sm text-marca hover:underline" href={g.pdf_url} target="_blank" rel="noreferrer"><ExternalLink size={14} />PDF</a>}</div>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Dato k="Solicitante" v={g.solicitante} /><Dato k="Autoriza" v={g.autoriza} /><Dato k="Centro de costos" v={g.centro_costos} />
          <Dato k="Fecha" v={fechaCorta(g.fecha_registro ?? g.fecha_solicitud)} /><Dato k={sol ? 'Tipo' : 'Tipo de comprobación'} v={g.tipo_comprobacion} /><Dato k="Método de pago" v={g.metodo_pago} />
          <Dato k="Monto solicitado" v={dinero(g.monto_solicitado)} />
          {!sol && <><Dato k="Comprobado" v={dinero(g.monto_comprobado)} /><Dato k="Diferencia" v={dinero(g.diferencia)} /></>}
          {g.folio_relacionado && <Dato k={sol ? 'Comprobación' : 'Solicitud'} v={g.folio_relacionado} />}
        </dl>
        {g.motivo && <p className="text-sm text-stone-600"><b>Motivo:</b> {g.motivo}</p>}
        {!sol && g.partidas.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-stone-200">
            <table className="w-full min-w-[620px] text-sm">
              <thead><tr className="bg-stone-50 text-left text-[11px] uppercase tracking-wide text-stone-500"><th className="px-3 py-2">Proveedor</th><th className="px-3">Concepto</th><th className="px-3">Factura</th><th className="px-3">Partida</th><th className="px-3 text-right">Total</th></tr></thead>
              <tbody>{g.partidas.map((p, n) => (
                <tr key={n} className="border-t border-stone-100"><td className="max-w-[180px] truncate px-3 py-2">{txt(p.proveedor)}</td><td className="max-w-[240px] truncate px-3">{txt(p.descripcion)}</td>
                  <td className="px-3 text-stone-500">{txt(p.folioFactura)}</td><td className="px-3 text-stone-500">{txt(p.partida)}</td><td className="cifra px-3 text-right tabular-nums">{dinero(p.total as number)}</td></tr>))}</tbody>
            </table>
          </div>)}
        {g.observaciones && <p className="text-sm text-stone-600"><b>Observaciones:</b> {g.observaciones}</p>}
        {g.comentarios_admin && <p className="text-sm text-stone-600"><b>Comentarios de finanzas:</b> {g.comentarios_admin}</p>}
        {g.actualizado_por && <p className="text-xs text-stone-400">Último cambio: {g.actualizado_por}{g.fecha_actualizacion ? ` · ${new Date(g.fecha_actualizacion).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}` : ''}</p>}
        <Decidir sistema={g.tipo} folio={g.folio} decs={decs} puede={puede} onCambio={onCambio}
          abierta={sol ? g.estado === 'pendiente' : g.estado === 'recibida' || g.estado === 'revision'}
          opciones={sol ? [{ v: 'autorizada', t: 'Autorizar', ok: true }, { v: 'rechazada', t: 'Rechazar', ok: false }]
            : [...(g.estado === 'recibida' ? [{ v: 'revision', t: 'Pasar a revisión', ok: null }] : []), { v: 'aprobada', t: 'Autorizar', ok: true }, { v: 'rechazada', t: 'Rechazar', ok: false }]}
          nota="Se registra en la app de Comprobaciones y al colaborador le llega el mismo correo que cuando se cambia desde el panel." />
      </div>
    </Modal>
  )
}

/* ───────── Propuestas de alta: de la compra al activo ───────── */
function Propuestas({ lista, onCambio }: { lista: Propuesta[]; onCambio: () => Promise<void> }) {
  const [estado, setEstado] = useState<'pendiente' | 'aprobada' | 'descartada'>('pendiente'); const [ver, setVer] = useState<Propuesta | null>(null)
  const vis = lista.filter(p => p.estado === estado)
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(['pendiente', 'aprobada', 'descartada'] as const).map(e => (
          <button key={e} onClick={() => setEstado(e)} className={`rounded-full px-3 py-1 text-sm ring-1 ${estado === e ? 'bg-marca/15 text-tinta ring-marca' : 'text-stone-500 ring-stone-200 hover:ring-stone-300'}`}>
            {{ pendiente: 'Por revisar', aprobada: 'Dadas de alta', descartada: 'Descartadas' }[e]} ({lista.filter(p => p.estado === e).length})</button>))}
        <p className="w-full text-xs text-stone-500 sm:ml-auto sm:w-auto">Cuando una orden de compra con equipo se marca como recibida, aquí aparece la propuesta. Nada se da de alta hasta que alguien la revise y la apruebe.</p>
      </div>
      {vis.length === 0 ? <Vacio titulo={estado === 'pendiente' ? 'No hay propuestas por revisar' : 'Nada aquí todavía'} /> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {vis.map(p => (
            <article key={p.id} className="tarjeta flex flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><p className="text-[11px] uppercase tracking-wide text-marca">{TIPO_EQUIPO[p.tipo] ?? p.tipo} · {p.oc_folio}</p><h3 className="font-semibold leading-snug">{p.descripcion}</h3></div>
                <span className="cifra shrink-0 rounded-lg bg-stone-100 px-2 py-0.5 text-sm">×{p.cantidad}</span>
              </div>
              <p className="text-sm text-stone-600">{p.proveedor || 'Sin proveedor'}{p.cc ? <span className="text-stone-400"> · CC {p.cc}</span> : null}</p>
              <div className="mt-auto flex items-center justify-between pt-1 text-xs text-stone-500">
                <span>{fechaCorta(p.decidido_at ?? p.created_at)}{p.motivo ? ` · ${p.motivo}` : ''}</span>
                {p.estado === 'pendiente' ? <button className="btn-primario !px-3 !py-1.5 text-xs" onClick={() => setVer(p)}>Revisar</button>
                  : p.estado === 'aprobada' ? <span className="flex flex-wrap gap-1">{p.activos.slice(0, 4).map((a, i) => <Link key={a} className="text-marca hover:underline" to={`/activos/${a}`}>Activo {i + 1}</Link>)}{p.activos.length > 4 && <span>+{p.activos.length - 4}</span>}</span> : null}
              </div>
            </article>))}
        </div>
      )}
      {ver && <RevisarPropuesta p={ver} onCerrar={() => setVer(null)} onListo={async () => { setVer(null); await onCambio() }} />}
    </>
  )
}

function RevisarPropuesta({ p, onCerrar, onListo }: { p: Propuesta; onCerrar: () => void; onListo: () => Promise<void> }) {
  const { items: empresas } = useLista('empresas', 'id,nombre,nombre_corto')
  const { items: categorias } = useLista('categorias', 'id,nombre,padre_id')
  const { items: ubicaciones } = useLista('ubicaciones', 'id,nombre,empresa_id')
  const [f, setF] = useState({ descripcion: p.descripcion, cantidad: String(p.cantidad), empresa_id: p.empresa_id ?? '', categoria_id: p.categoria_id ?? '', ubicacion_id: '', series: '', notas: '' })
  const [err, setErr] = useState(''); const [env, setEnv] = useState(false); const [descartar, setDescartar] = useState(false); const [motivo, setMotivo] = useState('')
  const series = f.series.split(/\n|,/).map(s => s.trim()).filter(Boolean)
  async function aprobar(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const n = Number(f.cantidad)
    if (!f.empresa_id || !f.categoria_id) { setErr('Elige empresa y categoría.'); return }
    if (!Number.isInteger(n) || n < 1 || n > 200) { setErr('La cantidad debe ser un número entero entre 1 y 200.'); return }
    if (series.length > n) { setErr(`Escribiste ${series.length} series para ${n} equipo(s).`); return }
    setEnv(true)
    const { error } = await supabase.rpc('propuesta_aprobar', { p_id: p.id, p_datos: { ...f, cantidad: n, series } })
    setEnv(false)
    if (error) setErr(mensajeError(error)); else await onListo()
  }
  async function hacerDescartar() {
    setEnv(true)
    const { error } = await supabase.rpc('propuesta_descartar', { p_id: p.id, p_motivo: motivo.trim() || null })
    setEnv(false)
    if (error) setErr(mensajeError(error)); else await onListo()
  }
  return (
    <Modal abierto titulo={`Propuesta de alta · ${p.oc_folio}`} onCerrar={onCerrar} ancho="max-w-2xl">
      <form onSubmit={aprobar} className="space-y-3">
        <p className="text-sm text-stone-500">Partida {p.linea} de la orden {p.oc_folio}{p.proveedor ? ` (${p.proveedor})` : ''}. Corrige lo que haga falta y apruébala para crear los activos; quedan disponibles y se entregan con su resguardo, como siempre.</p>
        <Campo label="Descripción del activo *"><input className="campo" required value={f.descripcion} onChange={e => setF({ ...f, descripcion: e.target.value })} /></Campo>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo label="Cantidad *"><input className="campo" type="number" min={1} max={200} required value={f.cantidad} onChange={e => setF({ ...f, cantidad: e.target.value })} /></Campo>
          <Campo label="Empresa *" className="sm:col-span-2"><select className="campo" value={f.empresa_id} onChange={e => setF({ ...f, empresa_id: e.target.value, ubicacion_id: '' })}><option value="">Elige…</option>{empresas.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></Campo>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Categoría *"><select className="campo" value={f.categoria_id} onChange={e => setF({ ...f, categoria_id: e.target.value })}><option value="">Elige…</option>{categorias.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></Campo>
          <Campo label="Ubicación"><select className="campo" value={f.ubicacion_id} onChange={e => setF({ ...f, ubicacion_id: e.target.value })}><option value="">Sin ubicación</option>{ubicaciones.filter(u => !f.empresa_id || !u.empresa_id || u.empresa_id === f.empresa_id).map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></Campo>
        </div>
        <Campo label={`Números de serie (uno por renglón · ${series.length} de ${f.cantidad || 0})`}><textarea className="campo font-mono text-sm" rows={3} value={f.series} onChange={e => setF({ ...f, series: e.target.value })} placeholder="Opcional: se pueden capturar después" /></Campo>
        <Campo label="Notas"><input className="campo" value={f.notas} onChange={e => setF({ ...f, notas: e.target.value })} /></Campo>
        {err && <Aviso>{err}</Aviso>}
        {descartar ? (
          <div className="space-y-2 rounded-xl border border-red-200 p-3">
            <Campo label="¿Por qué se descarta?"><input className="campo" value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="No es activo, ya se dio de alta, es refacción…" /></Campo>
            <div className="flex justify-end gap-2"><button type="button" className="btn-sec" onClick={() => setDescartar(false)}>Volver</button><button type="button" className="btn-sec !border-red-300 !text-red-700" disabled={env} onClick={hacerDescartar}><X size={16} />Descartar propuesta</button></div>
          </div>
        ) : (
          <div className="flex flex-wrap justify-between gap-2 border-t border-stone-200 pt-4">
            <button type="button" className="btn-sec" onClick={() => setDescartar(true)}>No es activo / descartar</button>
            <button className="btn-primario" disabled={env}>{env ? <Loader2 size={16} className="animate-spin" /> : <PackagePlus size={16} />}Aprobar y dar de alta {Number(f.cantidad) > 1 ? `${f.cantidad} activos` : 'el activo'}</button>
          </div>
        )}
      </form>
    </Modal>
  )
}

/* ───────── Conexión con las apps (administradores) ───────── */
function Enlace() {
  const { esSuper } = useAuth()
  const [e, setE] = useState<{ oc_ultimo: string | null; comp_ultimo: string | null; rh_ultimo?: string | null; req_ultimo?: string | null } | null>(null)
  const [llave, setLlave] = useState<string | null>(null); const [copiado, setCopiado] = useState(false); const [err, setErr] = useState('')
  useEffect(() => { supabase.rpc('compras_estado_enlace').then(({ data }) => setE(data as typeof e)) }, [])
  async function verLlave() {
    setErr('')
    const { data, error } = await supabase.rpc('compras_llave_enlace')
    if (error) setErr(mensajeError(error)); else setLlave(String(data))
  }
  async function copiar() {
    if (!llave) return
    try { await navigator.clipboard.writeText(llave); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { /* se puede seleccionar a mano */ }
  }
  const linea = (t: string, v: string | null | undefined) => {
    const ok = !!v && !/error|respondió/i.test(v)
    return <li className="flex items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${ok ? 'bg-emerald-500' : 'bg-amber-500'}`} /><span><b>{t}:</b> {v ? v.replace(/^(\S+ \S+?)(\.\d+)?([-+]\d+)? · /, (_m, f) => new Date(f).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) + ' · ') : 'todavía no se ha leído'}</span></li>
  }
  return (
    <section className="tarjeta mt-8 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><KeyRound size={17} className="text-marca" />Conexión con las apps</h2>
      <ul className="mt-3 space-y-1 text-sm">{linea('Órdenes de Compra', e?.oc_ultimo)}{linea('Requisiciones', e?.req_ultimo)}{linea('Comprobaciones', e?.comp_ultimo)}{linea('Incidencias de RH', e?.rh_ultimo)}</ul>
      {esSuper && (
        <div className="mt-4 space-y-2 text-sm text-stone-600">
          <p>Para conectar, en cada app (Apps Script → Configuración del proyecto → Propiedades del script) agrega la propiedad <code className="rounded bg-stone-100 px-1">ERP_TOKEN</code> con esta llave. Es la misma para todas las apps; no la compartas.</p>
          {llave ? (
            <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 select-all break-all rounded-lg bg-stone-100 px-3 py-2 font-mono text-xs">{llave}</code>
              <button className="btn-sec" onClick={copiar}><Copy size={15} />{copiado ? 'Copiada' : 'Copiar'}</button><button className="btn-sec" onClick={() => setLlave(null)}>Ocultar</button></div>
          ) : <button className="btn-sec" onClick={verLlave}><Eye size={15} />Ver llave de enlace</button>}
          {err && <Aviso>{err}</Aviso>}
        </div>
      )}
    </section>
  )
}
