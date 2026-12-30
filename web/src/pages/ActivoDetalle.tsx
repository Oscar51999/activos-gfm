import { useEffect, useState } from 'react'
import { ReactivarActivo } from './Bajas'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { Radar, Pencil, Printer, Trash2, Camera, MapPin, User, Building2, UserPlus, Undo2, ArrowLeftRight, Siren, Archive, Car, CalendarClock, ShieldCheck, Nfc, Route, Images, Star, PenLine, FileText, RotateCcw } from 'lucide-react'
import { LigarNfc, prepararEstacion, soltarEstacion } from '../components/Nfc'
import ReportarFalla, { TIPOS_REPORTE, type TipoReporte } from '../components/ReportarFalla'
import { PrestamoBadge } from '../components/Prestamo'
import { DocumentosPanel, ResumenVigenciasVehiculo, type Documento } from '../components/Documentos'
import LineaTiempo from '../components/LineaTiempo'
import UltimoEscaneo from '../components/UltimoEscaneo'
import { TicketsActivo } from './Tickets'
import { CombustibleActivo } from './Combustible'
import { ContratosActivo } from './Contratos'
import { VidaUtilActivo } from './Renovacion'
import UsoPanel from '../components/UsoPanel'
import Componentes from '../components/Componentes'
import MantenimientoActivo from '../components/MantenimientoActivo'
import { registrarReciente } from '../lib/recientes'
import { PiezasCriticas } from '../components/Refacciones'
import { LlantasActivo } from '../components/MantenimientoExtra'
import { BateriasActivo } from '../components/Baterias'
import { tipoEquipo } from '../lib/mantenimiento'
import { supabase, mensajeError, ESTATUS, BUCKET } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fecha, moneda } from '../lib/hooks'
import { subirFoto, urlFirmada, esImagen } from '../lib/fotos'
import { urlQR } from '../lib/qr'
import { EstatusBadge, Cargando, Aviso, Modal, Regreso } from '../components/ui'
import type { ActivoFila } from './Activos'
import { TipoBadge } from './Movimientos'
import { Firmas } from '../components/Firmas'
import { MultasActivo } from './Multas'
import type { ActivoMini } from '../components/Buscadores'
import type { TipoMov } from '../lib/supabase'

type Detalle = ActivoFila & { garantia_hasta?: string | null; garantia_proveedor?: string | null; reservable?: boolean; valor_referencia: number | null; fecha_alta: string; foto_principal: string | null; updated_at: string; es_vehiculo: boolean; rfid_epc?: string | null; nfc_uid?: string | null; qr?: string; posicion?: string | null; clase_abc?: string | null }
type Veh = { placa: string | null; anio: number | null; color: string | null; combustible: string | null; transmision: string | null; kilometraje: number | null; cilindros: number | null; pasajeros: number | null; capacidad_tanque: number | null
  numero_motor?: string | null; version?: string | null; tipo_licencia?: string | null; tarjeta_circulacion?: string | null; poliza?: string | null }
type Foto = { id: string; path: string; url?: string }
type Resg = { movimiento_id: string; estado_fisico: string | null; fotos?: string[]; movimientos: { folio: string; tipo: TipoMov; fecha: string; recibe_nombre: string | null; entrega_nombre: string | null; cancelado: boolean; ubicacion: { nombre: string } | null } | null }
type Mov = { id: number; accion: string; fecha: string; antes: Record<string, unknown> | null; despues: Record<string, unknown> | null }

const CAMPOS_BITACORA: Record<string, string> = {
  estatus: 'Estatus', ubicacion_id: 'Ubicación', responsable_id: 'Responsable', descripcion: 'Descripción', serie: 'Serie',
  numero_economico: 'No. económico', valor_referencia: 'Valor', moneda: 'Moneda', empresa_id: 'Empresa', categoria_id: 'Categoría', notas: 'Notas',
}

