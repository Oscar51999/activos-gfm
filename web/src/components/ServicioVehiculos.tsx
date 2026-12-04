import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Gauge, Wrench, Check, Settings2, CarFront, AlertOctagon, Hourglass, CircleCheck, CircleHelp } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fecha } from '../lib/hooks'
import { Cargando, Vacio, Modal, Campo, Aviso } from './ui'
import FotoActivo from './FotoActivo'

export type Servicio = {
  activo_id: string; codigo: string; descripcion: string; empresa_id: string; empresa: string; numero_economico: string | null; placa: string | null
  responsable: string | null; categoria: string; marca: string | null; modelo: string | null; foto_principal: string | null; modelo_foto: string | null
  km_actual: number | null; km_fecha: string | null; km_dia: number | null; servicio_fecha: string | null; servicio_km: number | null
  cada_km: number; cada_dias: number; proximo_km: number | null; km_restantes: number | null; dias_por_km: number | null; dias_por_tiempo: number
  dias_restantes: number; motivo: 'km' | 'tiempo'; fecha_estimada: string; estado: 'vencido' | 'proximo' | 'ok' | 'sin_km'
}
const n = (x: number | null | undefined) => x == null ? '—' : Math.round(x).toLocaleString('es-MX')
export const ESTADO_SERV = {
  vencido: { t: 'Vencido', c: 'text-red-600', b: 'bg-red-500', ring: 'ring-red-300' },
  proximo: { t: 'Próximo', c: 'text-amber-600', b: 'bg-amber-400', ring: 'ring-amber-300' },
  ok: { t: 'Al día', c: 'text-emerald-600', b: 'bg-emerald-400', ring: 'ring-emerald-200' },
  sin_km: { t: 'Sin kilometraje', c: 'text-stone-500', b: 'bg-stone-300', ring: 'ring-stone-200' },
}
/** "Faltan 20 días", "Hoy", "Vencido hace 3 días" */
export function textoDias(s: Pick<Servicio, 'dias_restantes' | 'km_restantes'>) {
  if ((s.km_restantes ?? 1) <= 0) return 'Ya le toca'
  if (s.dias_restantes < 0) return `Vencido hace ${-s.dias_restantes} día${s.dias_restantes === -1 ? '' : 's'}`
  if (s.dias_restantes === 0) return 'Le toca hoy'
  return `Faltan ${s.dias_restantes} día${s.dias_restantes === 1 ? '' : 's'}`
}

