import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search, Camera, X, FileText, Siren, Gavel, CarFront, ShieldAlert } from 'lucide-react'
import { supabase, mensajeError, BUCKET } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Encabezado, Cargando, Vacio, Aviso, Modal, Campo } from '../components/ui'
import { BuscarActivo, fotoADataUrl, type ActivoMini } from '../components/Buscadores'
import { urlFirmada } from '../lib/fotos'

export type Multa = { id: string; folio: string; empresa_id: string; activo_id: string; tipo: Tipo; fecha: string; lugar: string | null; descripcion: string; folio_externo: string | null
  autoridad: string | null; monto: number | null; deducible: number | null; estado: Estado; responsable_id: string | null; cobrar_responsable: boolean; fotos: string[]
  archivo_path: string | null; archivo_nombre: string | null; notas: string | null
  codigo: string; activo_descripcion: string; numero_economico: string | null; placa: string | null; marca: string | null; modelo: string | null; empresa: string; responsable: string | null }
type Tipo = 'multa' | 'infraccion' | 'siniestro' | 'robo' | 'otro'
type Estado = 'pendiente' | 'en_tramite' | 'pagada' | 'cerrada'

export const TIPOS_MULTA: Record<Tipo, { t: string; clase: string }> = {
  multa: { t: 'Multa', clase: 'bg-amber-50 text-amber-800 ring-amber-200' },
  infraccion: { t: 'Infracción', clase: 'bg-amber-50 text-amber-800 ring-amber-200' },
  siniestro: { t: 'Siniestro / choque', clase: 'bg-red-50 text-red-700 ring-red-200' },
  robo: { t: 'Robo', clase: 'bg-red-50 text-red-700 ring-red-200' },
  otro: { t: 'Otro', clase: 'bg-stone-100 text-stone-600 ring-stone-200' },
}
const ESTADOS: Record<Estado, string> = { pendiente: 'Pendiente', en_tramite: 'En trámite', pagada: 'Pagada', cerrada: 'Cerrada' }
const pesos = (n: number | null | undefined) => n == null ? '—' : '$' + Number(n).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const fecha = (f: string) => new Date(f).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })
const localISO = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

