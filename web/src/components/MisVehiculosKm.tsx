import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Camera, Gauge, Check, Sparkles, CarFront } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { leerOdometro } from '../lib/ia'
import { fecha } from '../lib/hooks'
import { Aviso } from './ui'

type V = { activo_id: string; codigo: string; descripcion: string; marca: string | null; modelo: string | null; placa: string | null; km_actual: number | null; km_fecha: string | null; dias_sin_km: number | null }
const n = (x: number | null | undefined) => x == null ? '—' : Math.round(x).toLocaleString('es-MX')

/** "Mis vehículos": el responsable toma la foto del tablero y la IA lee el kilometraje (se confirma antes de guardar). */
export default function MisVehiculosKm({ resaltar = false }: { resaltar?: boolean }) {
  const [lista, setLista] = useState<V[] | null>(null)
  const cargar = () => { supabase.rpc('mis_vehiculos_km').then(({ data }) => setLista((data as V[]) ?? [])) }
  useEffect(cargar, [])
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { if (resaltar && lista?.length) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [resaltar, lista])
  if (!lista?.length) return null
  return (
    <section ref={ref} className={`tarjeta mb-6 p-5 ${resaltar ? 'ring-2 ring-marca' : ''}`}>
      <h2 className="mb-1 flex items-center gap-2 font-semibold"><Gauge size={17} className="text-marca" />Kilometraje de tu vehículo</h2>
      <p className="mb-4 text-sm text-stone-500">Una vez por semana toma la foto del tablero; con eso el sistema calcula cuándo le toca servicio.</p>
      <div className="space-y-3">{lista.map(v => <Uno key={v.activo_id} v={v} onListo={cargar} />)}</div>
    </section>
  )
}

function Uno({ v, onListo }: { v: V; onListo: () => void }) {
  const cam = useRef<HTMLInputElement>(null)
  const [leyendo, setLeyendo] = useState(false); const [km, setKm] = useState(''); const [ia, setIa] = useState<string>('')
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [g, setG] = useState(false)
  const vencido = v.km_fecha == null || (v.dias_sin_km ?? 99) >= 7
  async function foto(f?: File | null) {
    if (!f) return
    setErr(''); setOk(''); setIa(''); setLeyendo(true)
    try {
      const r = await leerOdometro(f)
      if (r.km) { setKm(String(r.km)); setIa(`Leí ${n(r.km)} ${r.unidad === 'mi' ? 'km (convertido de millas)' : 'km'}${r.confianza === 'baja' ? ' · revísalo bien' : ''}. Confirma y guarda.`) }
      else setErr('No alcancé a leer el odómetro. Toma la foto más de cerca y con luz, o escríbelo.')
    } catch (e) { setErr((e as Error).message) } finally { setLeyendo(false); if (cam.current) cam.current.value = '' }
  }
  async function guardar() {
    const val = Number(km.replace(/[,\s]/g, ''))
    if (!(val > 0)) return setErr('Escribe el kilometraje.')
    setG(true); setErr('')
    const { error } = await supabase.rpc('registrar_km_vehiculo', { p_activo: v.activo_id, p_km: val, p_nota: ia ? 'Foto del tablero (leída con IA)' : null })
    setG(false)
    if (error) return setErr(mensajeError(error))
    setOk('¡Listo! Kilometraje guardado.'); setKm(''); setIa(''); onListo()
  }
  return (
    <div className={`rounded-xl border p-3 ${vencido ? 'border-amber-300 bg-amber-50/40' : 'border-stone-200'}`}>
      <div className="flex flex-wrap items-center gap-3">
        <CarFront size={20} className="shrink-0 text-marca" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{[v.marca, v.modelo].filter(Boolean).join(' ') || v.descripcion}</p>
          <p className="text-xs text-stone-500"><span className="font-mono">{v.codigo}</span>{v.placa ? ` · ${v.placa}` : ''} · Último: {v.km_actual != null ? `${n(v.km_actual)} km, ${fecha(v.km_fecha)}` : 'sin registrar'}</p>
        </div>
        <button className={vencido ? 'btn-primario' : 'btn-sec'} disabled={leyendo} onClick={() => cam.current?.click()}><Camera size={16} />{leyendo ? 'Leyendo…' : 'Foto del tablero'}</button>
        <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => foto(e.target.files?.[0])} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input className="campo !w-40 !py-1.5" inputMode="numeric" placeholder="O escríbelo: 48250" value={km} onChange={e => setKm(e.target.value)} />
        {km && <button className="btn-primario !py-1.5 text-sm" disabled={g} onClick={guardar}><Check size={15} />{g ? 'Guardando…' : 'Guardar km'}</button>}
      </div>
      {ia && <p className="mt-2 flex items-center gap-1.5 text-xs text-marca"><Sparkles size={13} />{ia}</p>}
      {ok && <p className="mt-2 text-xs text-emerald-700">{ok}</p>}
      {err && <div className="mt-2"><Aviso>{err}</Aviso></div>}
    </div>
  )
}

const NOMBRE_DOC: Record<string, string> = { poliza_seguro: 'Póliza de seguro', tarjeta_circulacion: 'Tarjeta de circulación', revista_vehicular: 'Revista vehicular', tenencia: 'Tenencia / refrendo', verificacion: 'Verificación', garantia: 'Garantía', calibracion: 'Calibración', permiso: 'Permiso' }

/** Documentos de mis vehículos/equipos que vencen en 15 días o ya vencieron. */
export function MisDocumentosPorVencer() {
  const [l, setL] = useState<{ documento_id: string; activo_id: string; codigo: string; tipo: string; fecha_vencimiento: string; dias: number }[] | null>(null)
  useEffect(() => { supabase.rpc('mis_documentos_por_vencer').then(({ data }) => setL((data as typeof l) ?? [])) }, [])
  if (!l?.length) return null
  return (
    <section className="tarjeta mb-6 border-amber-300 p-4">
      <h2 className="mb-2 text-sm font-semibold text-amber-800">Documentos de tu vehículo por vencer</h2>
      <ul className="space-y-1.5">{l.map(d => (
        <li key={d.documento_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link to={`/activos/${d.activo_id}`} className="hover:text-marca">{NOMBRE_DOC[d.tipo] ?? 'Documento'} · <span className="font-mono text-xs">{d.codigo}</span></Link>
          <span className={`text-xs font-medium ${d.dias < 0 ? 'text-red-600' : 'text-amber-700'}`}>{d.dias < 0 ? `Venció hace ${-d.dias} día(s)` : d.dias === 0 ? 'Vence hoy' : `Vence en ${d.dias} día(s)`}</span>
        </li>))}</ul>
      <p className="mt-2 text-[11px] text-stone-500">Avísale a TICS o llévalo a renovar; cuando se registre el nuevo, este aviso desaparece.</p>
    </section>
  )
}
