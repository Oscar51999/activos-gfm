import { useEffect, useRef, useState } from 'react'
import { OpcionesUbicacion } from '../components/OpcionesUbicacion'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { SelectorPrestamo } from '../components/Prestamo'
import { Search, X, Plus } from 'lucide-react'
import { supabase, mensajeError, TIPOS_MOV, BUCKET, type TipoMov, type Estatus } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLista, nombreEmpleado } from '../lib/hooks'
import { Encabezado, Campo, Aviso, EstatusBadge, Regreso } from '../components/ui'
import FirmaPad, { type FirmaPadRef } from '../components/FirmaPad'
import { revisarRequisitos, type Falta } from '../lib/requisitos'
import { IdCard, Camera } from 'lucide-react'
import { fotoADataUrl } from '../components/Buscadores'
import { EntregaVehiculoForm, entregaVacia, LADOS, type Entrega } from '../components/EntregaVehiculo'
import { tipoEquipo } from '../lib/mantenimiento'

type Act = { id: string; codigo: string; descripcion: string; estatus: Estatus; serie: string | null; numero_economico: string | null
  responsable: string | null; ubicacion: string | null; empresa_id: string; marca: string | null; modelo: string | null; categoria?: string | null; es_vehiculo?: boolean | null }

const ELEGIBLES: Record<TipoMov, Estatus[]> = {
  asignacion: ['disponible'],
  devolucion: ['asignado'],
  traspaso: ['disponible', 'asignado', 'mantenimiento'],
}

const AYUDA: Record<TipoMov, string> = {
  asignacion: 'Entrega de activos disponibles a un empleado. Quedan como "Asignado" bajo su resguardo.',
  devolucion: 'El empleado regresa activos. Quedan "Disponible" en la ubicación que elijas.',
  traspaso: 'Cambia la ubicación o el responsable de activos que ya están en uso.',
}