/** Alta / edición de una multa, infracción o siniestro. El responsable se toma solo de los resguardos según la fecha. */
export function MultaModal({ abierto, onCerrar, onGuardado, multa, activoInicial }: { abierto: boolean; onCerrar: () => void; onGuardado: () => void; multa?: Multa | null; activoInicial?: ActivoMini | null }) {
  const [activo, setActivo] = useState<ActivoMini | null>(activoInicial ?? null)
  const [f, setF] = useState({ tipo: 'multa' as Tipo, fecha: localISO(), lugar: '', descripcion: '', folio_externo: '', autoridad: '', monto: '', deducible: '', estado: 'pendiente' as Estado, cobrar_responsable: false, notas: '' })
  const [fotos, setFotos] = useState<string[]>([])
  const [archivo, setArchivo] = useState<File | null>(null)
  const [quien, setQuien] = useState<string | null>(null)
  const [error, setError] = useState(''); const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (!abierto) return
    setError(''); setArchivo(null)
    if (multa) {
      setF({ tipo: multa.tipo, fecha: localISO(new Date(multa.fecha)), lugar: multa.lugar ?? '', descripcion: multa.descripcion, folio_externo: multa.folio_externo ?? '', autoridad: multa.autoridad ?? '',
        monto: multa.monto?.toString() ?? '', deducible: multa.deducible?.toString() ?? '', estado: multa.estado, cobrar_responsable: multa.cobrar_responsable, notas: multa.notas ?? '' })
      setFotos(multa.fotos ?? []); setQuien(multa.responsable)
      setActivo({ id: multa.activo_id, codigo: multa.codigo, descripcion: multa.activo_descripcion, marca: multa.marca, modelo: multa.modelo, placa: multa.placa, empresa_id: multa.empresa_id } as ActivoMini)
    } else { setFotos([]); setQuien(null); setActivo(activoInicial ?? null) }
  }, [abierto, multa, activoInicial])

  // ¿quién lo traía en esa fecha?
  useEffect(() => {
    if (!abierto || !activo || multa) return
    supabase.rpc('responsable_en', { p_activo: activo.id, p_fecha: new Date(f.fecha).toISOString() }).then(async ({ data }) => {
      if (!data) { setQuien(null); return }
      const { data: e } = await supabase.from('empleados').select('nombres,apellidos').eq('id', data as string).maybeSingle()
      setQuien(e ? `${(e as { nombres: string }).nombres} ${(e as { apellidos: string | null }).apellidos ?? ''}`.trim() : null)
    })
  }, [abierto, activo, f.fecha, multa])

  async function guardar() {
    setError('')
    if (!activo) { setError('Elige el vehículo.'); return }
    if (!f.descripcion.trim()) { setError('Describe qué pasó.'); return }
    setGuardando(true)
    try {
      let archivo_path = multa?.archivo_path ?? null, archivo_nombre = multa?.archivo_nombre ?? null
      if (archivo) {
        const { data: a } = await supabase.from('activos').select('empresa_id').eq('id', activo.id).single()
        const ext = archivo.name.split('.').pop()?.toLowerCase() || 'pdf'
        const path = `${(a as { empresa_id: string }).empresa_id}/multas/${crypto.randomUUID()}.${ext}`
        const up = await supabase.storage.from(BUCKET).upload(path, archivo, { contentType: archivo.type || 'application/pdf' })
        if (up.error) throw up.error
        archivo_path = path; archivo_nombre = archivo.name
      }
      const datos = { activo_id: activo.id, tipo: f.tipo, fecha: new Date(f.fecha).toISOString(), lugar: f.lugar.trim() || null, descripcion: f.descripcion.trim(), folio_externo: f.folio_externo.trim() || null,
        autoridad: f.autoridad.trim() || null, monto: f.monto ? Number(f.monto) : null, deducible: f.deducible ? Number(f.deducible) : null, estado: f.estado,
        cobrar_responsable: f.cobrar_responsable, notas: f.notas.trim() || null, fotos, archivo_path, archivo_nombre }
      const { error } = multa ? await supabase.from('multas_siniestros').update(datos).eq('id', multa.id) : await supabase.from('multas_siniestros').insert({ ...datos, empresa_id: activo.empresa_id })
      if (error) throw error
      onGuardado()
    } catch (e) { setError(mensajeError(e)) }
    setGuardando(false)
  }

  const sin = f.tipo === 'siniestro' || f.tipo === 'robo'
  return (
    <Modal abierto={abierto} titulo={multa ? `${multa.folio} · ${TIPOS_MULTA[multa.tipo].t}` : 'Registrar multa o siniestro'} onCerrar={onCerrar} ancho="max-w-2xl">
      <div className="space-y-4">
        {!multa && <Campo label="Vehículo"><BuscarActivo valor={activo} onElegir={setActivo} soloVehiculos placeholder="Código, No. económico, placa…" /></Campo>}
        <div className="flex flex-wrap gap-2">{(Object.keys(TIPOS_MULTA) as Tipo[]).map(t => (
          <button key={t} type="button" onClick={() => setF({ ...f, tipo: t })} className={`rounded-full px-3 py-1.5 text-xs ring-1 ring-inset ${f.tipo === t ? 'bg-marca/15 text-marca ring-marca/40' : 'text-stone-500 ring-stone-200 hover:text-tinta'}`}>{TIPOS_MULTA[t].t}</button>))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Fecha y hora"><input type="datetime-local" className="campo" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Campo>
          <Campo label="Lugar"><input className="campo" value={f.lugar} onChange={e => setF({ ...f, lugar: e.target.value })} placeholder="Calle, ciudad o tramo" /></Campo>
        </div>
        {activo && <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm">Lo traía: <b>{quien ?? 'sin responsable registrado en esa fecha'}</b> <span className="text-xs text-stone-500">(según los resguardos)</span></p>}
        <Campo label="¿Qué pasó?"><textarea className="campo min-h-20" value={f.descripcion} onChange={e => setF({ ...f, descripcion: e.target.value })} placeholder={sin ? 'Cómo ocurrió, daños, si hubo lesionados…' : 'Motivo de la multa o infracción'} /></Campo>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label={sin ? 'No. de siniestro / denuncia' : 'Folio de la boleta'}><input className="campo font-mono" value={f.folio_externo} onChange={e => setF({ ...f, folio_externo: e.target.value })} /></Campo>
          <Campo label={sin ? 'Aseguradora / autoridad' : 'Autoridad (tránsito, federal…)'}><input className="campo" value={f.autoridad} onChange={e => setF({ ...f, autoridad: e.target.value })} /></Campo>
          <Campo label={sin ? 'Costo de reparación' : 'Monto de la multa'}><input type="number" min={0} step="0.01" className="campo" value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} /></Campo>
          {sin ? <Campo label="Deducible pagado"><input type="number" min={0} step="0.01" className="campo" value={f.deducible} onChange={e => setF({ ...f, deducible: e.target.value })} /></Campo>
            : <Campo label="Estado"><select className="campo" value={f.estado} onChange={e => setF({ ...f, estado: e.target.value as Estado })}>{(Object.keys(ESTADOS) as Estado[]).map(k => <option key={k} value={k}>{ESTADOS[k]}</option>)}</select></Campo>}
          {sin && <Campo label="Estado"><select className="campo" value={f.estado} onChange={e => setF({ ...f, estado: e.target.value as Estado })}>{(Object.keys(ESTADOS) as Estado[]).map(k => <option key={k} value={k}>{ESTADOS[k]}</option>)}</select></Campo>}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.cobrar_responsable} onChange={e => setF({ ...f, cobrar_responsable: e.target.checked })} />Se le cobrará / descontará al responsable</label>
        <div>
          <p className="etiqueta">Fotos (hasta 6) y boleta o documento</p>
          <div className="flex flex-wrap items-center gap-2">
            {fotos.map((u, i) => <span key={i} className="relative"><img src={u} alt="" className="h-16 w-20 rounded-md object-cover" /><button type="button" className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-black/70 text-white" onClick={() => setFotos(x => x.filter((_, j) => j !== i))}><X size={10} /></button></span>)}
            {fotos.length < 6 && <label className="grid h-16 w-20 cursor-pointer place-items-center rounded-md border border-dashed border-stone-300 text-stone-500 hover:border-marca hover:text-marca"><Camera size={18} />
              <input type="file" accept="image/*" multiple className="hidden" onChange={async e => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; const u = await Promise.all(fs.map(x => fotoADataUrl(x, 1100, 0.7))); setFotos(x => [...x, ...u].slice(0, 6)) }} /></label>}
            <label className="btn-sec cursor-pointer !py-1.5 text-xs"><FileText size={14} />{archivo ? archivo.name : multa?.archivo_nombre ?? 'Adjuntar boleta / PDF'}<input type="file" accept="application/pdf,image/*" className="hidden" onChange={e => setArchivo(e.target.files?.[0] ?? null)} /></label>
          </div>
        </div>
        <Campo label="Notas"><input className="campo" value={f.notas} onChange={e => setF({ ...f, notas: e.target.value })} /></Campo>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button></div>
      </div>
    </Modal>
  )
}