/** Cuenta regresiva de servicio de toda la flotilla, calculada con el kilometraje que se va registrando. */
export default function ServicioVehiculos({ q }: { q: string }) {
  const { puedeEditar, puedeCapturar, esAdmin, esSuper } = useAuth()
  const [lista, setLista] = useState<Servicio[] | null>(null)
  const [regla, setRegla] = useState<{ km: number; dias: number } | null>(null)
  const [filtro, setFiltro] = useState<Servicio['estado'] | ''>('')
  const [km, setKm] = useState<Servicio | null>(null)
  const [hecho, setHecho] = useState<Servicio | null>(null)
  const [cfg, setCfg] = useState(false)
  const cargar = () => {
    supabase.from('v_servicio_vehiculos').select('*').order('dias_restantes').limit(2000).then(({ data }) => setLista((data as Servicio[]) ?? []))
    supabase.rpc('servicio_regla').then(({ data }) => data && setRegla(data as { km: number; dias: number }))
  }
  useEffect(cargar, [])

  const orden = { vencido: 0, proximo: 1, ok: 2, sin_km: 3 }
  const vis = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (lista ?? []).filter(s => (!filtro || s.estado === filtro)
      && (!t || [s.codigo, s.descripcion, s.marca, s.modelo, s.numero_economico, s.placa, s.responsable, s.empresa].some(x => x?.toLowerCase().includes(t))))
      .sort((a, b) => orden[a.estado] - orden[b.estado] || a.dias_restantes - b.dias_restantes)
  }, [lista, filtro, q]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!lista) return <Cargando />
  const cuenta = (e: Servicio['estado']) => lista.filter(s => s.estado === e).length

  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([['vencido', 'Ya les toca', AlertOctagon], ['proximo', 'En 15 días o menos', Hourglass], ['ok', 'Al día', CircleCheck], ['sin_km', 'Sin kilometraje', CircleHelp]] as const).map(([e, t, I]) => (
          <button key={e} onClick={() => setFiltro(x => x === e ? '' : e)} className={`tarjeta p-4 text-left transition hover:border-marca/50 ${filtro === e ? 'ring-2 ring-marca' : ''}`}>
            <I size={18} className={cuenta(e) ? ESTADO_SERV[e].c : 'text-stone-400'} />
            <p className={`cifra mt-2 text-3xl font-semibold ${cuenta(e) && e !== 'ok' && e !== 'sin_km' ? ESTADO_SERV[e].c : ''}`}>{cuenta(e)}</p>
            <p className="text-[11px] uppercase tracking-wider text-stone-500">{t}</p>
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-stone-600">
        <Gauge size={16} className="text-marca" />
        <span className="min-w-0 flex-1">Los días se calculan con los km que se registran (checklist, combustible, viajes o captura). Regla general: servicio cada <b>{n(regla?.km ?? 10000)} km</b> o cada <b>{regla?.dias ?? 180} días</b>, lo que llegue primero. Si el vehículo tiene su propio plan en "Planes", se usa ese.</span>
        {(esAdmin || esSuper) && <button className="btn-sec !py-1.5 text-xs" onClick={() => setCfg(true)}><Settings2 size={14} />Cambiar regla</button>}
      </div>

      {vis.length === 0 ? <div className="tarjeta"><Vacio titulo={lista.length ? 'Nada con esos filtros' : 'No hay vehículos'} texto={lista.length ? undefined : 'Los vehículos aparecen aquí en cuanto se dan de alta.'} /></div> : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {vis.map(s => {
            const E = ESTADO_SERV[s.estado]
            const desde = s.servicio_km ?? (s.proximo_km != null ? s.proximo_km - s.cada_km : null)
            const av = s.km_actual != null && desde != null ? Math.min(1, Math.max(0, (s.km_actual - desde) / s.cada_km)) : Math.min(1, Math.max(0, 1 - s.dias_por_tiempo / s.cada_dias))
            return (
              <article key={s.activo_id} className={`tarjeta flex flex-col gap-3 p-4 ${s.estado === 'vencido' ? 'ring-1 ' + E.ring : ''}`}>
                <div className="flex items-start gap-3">
                  <FotoActivo foto={s.foto_principal} fotoModelo={s.modelo_foto} categoria={s.categoria} className="h-12 w-14 shrink-0 rounded-lg" icono={18} />
                  <Link to={`/activos/${s.activo_id}`} className="min-w-0 flex-1">
                    <p className="font-mono text-[11px] text-marca">{s.codigo}{s.numero_economico ? ` · ${s.numero_economico}` : ''}{s.placa ? ` · ${s.placa}` : ''}</p>
                    <p className="truncate text-sm font-medium">{[s.marca, s.modelo].filter(Boolean).join(' ') || s.descripcion}</p>
                    <p className="truncate text-xs text-stone-500">{s.responsable || 'Sin responsable'} · {s.empresa}</p>
                  </Link>
                  <div className="shrink-0 text-right">
                    {s.estado === 'sin_km'
                      ? <p className="text-xs font-medium text-stone-500">Falta registrar km</p>
                      : <><p className={`cifra text-2xl font-semibold leading-none ${E.c}`}>{(s.km_restantes ?? 1) <= 0 || s.dias_restantes <= 0 ? '¡Ya!' : s.dias_restantes}</p>
                        <p className="text-[10px] uppercase tracking-wider text-stone-500">{(s.km_restantes ?? 1) <= 0 || s.dias_restantes <= 0 ? 'toca servicio' : s.dias_restantes === 1 ? 'día' : 'días'}</p></>}
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between gap-2 text-[11px]"><span className={`font-medium ${E.c}`}>{s.estado === 'sin_km' ? `Por tiempo: ${textoDias(s)}` : textoDias(s)}</span>
                    <span className="text-stone-500">{s.km_actual != null ? `${n(s.km_actual)} / ${n(s.proximo_km)} km` : `≈ ${fecha(s.fecha_estimada)}`}</span></div>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-stone-100"><span className={`block h-full rounded-full ${E.b}`} style={{ width: `${Math.round(av * 100)}%` }} /></span>
                </div>
                <dl className="grid grid-cols-3 gap-2 text-[11px]">
                  <div><dt className="text-stone-500">Recorre</dt><dd className="cifra font-medium">{s.km_dia != null ? `${n(s.km_dia)} km/día` : '—'}</dd></div>
                  <div><dt className="text-stone-500">Faltan</dt><dd className="cifra font-medium">{s.km_restantes != null ? `${n(Math.max(0, s.km_restantes))} km` : '—'}</dd></div>
                  <div><dt className="text-stone-500">{s.dias_restantes < 0 ? 'Le tocaba' : 'Fecha estimada'}</dt><dd className="font-medium">{fecha(s.fecha_estimada)}</dd></div>
                </dl>
                <p className="text-[11px] text-stone-500">
                  {s.km_fecha ? `Último km: ${fecha(s.km_fecha)}` : 'Sin lecturas de km'} · Último servicio: {s.servicio_fecha ? `${fecha(s.servicio_fecha)}${s.servicio_km != null ? ` a ${n(s.servicio_km)} km` : ''}` : 'sin registro'}
                  {s.km_actual != null && s.km_dia == null && ' · Con dos lecturas en días distintos se calcula el ritmo.'}
                  {s.estado !== 'sin_km' && ` · Manda ${s.motivo === 'km' ? 'el kilometraje' : 'el tiempo'}.`}
                </p>
                <div className="mt-auto flex flex-wrap gap-2">
                  {puedeCapturar && <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => setKm(s)}><Gauge size={14} />Registrar km</button>}
                  {puedeEditar && <button className={`${s.estado === 'vencido' || s.estado === 'proximo' ? 'btn-primario' : 'btn-sec'} !px-3 !py-1.5 text-xs`} onClick={() => setHecho(s)}><Wrench size={14} />Servicio hecho</button>}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {km && <RegistrarKm s={km} onCerrar={() => setKm(null)} onListo={() => { setKm(null); cargar() }} />}
      {hecho && <ServicioHecho s={hecho} onCerrar={() => setHecho(null)} onListo={() => { setHecho(null); cargar() }} />}
      {cfg && regla && <Regla regla={regla} onCerrar={() => setCfg(false)} onListo={() => { setCfg(false); cargar() }} />}
    </div>
  )
}

function RegistrarKm({ s, onCerrar, onListo }: { s: Servicio; onCerrar: () => void; onListo: () => void }) {
  const [v, setV] = useState(''); const [err, setErr] = useState(''); const [g, setG] = useState(false)
  async function guardar() {
    const val = Number(v)
    if (!v || !(val >= 0)) return setErr('Escribe el kilometraje del odómetro.')
    if (s.km_actual != null && val < s.km_actual) return setErr(`No puede ser menor que el último registrado (${n(s.km_actual)} km).`)
    setG(true)
    const { error } = await supabase.from('lecturas').insert({ activo_id: s.activo_id, empresa_id: s.empresa_id, tipo: 'km', valor: val })
    if (!error) await supabase.from('activo_vehiculo').upsert({ activo_id: s.activo_id, kilometraje: val }, { onConflict: 'activo_id' })
    setG(false)
    if (error) return setErr(mensajeError(error))
    onListo()
  }
  return (
    <Modal abierto titulo="Registrar kilometraje" onCerrar={onCerrar} ancho="max-w-sm">
      <div className="space-y-4">
        <p className="flex items-center gap-2 text-sm text-stone-600"><CarFront size={16} className="text-marca" />{s.codigo} · {[s.marca, s.modelo].filter(Boolean).join(' ') || s.descripcion}</p>
        <Campo label="Odómetro (km)"><input className="campo" type="number" inputMode="numeric" min="0" autoFocus value={v} onChange={e => setV(e.target.value)} placeholder={s.km_actual != null ? `Último: ${n(s.km_actual)}` : 'Ej. 48250'} /></Campo>
        {err && <Aviso>{err}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={g} onClick={guardar}><Check size={15} />{g ? 'Guardando…' : 'Guardar'}</button></div>
      </div>
    </Modal>
  )
}

function ServicioHecho({ s, onCerrar, onListo }: { s: Servicio; onCerrar: () => void; onListo: () => void }) {
  const [f, setF] = useState({ km: s.km_actual != null ? String(Math.round(s.km_actual)) : '', fecha: new Date().toISOString().slice(0, 10), nota: '', costo: '' })
  const [err, setErr] = useState(''); const [g, setG] = useState(false)
  async function guardar() {
    const val = Number(f.km)
    if (!f.km || !(val >= 0)) return setErr('Escribe el kilometraje con el que se hizo el servicio.')
    setG(true)
    const { error } = await supabase.rpc('registrar_servicio_vehiculo', { p_activo: s.activo_id, p_km: val, p_fecha: f.fecha, p_nota: f.nota || null, p_costo: f.costo ? Number(f.costo.replace(/[$,\s]/g, '')) || null : null })
    setG(false)
    if (error) return setErr(mensajeError(error))
    onListo()
  }
  return (
    <Modal abierto titulo="Registrar servicio hecho" onCerrar={onCerrar} ancho="max-w-md">
      <div className="space-y-4">
        <p className="text-sm text-stone-600">{s.codigo} · {[s.marca, s.modelo].filter(Boolean).join(' ') || s.descripcion}. La cuenta vuelve a empezar desde este kilometraje y esta fecha.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Kilometraje del servicio *"><input className="campo" type="number" inputMode="numeric" min="0" autoFocus value={f.km} onChange={e => setF({ ...f, km: e.target.value })} /></Campo>
          <Campo label="Fecha"><input className="campo" type="date" value={f.fecha} max={new Date().toISOString().slice(0, 10)} onChange={e => setF({ ...f, fecha: e.target.value })} /></Campo>
          <Campo label="Costo ($)"><input className="campo" inputMode="decimal" placeholder="Opcional" value={f.costo} onChange={e => setF({ ...f, costo: e.target.value })} /></Campo>
          <Campo label="Qué se hizo / taller"><input className="campo" value={f.nota} onChange={e => setF({ ...f, nota: e.target.value })} placeholder="Cambio de aceite y filtros en agencia…" /></Campo>
        </div>
        {err && <Aviso>{err}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" disabled={g} onClick={guardar}><Check size={15} />{g ? 'Guardando…' : 'Guardar'}</button></div>
      </div>
    </Modal>
  )
}

function Regla({ regla, onCerrar, onListo }: { regla: { km: number; dias: number }; onCerrar: () => void; onListo: () => void }) {
  const [f, setF] = useState({ km: String(regla.km), dias: String(regla.dias) }); const [err, setErr] = useState('')
  async function guardar() {
    const km = Math.round(Number(f.km)), dias = Math.round(Number(f.dias))
    if (!(km >= 500 && km <= 100000) || !(dias >= 15 && dias <= 730)) return setErr('Usa entre 500 y 100,000 km, y entre 15 y 730 días.')
    const { error } = await supabase.rpc('servicio_regla', { p_km: km, p_dias: dias })
    if (error) return setErr(mensajeError(error))
    onListo()
  }
  return (
    <Modal abierto titulo="Regla general de servicio" onCerrar={onCerrar} ancho="max-w-sm">
      <div className="space-y-4">
        <p className="text-sm text-stone-600">Aplica a los vehículos que no tienen un plan propio. Lo que llegue primero manda.</p>
        <div className="grid grid-cols-2 gap-3">
          <Campo label="Cada (km)"><input className="campo" type="number" value={f.km} onChange={e => setF({ ...f, km: e.target.value })} /></Campo>
          <Campo label="O cada (días)"><input className="campo" type="number" value={f.dias} onChange={e => setF({ ...f, dias: e.target.value })} /></Campo>
        </div>
        {err && <Aviso>{err}</Aviso>}
        <div className="flex justify-end gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button><button className="btn-primario" onClick={guardar}><Check size={15} />Guardar</button></div>
      </div>
    </Modal>
  )
}