export default function MovimientoNuevo() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const { perfil, esAdmin } = useAuth()
  const empresas = useLista('empresas')
  const ubicaciones = useLista('ubicaciones', 'id,nombre,empresa_id,tipo,general')
  const empleados = useLista('empleados', 'id,nombres,apellidos,empresa_id,puesto,codigo', 'nombres')

  const [tipo, setTipo] = useState<TipoMov>((sp.get('tipo') as TipoMov) || 'asignacion')
  const [empresa, setEmpresa] = useState('')
  const [sel, setSel] = useState<Act[]>([])
  const [estados, setEstados] = useState<Record<string, string>>({})
  const [fotosEstado, setFotosEstado] = useState<Record<string, string[]>>({})
  const [entregas, setEntregas] = useState<Record<string, Entrega>>({})
  const esVeh = (a: Act) => tipoEquipo(a.categoria, a.es_vehiculo) === 'vehiculo'
  const [busca, setBusca] = useState('')
  const [resultados, setResultados] = useState<Act[]>([])
  const [aEmpleado, setAEmpleado] = useState('')
  const [aUbicacion, setAUbicacion] = useState('')
  const [entrega, setEntrega] = useState(perfil?.nombre ?? '')
  const [recibe, setRecibe] = useState('')
  const [notas, setNotas] = useState('')
  const [fechaDev, setFechaDev] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [faltas, setFaltas] = useState<Falta[]>([])
  const [autorizo, setAutorizo] = useState(false)
  const firmaRecibe = useRef<FirmaPadRef>(null)
  const firmaEntrega = useRef<FirmaPadRef>(null)

  // activo(s) precargados desde la ficha
  useEffect(() => {
    const ids = sp.get('activos')
    if (!ids) return
    supabase.from('v_activos').select('*').in('id', ids.split(',')).then(({ data }) => {
      const a = (data as Act[]) ?? []
      const t = (sp.get('tipo') as TipoMov) || 'asignacion'
      const ok = a.filter(x => x.empresa_id === a[0]?.empresa_id && ELEGIBLES[t].includes(x.estatus))
      if (a.length) { setEmpresa(a[0].empresa_id); setSel(ok) }
    })
  }, [sp])

  // empresa y empleado precargados desde la ficha de empresa o de empleado
  useEffect(() => {
    if (sp.get('empresa')) setEmpresa(sp.get('empresa')!)
    if (sp.get('empleado')) setAEmpleado(sp.get('empleado')!)
  }, [sp])

  useEffect(() => { if (!empresa && empresas.items.length === 1) setEmpresa(empresas.items[0].id) }, [empresas.items, empresa])

  // al cambiar tipo, quitar seleccionados que ya no aplican
  useEffect(() => { setSel(s => s.filter(a => ELEGIBLES[tipo].includes(a.estatus))) }, [tipo])

  // nombre de quien recibe
  useEffect(() => {
    if (tipo === 'devolucion') { setRecibe(perfil?.nombre ?? ''); return }
    const e = empleados.items.find(x => x.id === aEmpleado)
    setRecibe(e ? nombreEmpleado(e as never) : '')
  }, [aEmpleado, tipo, empleados.items, perfil])

  useEffect(() => {
    if (tipo === 'devolucion') {
      const r = sel.map(a => a.responsable).filter(Boolean)
      if (r.length && r.every(x => x === r[0])) setEntrega(r[0]!)
    } else setEntrega(perfil?.nombre ?? '')
  }, [tipo, sel, perfil])

  // búsqueda de activos elegibles
  useEffect(() => {
    if (!empresa) { setResultados([]); return }
    const t = busca.replace(/[%,()"]/g, ' ').trim()
    const h = setTimeout(async () => {
      let q = supabase.from('v_activos').select('*').eq('empresa_id', empresa).in('estatus', ELEGIBLES[tipo]).order('codigo').limit(20)
      if (t) q = q.or(`codigo.ilike.%${t}%,descripcion.ilike.%${t}%,serie.ilike.%${t}%,numero_economico.ilike.%${t}%,responsable.ilike.%${t}%`)
      const { data } = await q
      setResultados((data as Act[]) ?? [])
    }, 250)
    return () => clearTimeout(h)
  }, [busca, empresa, tipo])

  // calificación del operador: ¿tiene la licencia o DC-3 que piden estos equipos?
  useEffect(() => {
    setAutorizo(false)
    if (tipo === 'devolucion' || !aEmpleado || !sel.length) { setFaltas([]); return }
    revisarRequisitos(sel.map(a => a.id), aEmpleado).then(setFaltas)
  }, [tipo, aEmpleado, sel])
  const bloqueado = faltas.some(f => f.bloquea) && !autorizo

  const yaSel = new Set(sel.map(a => a.id))

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!sel.length) { setError('Agrega al menos un activo.'); return }
    if (tipo === 'asignacion' && !aEmpleado) { setError('Elige a quién se le entrega.'); return }
    const vehs = sel.filter(esVeh)
    const sinKm = vehs.filter(a => !entregas[a.id]?.km)
    if (sinKm.length) { setError(`Captura el kilometraje de ${sinKm.map(a => a.codigo).join(', ')} (${tipo === 'devolucion' ? 'recepción' : 'entrega'} del vehículo).`); return }
    const sinFotos = vehs.filter(a => Object.keys(entregas[a.id]?.fotos ?? {}).length < LADOS.length)
    if (sinFotos.length && !confirm(`Faltan fotos de los 4 lados en ${sinFotos.map(a => a.codigo).join(', ')}. Sin fotos no hay cómo probar golpes previos. ¿Guardar de todos modos?`)) return
    if (bloqueado) { setError('La persona no tiene el documento vigente que pide este equipo. Agrégalo en su expediente o pide a un administrador que autorice.'); return }
    if (tipo === 'asignacion' && firmaRecibe.current?.vacio()) {
      if (!confirm('No hay firma de quien recibe. ¿Guardar de todos modos? Podrás firmar después desde la carta.')) return
    }
    setGuardando(true)
    try {
      const { data: id, error } = await supabase.rpc('registrar_movimiento', {
        p_tipo: tipo, p_empresa: empresa, p_activos: sel.map(a => a.id),
        p_a_empleado: aEmpleado || null, p_a_ubicacion: aUbicacion || null,
        p_entrega_nombre: entrega, p_recibe_nombre: recibe, p_notas: autorizo && faltas.length ? [notas, `Autorizado por ${perfil?.nombre} sin: ${[...new Set(faltas.map(f => f.requisito))].join(', ')}`].filter(Boolean).join(' · ') : notas, p_estados: estados,
      })
      if (error) throw error
      const cambios: Record<string, string> = {}
      for (const [k, pad] of [['firma_recibe', firmaRecibe], ['firma_entrega', firmaEntrega]] as const) {
        const b = await pad.current?.blob()
        if (!b) continue
        const path = `${empresa}/movimientos/${id}/${k}.png`
        const up = await supabase.storage.from(BUCKET).upload(path, b, { contentType: 'image/png', upsert: true })
        if (!up.error) cambios[k] = path
      }
      if (fechaDev && tipo !== 'devolucion') cambios.fecha_devolucion = fechaDev
      if (Object.keys(cambios).length) await supabase.from('movimientos').update(cambios).eq('id', id)
      const conFotos = Object.fromEntries(Object.entries(fotosEstado).filter(([k, v]) => v.length && sel.some(a => a.id === k)))
      if (Object.keys(conFotos).length) await supabase.rpc('fotos_movimiento', { p_mov: id, p_fotos: conFotos })
      const ent = Object.fromEntries(sel.filter(esVeh).map(a => [a.id, entregas[a.id] ?? entregaVacia()]))
      if (Object.keys(ent).length) { const r = await supabase.rpc('entrega_vehiculo', { p_mov: id, p_datos: ent }); if (r.error) console.warn(r.error) }
      nav(`/resguardos/${id}`, { replace: true })
    } catch (err) {
      setError(mensajeError(err)); setGuardando(false)
    }
  }

  return (
    <form onSubmit={guardar}>
      <Regreso to="/resguardos" className="mb-3 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-tinta">Resguardos</Regreso>
      <Encabezado titulo="Nuevo movimiento" sub={AYUDA[tipo]} />

      <div className="mb-6 inline-flex rounded-lg border border-stone-300 bg-white p-1">
        {(Object.keys(TIPOS_MOV) as TipoMov[]).map(t => (
          <button key={t} type="button" onClick={() => setTipo(t)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${tipo === t ? 'bg-marca text-[#120D04] shadow-[0_0_18px_-4px_rgb(226_166_75/.8)]' : 'text-stone-600 hover:bg-stone-100'}`}>
            {TIPOS_MOV[t].verbo}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="tarjeta p-5">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <h2 className="font-semibold">Activos ({sel.length})</h2>
              <select className="campo w-auto" value={empresa} onChange={e => { setEmpresa(e.target.value); setSel([]); setAEmpleado(''); setAUbicacion('') }}>
                <option value="">— Empresa —</option>{empresas.items.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}
              </select>
            </div>

            {sel.length > 0 && (
              <ul className="mb-4 divide-y divide-stone-100 rounded-lg border border-stone-200">
                {sel.map(a => (
                  <li key={a.id} className="grid gap-2 p-3 sm:grid-cols-[1fr_14rem_auto] sm:items-center">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium"><span className="font-mono text-xs text-stone-500">{a.codigo}</span> · {a.descripcion}</p>
                      <p className="truncate text-xs text-stone-500">{[a.serie && `S/N ${a.serie}`, a.responsable, a.ubicacion].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input className="campo py-1.5 text-xs" placeholder="Estado físico (opcional)" value={estados[a.id] ?? ''}
                        onChange={e => setEstados(s => ({ ...s, [a.id]: e.target.value }))} />
                      <label className="relative grid h-8 w-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-stone-300 text-stone-500 hover:border-marca hover:text-marca" title="Fotos del estado (hasta 4)">
                        <Camera size={15} />{(fotosEstado[a.id]?.length ?? 0) > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-marca px-1 text-[10px] font-bold text-[#120D04]">{fotosEstado[a.id].length}</span>}
                        <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={async e => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; const urls = await Promise.all(fs.map(f => fotoADataUrl(f, 900, 0.7))); setFotosEstado(s => ({ ...s, [a.id]: [...(s[a.id] ?? []), ...urls].slice(0, 4) })) }} />
                      </label>
                    </div>
                    {(fotosEstado[a.id]?.length ?? 0) > 0 && <div className="flex gap-1.5 sm:col-span-3">{fotosEstado[a.id].map((f, k) => <span key={k} className="relative"><img src={f} alt="" className="h-14 w-16 rounded-md object-cover" /><button type="button" className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-black/70 text-white" onClick={() => setFotosEstado(s => ({ ...s, [a.id]: s[a.id].filter((_, j) => j !== k) }))} aria-label="Quitar foto"><X size={10} /></button></span>)}</div>}
                    <button type="button" className="justify-self-end rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-rojo" aria-label="Quitar"
                      onClick={() => setSel(s => s.filter(x => x.id !== a.id))}><X size={16} /></button>
                    {esVeh(a) && <EntregaVehiculoForm valor={entregas[a.id] ?? entregaVacia()} recibir={tipo === 'devolucion'} onCambio={v => setEntregas(s => ({ ...s, [a.id]: v }))} />}
                  </li>
                ))}
              </ul>
            )}

            {empresa ? (
              <>
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                  <input className="campo pl-9" placeholder={`Buscar activos ${tipo === 'asignacion' ? 'disponibles' : tipo === 'devolucion' ? 'asignados' : 'en uso'}: código, descripción, serie${tipo !== 'asignacion' ? ', responsable' : ''}`}
                    value={busca} onChange={e => setBusca(e.target.value)} />
                </div>
                <ul className="mt-2 max-h-72 divide-y divide-stone-100 overflow-y-auto">
                  {resultados.filter(a => !yaSel.has(a.id)).map(a => (
                    <li key={a.id}>
                      <button type="button" onClick={() => setSel(s => [...s, a])} className="flex w-full items-center gap-3 px-2 py-2 text-left hover:bg-stone-50">
                        <Plus size={15} className="shrink-0 text-marca-oscuro" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm"><span className="font-mono text-xs text-stone-500">{a.codigo}</span> · {a.descripcion}</span>
                          <span className="block truncate text-xs text-stone-500">{[a.marca, a.modelo, a.responsable, a.ubicacion].filter(Boolean).join(' · ')}</span>
                        </span>
                        <EstatusBadge estatus={a.estatus} />
                      </button>
                    </li>
                  ))}
                  {resultados.filter(a => !yaSel.has(a.id)).length === 0 && <li className="px-2 py-3 text-sm text-stone-500">No hay más activos que coincidan.</li>}
                </ul>
              </>
            ) : <p className="text-sm text-stone-500">Elige la empresa para buscar sus activos.</p>}
          </section>

          <section className="tarjeta p-5">
            <h2 className="mb-4 font-semibold">Firmas</h2>
            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                <Campo label="Entrega (nombre)"><input className="campo mb-3" value={entrega} onChange={e => setEntrega(e.target.value)} /></Campo>
                <FirmaPad ref={firmaEntrega} titulo="Firma de quien entrega" />
              </div>
              <div>
                <Campo label="Recibe (nombre)"><input className="campo mb-3" value={recibe} onChange={e => setRecibe(e.target.value)} /></Campo>
                <FirmaPad ref={firmaRecibe} titulo="Firma de quien recibe" />
              </div>
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <section className="tarjeta p-5">
            <h2 className="mb-4 font-semibold">Destino</h2>
            <div className="space-y-4">
              {tipo !== 'devolucion' && (<>
                <Campo label={tipo === 'asignacion' ? 'Se entrega a *' : 'Nuevo responsable'}>
                  <ElegirEmpleado lista={empleados.items as unknown as EmpMini[]} empresa={empresa} empresas={empresas.items as unknown as { id: string; nombre: string }[]} valor={aEmpleado} onElegir={setAEmpleado} deshabilitado={!empresa} vacio={tipo === 'traspaso' ? 'Mismo responsable' : undefined} />
                </Campo>
                {!empresa && <p className="-mt-2 text-xs text-amber-700">Primero elige la empresa del activo (arriba).</p>}
                <p className="-mt-2 text-xs text-stone-500">Escribe nombre, apellido, puesto o No. de empleado. Busca en todas las empresas; si no aparece, <Link to="/empleados" className="underline">dalo de alta en Personal</Link>.</p>
              </>)}
              <Campo label={tipo === 'devolucion' ? 'Regresa a *' : tipo === 'asignacion' ? 'Ubicación de uso' : 'Nueva ubicación'}>
                <select className="campo" required={tipo === 'devolucion'} disabled={!empresa} value={aUbicacion} onChange={e => setAUbicacion(e.target.value)}>
                  <option value="">{tipo === 'devolucion' ? '— Selecciona —' : '— Misma ubicación —'}</option>
                  <OpcionesUbicacion items={ubicaciones.items} empresa={empresa} />
                </select>
              </Campo>
              {tipo !== 'devolucion' && <SelectorPrestamo valor={fechaDev} onCambio={setFechaDev} />}
              <Campo label="Notas">
                <textarea className="campo" rows={3} placeholder="Motivo, accesorios entregados, observaciones…" value={notas} onChange={e => setNotas(e.target.value)} />
              </Campo>
            </div>
          </section>
          {faltas.length > 0 && (
            <div className={`rounded-xl border p-4 text-sm ${faltas.some(f => f.bloquea) ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
              <p className="mb-2 flex items-center gap-2 font-medium"><IdCard size={16} />Requisitos para operar que no tiene vigentes</p>
              <ul className="space-y-1 text-xs">{faltas.map((f, i) => <li key={i}><span className="font-mono">{f.codigo}</span> · {f.requisito}{f.bloquea ? '' : ' (solo aviso)'}</li>)}</ul>
              {aEmpleado && <Link to={`/empleados/${aEmpleado}`} className="mt-2 inline-block text-xs underline">Agregar el documento en su expediente</Link>}
              {faltas.some(f => f.bloquea) && esAdmin && <label className="mt-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={autorizo} onChange={e => setAutorizo(e.target.checked)} />Autorizo la asignación bajo mi responsabilidad (queda en las notas)</label>}
            </div>
          )}
          {error && <Aviso>{error}</Aviso>}
          <button className="btn-primario w-full" disabled={guardando || !sel.length || bloqueado}>
            {guardando ? 'Guardando…' : `${TIPOS_MOV[tipo].verbo} ${sel.length || ''} activo${sel.length === 1 ? '' : 's'}`}
          </button>
          <p className="text-xs text-stone-500">Al guardar se genera la carta responsiva con folio para imprimir.</p>
        </div>
      </div>
    </form>
  )
}

type EmpMini = { id: string; nombres: string; apellidos: string | null; puesto: string | null; empresa_id: string; codigo: string | null }
const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** Buscador de empleado: por nombre completo (en cualquier orden), puesto o número; primero los de la empresa del activo. */
function ElegirEmpleado({ lista, empresa, empresas, valor, onElegir, deshabilitado, vacio }: { lista: EmpMini[]; empresa: string; empresas: { id: string; nombre: string }[]; valor: string; onElegir: (id: string) => void; deshabilitado?: boolean; vacio?: string }) {
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState(false)
  const sel = lista.find(e => e.id === valor)
  const palabras = norm(q.trim()).split(/\s+/).filter(Boolean)
  const res = lista.filter(e => {
    if (!palabras.length) return e.empresa_id === empresa
    const t = norm([e.nombres, e.apellidos, e.puesto, e.codigo].filter(Boolean).join(' '))
    return palabras.every(w => t.includes(w))
  }).sort((a, b) => Number(b.empresa_id === empresa) - Number(a.empresa_id === empresa) || nombreEmpleado(a).localeCompare(nombreEmpleado(b))).slice(0, 60)
  const emp = (id: string) => empresas.find(x => x.id === id)?.nombre ?? ''
  if (sel) return (
    <div className="flex items-center gap-3 rounded-xl border border-marca/40 bg-marca/5 px-3 py-2">
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{nombreEmpleado(sel)}</p><p className="truncate text-xs text-stone-500">{[sel.puesto, sel.empresa_id !== empresa ? emp(sel.empresa_id) : null].filter(Boolean).join(' · ') || '—'}</p></div>
      <button type="button" className="rounded p-1 text-stone-400 hover:text-tinta" onClick={() => onElegir('')} aria-label="Quitar"><X size={16} /></button>
    </div>
  )
  return (
    <div className="relative">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
      <input className="campo !pl-9" disabled={deshabilitado} value={q} placeholder={vacio ? `${vacio} (o busca a alguien)` : 'Busca al empleado…'} onFocus={() => setAbierto(true)} onBlur={() => window.setTimeout(() => setAbierto(false), 180)} onChange={e => { setQ(e.target.value); setAbierto(true) }} />
      {abierto && !deshabilitado && (
        <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-stone-200 bg-panel p-1 shadow-xl">
          {res.length === 0 && <li className="px-3 py-3 text-sm text-stone-500">No hay ningún empleado activo con “{q}”. Revisa en Personal si está dado de alta (o dado de baja).</li>}
          {res.map(e => (
            <li key={e.id}><button type="button" onMouseDown={ev => ev.preventDefault()} onClick={() => { onElegir(e.id); setQ(''); setAbierto(false) }} className="w-full rounded-lg px-3 py-2 text-left hover:bg-stone-100">
              <span className="block truncate text-sm">{nombreEmpleado(e)}</span>
              <span className="block truncate text-[11px] text-stone-500">{[e.puesto, e.codigo && `No. ${e.codigo}`].filter(Boolean).join(' · ') || '—'}{e.empresa_id !== empresa && <b className="ml-1 text-amber-700">· {emp(e.empresa_id)}</b>}</span>
            </button></li>
          ))}
        </ul>
      )}
    </div>
  )
}