function Fila({ m, onAbrir, sinVehiculo = false }: { m: Multa; onAbrir: () => void; sinVehiculo?: boolean }) {
  const T = TIPOS_MULTA[m.tipo]
  return (
    <button onClick={onAbrir} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-stone-50">
      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${T.clase}`}>{T.t}</span>
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate text-sm font-medium">{m.descripcion}</p>
        <p className="truncate text-xs text-stone-500"><span className="font-mono">{m.folio}</span> · {fecha(m.fecha)}{!sinVehiculo && <> · <span className="font-mono text-marca">{m.codigo}</span> {[m.marca, m.modelo].filter(Boolean).join(' ') || m.activo_descripcion}{m.placa ? ` · ${m.placa}` : ''}</>}</p>
        <p className="truncate text-xs text-stone-500">Lo traía: {m.responsable ?? '—'}{m.cobrar_responsable ? ' · se le cobra' : ''}</p>
      </div>
      <span className="text-sm font-semibold tabular-nums">{pesos((m.monto ?? 0) + (m.deducible ?? 0) || null)}</span>
      <span className={`text-xs ${m.estado === 'pendiente' ? 'text-amber-700' : m.estado === 'en_tramite' ? 'text-sky-700' : 'text-emerald-700'}`}>{ESTADOS[m.estado]}</span>
    </button>
  )
}

/** Sección en la ficha del vehículo. */
export function MultasActivo({ activo }: { activo: ActivoMini }) {
  const { puedeResguardar } = useAuth()
  const [l, setL] = useState<Multa[] | null>(null)
  const [modal, setModal] = useState<{ m?: Multa } | null>(null)
  const cargar = () => supabase.from('v_multas_siniestros').select('*').eq('activo_id', activo.id).order('fecha', { ascending: false }).then(({ data }) => setL((data as Multa[]) ?? []))
  useEffect(() => { cargar() }, [activo.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!l) return null
  const total = l.reduce((s, m) => s + (m.monto ?? 0) + (m.deducible ?? 0), 0)
  return (
    <section className="tarjeta p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Gavel size={17} className="text-marca" />Multas y siniestros{l.length > 0 && <span className="text-xs font-normal text-stone-500">· {l.length} · {pesos(total)}</span>}</h2>
        {puedeResguardar && <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => setModal({})}><Plus size={14} />Registrar</button>}
      </div>
      {l.length === 0 ? <p className="text-sm text-stone-500">Sin multas ni siniestros registrados.</p>
        : <div className="-mx-5 divide-y divide-stone-100 border-t border-stone-100">{l.map(m => <Fila key={m.id} m={m} sinVehiculo onAbrir={() => setModal({ m })} />)}</div>}
      <MultaModal abierto={!!modal} onCerrar={() => setModal(null)} onGuardado={() => { setModal(null); cargar() }} multa={modal?.m} activoInicial={activo} />
    </section>
  )
}

/** Multas, infracciones y siniestros de todos los vehículos. */
export default function Multas() {
  const { puedeResguardar } = useAuth()
  const [l, setL] = useState<Multa[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState(''); const [tipo, setTipo] = useState(''); const [estado, setEstado] = useState('')
  const [modal, setModal] = useState<{ m?: Multa } | null>(null)
  const [ver, setVer] = useState<Multa | null>(null)
  const cargar = () => supabase.from('v_multas_siniestros').select('*').order('fecha', { ascending: false }).limit(2000).then(({ data, error }) => { if (error) setError(mensajeError(error)); setL((data as Multa[]) ?? []) })
  useEffect(() => { cargar() }, [])

  const vis = useMemo(() => { const t = q.trim().toLowerCase(); return (l ?? []).filter(m => (!tipo || m.tipo === tipo) && (!estado || m.estado === estado)
    && (!t || [m.folio, m.codigo, m.numero_economico, m.placa, m.responsable, m.descripcion, m.folio_externo, m.lugar].some(x => x?.toLowerCase().includes(t)))) }, [l, q, tipo, estado])
  const anio = new Date().getFullYear()
  const delAnio = (l ?? []).filter(m => new Date(m.fecha).getFullYear() === anio)
  const porPersona = useMemo(() => {
    const mp = new Map<string, { n: number; monto: number }>()
    for (const m of delAnio) { const k = m.responsable ?? 'Sin responsable'; const v = mp.get(k) ?? { n: 0, monto: 0 }; mp.set(k, { n: v.n + 1, monto: v.monto + (m.monto ?? 0) + (m.deducible ?? 0) }) }
    return [...mp.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5)
  }, [delAnio])

  return (
    <div>
      <Encabezado titulo="Multas y siniestros" sub="Infracciones, choques y robos de cada vehículo, con quién lo traía según los resguardos. Se suman al costo por vehículo."
        acciones={puedeResguardar && <button className="btn-primario" onClick={() => setModal({})}><Plus size={16} />Registrar</button>} />
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      {!l ? <Cargando /> : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="tarjeta p-4"><CarFront size={18} className="text-marca" /><p className="cifra mt-1 text-3xl font-semibold">{delAnio.length}</p><p className="text-[11px] uppercase tracking-wider text-stone-500">En {anio}</p></div>
            <div className="tarjeta p-4"><Gavel size={18} className="text-amber-600" /><p className="cifra mt-1 text-3xl font-semibold">{pesos(delAnio.reduce((s, m) => s + (m.monto ?? 0) + (m.deducible ?? 0), 0))}</p><p className="text-[11px] uppercase tracking-wider text-stone-500">Costo {anio}</p></div>
            <div className="tarjeta p-4"><Siren size={18} className="text-red-600" /><p className="cifra mt-1 text-3xl font-semibold">{(l ?? []).filter(m => m.estado === 'pendiente' || m.estado === 'en_tramite').length}</p><p className="text-[11px] uppercase tracking-wider text-stone-500">Sin cerrar</p></div>
            <div className="tarjeta p-4"><p className="mb-1 flex items-center gap-1 text-[11px] uppercase tracking-wider text-stone-500"><ShieldAlert size={13} />Más incidentes {anio}</p>
              {porPersona.length ? porPersona.map(([k, v]) => <p key={k} className="flex justify-between gap-2 text-xs"><span className="truncate">{k}</span><span className="tabular-nums text-stone-500">{v.n}</span></p>) : <p className="text-xs text-stone-400">—</p>}</div>
          </div>
          <div className="tarjeta overflow-hidden">
            <div className="flex flex-wrap gap-2 border-b border-stone-200 p-3">
              <label className="relative min-w-0 flex-1 basis-60"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input className="campo !pl-9" placeholder="Folio, código, No. económico, placa, responsable…" value={q} onChange={e => setQ(e.target.value)} /></label>
              <select className="campo w-auto" value={tipo} onChange={e => setTipo(e.target.value)}><option value="">Todos los tipos</option>{(Object.keys(TIPOS_MULTA) as Tipo[]).map(k => <option key={k} value={k}>{TIPOS_MULTA[k].t}</option>)}</select>
              <select className="campo w-auto" value={estado} onChange={e => setEstado(e.target.value)}><option value="">Todos los estados</option>{(Object.keys(ESTADOS) as Estado[]).map(k => <option key={k} value={k}>{ESTADOS[k]}</option>)}</select>
            </div>
            {vis.length === 0 ? <Vacio titulo={l.length ? 'Nada con esos filtros' : 'Sin registros'} texto={l.length ? undefined : 'Registra aquí las multas, infracciones, choques o robos de los vehículos.'} />
              : <div className="divide-y divide-stone-100">{vis.map(m => <Fila key={m.id} m={m} onAbrir={() => setVer(m)} />)}</div>}
          </div>
        </>
      )}
      <MultaModal abierto={!!modal} onCerrar={() => setModal(null)} onGuardado={() => { setModal(null); cargar() }} multa={modal?.m} />
      {ver && <Detalle m={ver} onCerrar={() => setVer(null)} onEditar={puedeResguardar ? () => { setModal({ m: ver }); setVer(null) } : undefined} />}
    </div>
  )
}

function Detalle({ m, onCerrar, onEditar }: { m: Multa; onCerrar: () => void; onEditar?: () => void }) {
  const [archivo, setArchivo] = useState<string | null>(null)
  useEffect(() => { if (m.archivo_path) urlFirmada(m.archivo_path).then(u => setArchivo(u || null)) }, [m.archivo_path])
  const D = ({ k, v }: { k: string; v: React.ReactNode }) => <div><p className="text-[11px] uppercase tracking-wider text-stone-500">{k}</p><p className="text-sm">{v || '—'}</p></div>
  return (
    <Modal abierto titulo={`${m.folio} · ${TIPOS_MULTA[m.tipo].t}`} onCerrar={onCerrar} ancho="max-w-2xl">
      <div className="space-y-4">
        <p className="text-sm"><Link to={`/activos/${m.activo_id}`} className="font-mono text-marca hover:underline">{m.codigo}</Link> · {[m.marca, m.modelo].filter(Boolean).join(' ') || m.activo_descripcion}{m.placa ? ` · ${m.placa}` : ''} · {m.empresa}</p>
        <p className="text-sm">{m.descripcion}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <D k="Fecha" v={new Date(m.fecha).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })} /><D k="Lugar" v={m.lugar} /><D k="Lo traía" v={m.responsable} />
          <D k="Folio / siniestro" v={m.folio_externo} /><D k="Autoridad / aseguradora" v={m.autoridad} /><D k="Estado" v={ESTADOS[m.estado]} />
          <D k="Monto" v={pesos(m.monto)} /><D k="Deducible" v={pesos(m.deducible)} /><D k="Se cobra al responsable" v={m.cobrar_responsable ? 'Sí' : 'No'} />
        </div>
        {m.notas && <p className="text-xs text-stone-500">{m.notas}</p>}
        {m.fotos?.length > 0 && <div className="grid grid-cols-3 gap-2">{m.fotos.map((u, i) => <a key={i} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" /></a>)}</div>}
        <div className="flex flex-wrap justify-end gap-2">
          {archivo && <a className="btn-sec" href={archivo} target="_blank" rel="noreferrer"><FileText size={16} />{m.archivo_nombre ?? 'Documento'}</a>}
          {onEditar && <button className="btn-primario" onClick={onEditar}>Editar</button>}
        </div>
      </div>
    </Modal>
  )
}