function Dato({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><dt className="text-xs text-stone-500">{k}</dt><dd className="mt-0.5 text-sm">{v || '—'}</dd></div>
}

export default function ActivoDetalle() {
  const { id } = useParams()
  const nav = useNavigate()
  const { puedeEditar, esAdmin, puedeResguardar } = useAuth()
  const [resg, setResg] = useState<Resg[]>([])
  const [garNotas, setGarNotas] = useState<string | null>(null)
  const [a, setA] = useState<Detalle | null>(null)
  const [veh, setVeh] = useState<Veh | null>(null)
  const [fotos, setFotos] = useState<Foto[]>([])
  const [notas, setNotas] = useState<string | null>(null)
  const [divisa, setDivisa] = useState('MXN')
  const [movs, setMovs] = useState<Mov[]>([])
  const [error, setError] = useState('')
  const [reportar, setReportar] = useState(false)
  const [nfc, setNfc] = useState(false)
  const [reactivar, setReactivar] = useState(false)
  const [estacion, setEstacion] = useState<'lista' | 'grabado' | null>(null)
  const [verFirmas, setVerFirmas] = useState(false)
  const [docsAct, setDocsAct] = useState<Documento[] | null>(null)
  // ?docs=1 (desde "Documentos de vehículos"): baja directo a la sección de documentos
  useEffect(() => {
    if (!a || !window.location.hash.includes('docs=1')) return
    const t = setTimeout(() => document.getElementById('documentos-activo')?.scrollIntoView({ behavior: 'smooth' }), 400)
    return () => clearTimeout(t)
  }, [a])
  const [estadoFirmas, setEstadoFirmas] = useState<Map<string, { firma_entrega_ok: boolean; firma_recibe_ok: boolean }>>(new Map())
  useEffect(() => {
    const ids = resg.map(x => x.movimiento_id)
    if (!ids.length) { setEstadoFirmas(new Map()); return }
    supabase.from('v_movimientos').select('id,firma_entrega_ok,firma_recibe_ok').in('id', ids)
      .then(({ data }) => setEstadoFirmas(new Map(((data as { id: string; firma_entrega_ok: boolean; firma_recibe_ok: boolean }[]) ?? []).map(x => [x.id, x]))))
  }, [resg])
  const [prestamo, setPrestamo] = useState<string | null>(null)
  const [reportes, setReportes] = useState<{ id: string; folio: string; tipo: TipoReporte; descripcion: string; estatus: string; created_at: string }[]>([])
  const { perfil: perfilRep } = useAuth()
  const cargarExtras = () => {
    supabase.from('v_prestamos').select('fecha_devolucion').eq('activo_id', id!).then(({ data }) => setPrestamo((data as { fecha_devolucion: string }[] | null)?.[0]?.fecha_devolucion ?? null))
    supabase.from('reportes').select('id,folio,tipo,descripcion,estatus,created_at').eq('activo_id', id!).in('estatus', ['abierto', 'en_proceso']).order('created_at', { ascending: false })
      .then(({ data }) => setReportes((data as never) ?? []))
  }
  useEffect(cargarExtras, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [subiendo, setSubiendo] = useState(false)
  const [arrastrando, setArrastrando] = useState(false)
  const [avance, setAvance] = useState('')
  const [errorFotos, setErrorFotos] = useState('')

  async function cargar() {
    supabase.from('movimiento_activos').select('movimiento_id,estado_fisico,fotos, movimientos(folio,tipo,fecha,recibe_nombre,entrega_nombre,cancelado, ubicacion:a_ubicacion_id(nombre))')
      .eq('activo_id', id!).then(({ data }) => setResg(((data as unknown as Resg[]) ?? []).sort((x, y) => (y.movimientos?.fecha ?? '').localeCompare(x.movimientos?.fecha ?? ''))))
    const [ra, rv, rf, rn] = await Promise.all([
      supabase.from('v_activos').select('*').eq('id', id!).single(),
      supabase.from('activo_vehiculo').select('*').eq('activo_id', id!).maybeSingle(),
      supabase.from('activo_fotos').select('id,path').eq('activo_id', id!).order('created_at'),
      supabase.from('activos').select('notas,garantia_notas,moneda').eq('id', id!).single(),
    ])
    if (ra.error) { setError(mensajeError(ra.error)); return }
    setA(ra.data as Detalle); setVeh(rv.data as Veh | null); setNotas(rn.data?.notas ?? null); setGarNotas((rn.data as { garantia_notas?: string | null } | null)?.garantia_notas ?? null); setDivisa((rn.data as { moneda?: string } | null)?.moneda ?? 'MXN')
    if (ra.data) { const d = ra.data as Detalle; registrarReciente(`/activos/${d.id}`, `${d.codigo} · ${d.descripcion}`, 'Activo') }
    const fs = await Promise.all(((rf.data as Foto[]) ?? []).map(async f => ({ ...f, url: await urlFirmada(f.path) })))
    setFotos(fs)
    if (esAdmin) {
      const { data } = await supabase.from('bitacora').select('id,accion,fecha,antes,despues')
        .eq('tabla', 'activos').eq('registro_id', id!).order('fecha', { ascending: false }).limit(30)
      setMovs((data as Mov[]) ?? [])
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar() }, [id, esAdmin])

  async function agregarFotos(files: FileList | File[] | null) {
    const lista = Array.from(files ?? []).filter(esImagen)
    if (!lista.length || !a) { if (files?.length) setErrorFotos('Lo que elegiste no son fotos (JPG, PNG o HEIC).'); return }
    setSubiendo(true); setErrorFotos('')
    const fallas: string[] = []
    try {
      let principal = a.foto_principal
      for (const [i, f] of lista.entries()) {
        setAvance(`${i + 1} de ${lista.length}`)
        try {
          const p = await subirFoto(a.empresa_id, a.id, f)
          // La primera foto que se sube queda como principal si el activo no tenía
          if (!principal && puedeEditar) { await supabase.from('activos').update({ foto_principal: p }).eq('id', a.id); principal = p }
        } catch (e) { fallas.push(`${f.name}: ${mensajeError(e)}`) } // una foto con problema no detiene las demás
      }
      await cargar()
      if (fallas.length) setErrorFotos(`${lista.length - fallas.length} de ${lista.length} fotos se subieron. No se pudieron subir: ${fallas.join(' · ')}`)
    } finally { setSubiendo(false); setAvance('') }
  }

  async function borrarFoto(f: Foto) {
    if (!confirm('¿Borrar esta foto?')) return
    await supabase.storage.from(BUCKET).remove([f.path])
    await supabase.from('activo_fotos').delete().eq('id', f.id)
    if (a?.foto_principal === f.path) await supabase.from('activos').update({ foto_principal: fotos.find(x => x.id !== f.id)?.path ?? null }).eq('id', a.id)
    cargar()
  }

  async function borrar() {
    if (!a || !confirm(`¿Borrar definitivamente ${a.codigo}? Si el activo ya no existe, mejor cambia su estatus a "Baja" para conservar el historial.`)) return
    const { error } = await supabase.from('activos').delete().eq('id', a.id)
    if (error) { setError(mensajeError(error)); return }
    nav('/activos', { replace: true })
  }

  if (error && !a) return <Aviso>{error}</Aviso>
  if (!a) return <Cargando />

  const principal = fotos.find(f => f.path === a.foto_principal) ?? fotos[0]

  return (
    <div>
      <Regreso to="/activos" className="no-print mb-3 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-tinta">Activos</Regreso>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-sm text-stone-500">{a.codigo}</span>
            <EstatusBadge estatus={a.estatus} />
            {prestamo && <PrestamoBadge fecha={prestamo} />}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{a.descripcion}</h1>
          <p className="text-sm text-stone-500">{[a.categoria, a.marca, a.modelo].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          {puedeResguardar && a.estatus === 'disponible' && <Link className="btn-marca" to={`/resguardos/nuevo?tipo=asignacion&activos=${a.id}`}><UserPlus size={16} />Asignar</Link>}
          {puedeResguardar && a.estatus === 'asignado' && <Link className="btn-sec" to={`/resguardos/nuevo?tipo=devolucion&activos=${a.id}`}><Undo2 size={16} />Devolver</Link>}
          {puedeResguardar && ['asignado', 'disponible', 'mantenimiento'].includes(a.estatus) && <Link className="btn-sec" to={`/resguardos/nuevo?tipo=traspaso&activos=${a.id}`}><ArrowLeftRight size={16} />Traspasar</Link>}
          <button className="btn-sec" onClick={() => setReportar(true)}><Siren size={16} />Reportar problema</button>
          <Link className="btn-sec" to={`/etiquetas?ids=${a.id}`}><Printer size={16} />Etiqueta</Link>
          <button className="btn-sec" onClick={() => setVerFirmas(true)}><PenLine size={16} />Firmas{(() => { const u = resg.find(x => x.movimientos && !x.movimientos.cancelado); const e = u && estadoFirmas.get(u.movimiento_id); return e ? <span className={`ml-1 size-2 rounded-full ${e.firma_entrega_ok && e.firma_recibe_ok ? 'bg-emerald-500' : 'bg-amber-500'}`} /> : null })()}</button>
          {puedeEditar && <button className="btn-sec" onClick={() => { const q = (a as unknown as { qr?: string | null }).qr; setEstacion(q && prepararEstacion(urlQR(q)) ? 'lista' : null); setNfc(true) }}><Nfc size={16} />{a.nfc_uid ? 'Sticker NFC' : 'Ligar NFC'}</button>}
          {puedeEditar && a.estatus !== 'asignado' && a.estatus !== 'baja' && <Link className="btn-sec" to={`/traspasos?activo=${a.id}`}><Building2 size={16} />Otra empresa</Link>}
          {a.reservable && a.estatus !== 'baja' && <Link className="btn-sec" to={`/reservas?activo=${a.id}`}><CalendarClock size={16} />Reservar</Link>}
          {a.es_vehiculo && <Link className="btn-sec" to={`/activos/${a.id}/reporte`}><Radar size={16} />Reporte visual</Link>}
          {a.es_vehiculo && a.estatus !== 'baja' && <Link className="btn-sec" to={`/checklist-vehicular?activo=${a.id}`}><Car size={16} />Checklist</Link>}
          {a.es_vehiculo && a.estatus !== 'baja' && <Link className="btn-sec" to={`/viajes?activo=${a.id}`}><Route size={16} />Viaje</Link>}
          {puedeResguardar && a.estatus !== 'baja' && <Link className="btn-sec hover:!text-red-700" to={`/bajas?activo=${a.id}`}><Archive size={16} />Dar de baja</Link>}
          {puedeEditar && a.estatus === 'baja' && <button className="btn-sec" onClick={() => setReactivar(true)}><RotateCcw size={16} />Reactivar activo</button>}
          {puedeEditar && <Link className="btn-primario" to={`/activos/${a.id}/editar`}><Pencil size={16} />Editar</Link>}
          {esAdmin && <button className="btn-peligro" onClick={borrar}><Trash2 size={16} /></button>}
        </div>
      </div>
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      {reportes.length > 0 && (
        <Link to="/reportes" className="no-print mb-4 block rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <b className="inline-flex items-center gap-1.5"><Siren size={15} />{reportes.length} reporte(s) sin resolver</b>
          {reportes.slice(0, 2).map(r => <span key={r.id} className="mt-1 block truncate text-xs"><span className="font-mono">{r.folio}</span> · {TIPOS_REPORTE[r.tipo]?.texto}: {r.descripcion}</span>)}
        </Link>
      )}
      {verFirmas && <Modal abierto titulo={`Firmas · ${a.codigo}`} onCerrar={() => setVerFirmas(false)} ancho="max-w-2xl">
        {resg.filter(x => x.movimientos).length === 0 ? <p className="text-sm text-stone-500">Este activo todavía no tiene resguardos.</p> : (
          <ul className="divide-y divide-stone-200">
            {resg.filter(x => x.movimientos).map((x, i) => { const mv = x.movimientos!; const e = estadoFirmas.get(x.movimiento_id); return (
              <li key={x.movimiento_id} className={`flex flex-wrap items-center gap-3 py-3 ${mv.cancelado ? 'opacity-50' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm">{mv.folio}</span><TipoBadge tipo={mv.tipo} />{i === 0 && !mv.cancelado && <span className="text-[11px] text-marca">Vigente</span>}{mv.cancelado && <span className="text-[11px] text-red-600">Cancelado</span>}</p>
                  <p className="text-xs text-stone-500">{fecha(mv.fecha)} · {mv.entrega_nombre ?? '—'} → {mv.recibe_nombre ?? '—'}</p>
                  {e && <div className="mt-1"><Firmas m={e} /></div>}
                </div>
                <div className="flex gap-2">
                  <Link className="btn-sec !px-3 !py-1.5 text-xs" to={`/resguardos/${x.movimiento_id}`}><FileText size={14} />Ver documento</Link>
                  <Link className="btn-primario !px-3 !py-1.5 text-xs" to={`/resguardos/${x.movimiento_id}?imprimir=1`}><Printer size={14} />Imprimir</Link>
                </div>
              </li>) })}
          </ul>)}
        <p className="mt-3 text-[11px] text-stone-400">Verde = firmó. En el documento puedes firmar en pantalla, mandar el enlace para firmar desde el celular o subir la carta firmada en papel.</p>
      </Modal>}
      {reactivar && <ReactivarActivo activoId={a.id} nombre={`${a.codigo} · ${a.descripcion}`} onCerrar={() => setReactivar(false)} onListo={() => { setReactivar(false); location.reload() }} />}
      {nfc && <Modal abierto titulo={`Sticker NFC · ${a.codigo}`} onCerrar={() => { if (estacion === 'lista') soltarEstacion(); setEstacion(null); setNfc(false) }} ancho="max-w-lg">
        <LigarNfc activo={a} estacion={estacion === 'lista'} onCambio={(uid, grabado) => { if (grabado) setEstacion('grabado'); setA({ ...a, nfc_uid: uid, ...(grabado ? { nfc_grabado_at: new Date().toISOString() } : {}) }) }} />
      </Modal>}
      <Modal abierto={reportar} onCerrar={() => { setReportar(false); cargarExtras() }} titulo={`Reportar problema · ${a.codigo}`}>
        <ReportarFalla qr={(a as unknown as { qr: string }).qr} nombreInicial={perfilRep?.nombre ?? ''} onListo={() => cargarExtras()} />
      </Modal>

      <div className="grid gap-6 lg:grid-cols-3 *:min-w-0">
        <div className="space-y-6 lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="tarjeta flex items-start gap-3 p-4"><MapPin size={18} className="mt-0.5 text-marca-oscuro" /><div><p className="text-xs text-stone-500">Ubicación</p><p className="text-sm font-medium">{a.ubicacion ?? 'Sin ubicación'}</p></div></div>
            <div className="tarjeta flex items-start gap-3 p-4"><User size={18} className="mt-0.5 text-marca-oscuro" /><div><p className="text-xs text-stone-500">Responsable</p><p className="text-sm font-medium">{a.responsable || 'Sin responsable'}</p></div></div>
            <div className="tarjeta flex items-start gap-3 p-4"><Building2 size={18} className="mt-0.5 text-marca-oscuro" /><div><p className="text-xs text-stone-500">Empresa</p><p className="text-sm font-medium">{a.empresa}</p></div></div>
          </div>
          {tipoEquipo(a.categoria, a.es_vehiculo) === 'vehiculo' && <ResumenVigenciasVehiculo docs={docsAct} onIr={() => document.getElementById('documentos-activo')?.scrollIntoView({ behavior: 'smooth' })} />}

          <section className="tarjeta p-5">
            <h2 className="mb-4 font-semibold">Datos</h2>
            <dl className="grid gap-4 sm:grid-cols-3">
              <Dato k="Número de serie" v={a.serie} />
              <Dato k="Número económico" v={a.numero_economico} />
              <Dato k="Posición en almacén" v={a.posicion} />
              <Dato k="Sticker NFC" v={a.nfc_uid && <span className="break-all font-mono text-xs">{a.nfc_uid}</span>} />
              <Dato k="Etiqueta RFID (EPC)" v={a.rfid_epc && <span className="break-all font-mono text-xs">{a.rfid_epc}</span>} />
              <Dato k="Conteo cíclico" v={a.clase_abc && `Clase ${a.clase_abc} · cada ${a.clase_abc === 'A' ? 30 : a.clase_abc === 'B' ? 90 : 180} días`} />
              <Dato k="Fecha de alta" v={fecha(a.fecha_alta)} />
              <Dato k="Valor de referencia" v={moneda(a.valor_referencia, divisa)} />
              <Dato k="Última actualización" v={fecha(a.updated_at)} />
              <Dato k="Garantía" v={a.garantia_hasta ? <EstadoGarantia hasta={a.garantia_hasta} /> : null} />
              <Dato k="Garantía con" v={a.garantia_proveedor} />
              {garNotas && <Dato k="Notas de garantía" v={garNotas} />}
            </dl>
            {notas && <p className="mt-4 whitespace-pre-line border-t border-stone-100 pt-4 text-sm text-stone-700">{notas}</p>}
          </section>

          {veh && (
            <section className="tarjeta p-5">
              <h2 className="mb-4 font-semibold">Vehículo</h2>
              <dl className="grid gap-4 sm:grid-cols-4">
                <Dato k="Placa" v={veh.placa} /><Dato k="Año" v={veh.anio} /><Dato k="Color" v={veh.color} />
                <Dato k="Kilometraje / horas" v={veh.kilometraje?.toLocaleString('es-MX')} />
                <Dato k="Combustible" v={veh.combustible} /><Dato k="Transmisión" v={veh.transmision} />
                <Dato k="Cilindros" v={veh.cilindros} /><Dato k="Pasajeros" v={veh.pasajeros} />
                <Dato k="Versión" v={veh.version} /><Dato k="No. de motor" v={veh.numero_motor} />
                <Dato k="Licencia que pide" v={veh.tipo_licencia ? `Tipo ${veh.tipo_licencia}` : null} /><Dato k="Tarjeta de circulación" v={veh.tarjeta_circulacion} />
                <Dato k="Póliza de seguro" v={veh.poliza} />
              </dl>
            </section>
          )}

          {tipoEquipo(a.categoria, a.es_vehiculo) !== 'otro' && <UsoPanel activoId={a.id} empresaId={(a as unknown as { empresa_id: string }).empresa_id} qr={(a as unknown as { qr: string }).qr} tipo={tipoEquipo(a.categoria, a.es_vehiculo)} rubro={[a.categoria, a.descripcion, a.modelo].filter(Boolean).join(' ')} nombreUsuario={perfilRep?.nombre} />}

          <MantenimientoActivo activoId={a.id} empresaId={(a as unknown as { empresa_id: string }).empresa_id} modeloId={(a as unknown as { modelo_id: string | null }).modelo_id} categoria={a.categoria} esVehiculo={!!a.es_vehiculo} />

          {a.es_vehiculo && <CombustibleActivo activoId={a.id} />}
          {a.es_vehiculo && <BateriasActivo activoId={a.id} empresaId={(a as unknown as { empresa_id: string }).empresa_id} unidad={tipoEquipo(a.categoria, a.es_vehiculo) === 'maquinaria' ? 'horas' : 'km'} />}
          {a.es_vehiculo && <LlantasActivo activoId={a.id} empresaId={(a as unknown as { empresa_id: string }).empresa_id} />}

          <TicketsActivo activoId={a.id} />

          <ContratosActivo activoId={a.id} />

          <VidaUtilActivo activoId={a.id} />

          <Componentes activoId={a.id} empresaId={(a as unknown as { empresa_id: string }).empresa_id} />

          {tipoEquipo(a.categoria, a.es_vehiculo) !== 'otro' && <PiezasCriticas activoId={a.id} modeloId={(a as unknown as { modelo_id: string | null }).modelo_id} empresaId={(a as unknown as { empresa_id: string }).empresa_id} />}

          <div id="documentos-activo" className="scroll-mt-24"><DocumentosPanel empresaId={(a as unknown as { empresa_id: string }).empresa_id} activoId={a.id} esVehiculo={a.es_vehiculo} onCambio={setDocsAct} /></div>
          {tipoEquipo(a.categoria, a.es_vehiculo) === 'vehiculo' && <MultasActivo activo={{ ...(a as unknown as ActivoMini), empresa_id: (a as unknown as { empresa_id: string }).empresa_id }} />}

          <section className={`tarjeta relative p-5 ${arrastrando ? 'ring-2 ring-marca' : ''}`}
            onDragOver={e => { if (!subiendo && (puedeEditar || (a.es_vehiculo && a.estatus !== 'baja')) && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setArrastrando(true) } }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setArrastrando(false) }}
            onDrop={e => { e.preventDefault(); setArrastrando(false); agregarFotos(e.dataTransfer.files) }}>
            {arrastrando && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[inherit] bg-marca/15 text-sm font-semibold text-marca backdrop-blur-[1px]"><span className="flex items-center gap-2 rounded-xl bg-panel px-4 py-2 shadow"><Images size={18} />Suelta las fotos aquí</span></div>}
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold">Fotos{fotos.length > 0 && <span className="ml-1.5 text-sm font-normal text-stone-500">({fotos.length})</span>}<span className="ml-2 hidden text-xs font-normal text-stone-400 sm:inline">· también puedes arrastrarlas aquí</span></h2>
              {(puedeEditar || (a.es_vehiculo && a.estatus !== 'baja')) && (
                <span className="flex gap-2">
                  <label className="btn-sec cursor-pointer py-1.5 text-xs">
                    <Camera size={14} />{subiendo ? `Subiendo${avance ? ' ' + avance : '…'}` : 'Tomar foto'}
                    <input type="file" accept="image/*,.heic,.heif" capture="environment" className="hidden" disabled={subiendo} onChange={e => { agregarFotos(e.target.files); e.target.value = '' }} />
                  </label>
                  <label className="btn-sec cursor-pointer py-1.5 text-xs">
                    <Images size={14} />Subir varias
                    <input type="file" accept="image/*,.heic,.heif" multiple className="hidden" disabled={subiendo} onChange={e => { agregarFotos(e.target.files); e.target.value = '' }} />
                  </label>
                </span>
              )}
            </div>
            {errorFotos && <div className="mb-3"><Aviso>{errorFotos}</Aviso></div>}
            {subiendo && avance && <p className="mb-3 text-xs text-stone-500">Subiendo foto {avance}…</p>}
            {fotos.length === 0 ? <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500">Sin fotos todavía. {(puedeEditar || (a.es_vehiculo && a.estatus !== 'baja')) && 'Arrastra aquí varias fotos desde tu carpeta o usa "Subir varias".'}</p> : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {fotos.map(f => (
                  <div key={f.id} className="group relative aspect-square overflow-hidden rounded-lg bg-stone-100">
                    <a href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt="" className="h-full w-full object-cover" loading="lazy" /></a>
                    {f.path === a.foto_principal && <span className="absolute left-1.5 top-1.5 rounded bg-marca px-1.5 py-0.5 text-[10px] font-semibold text-[#120D04]">Principal</span>}
                    {puedeEditar && <span className="absolute right-1.5 top-1.5 flex gap-1 sm:hidden sm:group-hover:flex">
                      {f.path !== a.foto_principal && <button onClick={async () => { await supabase.from('activos').update({ foto_principal: f.path }).eq('id', a.id); cargar() }} className="rounded bg-white/90 p-1 text-marca" title="Hacer foto principal" aria-label="Hacer foto principal"><Star size={14} /></button>}
                      <button onClick={() => borrarFoto(f)} className="rounded bg-white/90 p-1 text-rojo" aria-label="Borrar foto"><Trash2 size={14} /></button>
                    </span>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="tarjeta p-5">
            <h2 className="mb-4 font-semibold">Historial de resguardos</h2>
            <CompararEstado resg={resg} />
            {resg.length === 0 ? <p className="text-sm text-stone-500">Sin movimientos todavía.</p> : (
              <ol className="space-y-3">
                {resg.map(r => r.movimientos && (
                  <li key={r.movimiento_id} className="flex flex-wrap items-start justify-between gap-2 border-l-2 border-stone-300 pl-3 text-sm">
                    <div>
                      <div className="flex items-center gap-2"><TipoBadge tipo={r.movimientos.tipo} /><span className="text-xs text-stone-500">{new Date(r.movimientos.fecha).toLocaleDateString('es-MX', { dateStyle: 'medium' })}</span></div>
                      <p className="mt-1">{r.movimientos.entrega_nombre ?? '—'} → {r.movimientos.recibe_nombre ?? '—'}{r.movimientos.ubicacion ? ` · ${r.movimientos.ubicacion.nombre}` : ''}</p>
                      {r.estado_fisico && <p className="text-xs text-stone-500">Estado: {r.estado_fisico}</p>}
                      {(r.fotos?.length ?? 0) > 0 && <div className="mt-1.5 flex gap-1.5">{r.fotos!.map((f, i) => <a key={i} href={f} target="_blank" rel="noreferrer"><img src={f} alt="" className="h-14 w-16 rounded-md object-cover ring-1 ring-stone-200" /></a>)}</div>}
                    </div>
                    <Link to={`/resguardos/${r.movimiento_id}`} className="font-mono text-xs text-stone-600 hover:underline">{r.movimientos.folio}</Link>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {esAdmin && movs.length > 0 && (
            <section className="tarjeta p-5">
              <h2 className="mb-4 font-semibold">Historial de cambios</h2>
              <ol className="space-y-3">
                {movs.map(m => {
                  const cambios = m.accion === 'UPDATE' && m.antes && m.despues
                    ? Object.keys(CAMPOS_BITACORA).filter(k => JSON.stringify(m.antes![k]) !== JSON.stringify(m.despues![k])) : []
                  if (m.accion === 'UPDATE' && cambios.length === 0) return null
                  return (
                    <li key={m.id} className="border-l-2 border-marca pl-3 text-sm">
                      <p className="text-xs text-stone-500">{new Date(m.fecha).toLocaleString('es-MX')}</p>
                      <p>{m.accion === 'INSERT' ? 'Alta del activo' : m.accion === 'DELETE' ? 'Borrado' : `Cambió: ${cambios.map(k => k === 'estatus'
                        ? `estatus a ${ESTATUS[m.despues!.estatus as keyof typeof ESTATUS]?.texto}` : CAMPOS_BITACORA[k].toLowerCase()).join(', ')}`}</p>
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
        </div>

        <div className="space-y-6">
          {principal?.url && <img src={principal.url} alt={a.descripcion} className="tarjeta aspect-[4/3] w-full object-cover" />}
          <section className="tarjeta flex flex-col items-center p-5 text-center">
            <QRCodeSVG value={urlQR(a.qr)} size={176} level="M" marginSize={0} />
            <p className="mt-3 font-mono text-sm font-semibold">{a.codigo}</p>
            <p className="mt-1 text-xs text-stone-500">Escanéalo con el celular para abrir esta ficha.</p>
          </section>
          <UltimoEscaneo activoId={a.id} />
          <LineaTiempo activoId={a.id} alta={(a as unknown as { created_at?: string }).created_at ?? a.fecha_alta} />
        </div>
      </div>
    </div>
  )
}

/** Fotos de cuando se entregó contra cuando se recibió de regreso, para ver si regresó dañado. */
function CompararEstado({ resg }: { resg: Resg[] }) {
  const conFotos = resg.filter(r => r.movimientos && !r.movimientos.cancelado && (r.fotos?.length ?? 0) > 0)
  const recibido = conFotos.find(r => r.movimientos!.tipo === 'devolucion')
  const entregado = recibido ? conFotos.find(r => r.movimientos!.tipo !== 'devolucion' && r.movimientos!.fecha < recibido.movimientos!.fecha) : undefined
  if (!recibido || !entregado) return null
  const col = (t: string, r: Resg) => (
    <div className="min-w-0"><p className="mb-1 text-xs font-medium">{t} · {new Date(r.movimientos!.fecha).toLocaleDateString('es-MX', { dateStyle: 'medium' })}</p>
      <div className="grid grid-cols-2 gap-1.5">{r.fotos!.map((f, i) => <img key={i} src={f} alt="" className="aspect-[4/3] w-full rounded-md object-cover" />)}</div>
      {r.estado_fisico && <p className="mt-1 text-xs text-stone-500">{r.estado_fisico}</p>}</div>
  )
  return (
    <div className="mb-4 rounded-xl border border-marca/30 bg-marca/5 p-3">
      <p className="mb-2 text-sm font-semibold">Cómo se entregó vs. cómo regresó</p>
      <div className="grid gap-3 sm:grid-cols-2">{col(`Entregado a ${entregado.movimientos!.recibe_nombre ?? '—'}`, entregado)}{col('Recibido de regreso', recibido)}</div>
    </div>
  )
}

function EstadoGarantia({ hasta }: { hasta: string }) {
  const d = Math.round((new Date(hasta + 'T12:00').getTime() - Date.now()) / 864e5)
  const c = d < 0 ? 'text-stone-500' : d <= 30 ? 'text-amber-700' : 'text-emerald-700'
  return <span className={`inline-flex items-center gap-1 ${c}`}><ShieldCheck size={14} />{d < 0 ? `Vencida (${fecha(hasta)})` : `Hasta ${fecha(hasta)}${d <= 30 ? ` · quedan ${d} días` : ''}`}</span>
}
