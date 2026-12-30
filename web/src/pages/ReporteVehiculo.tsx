import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Printer, ArrowLeft, FileText } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Cargando, Aviso } from '../components/ui'
import FotoActivo from '../components/FotoActivo'
import { TIPOS_DOC, BASICOS_VEHICULO, OPCIONALES_VEHICULO } from '../components/Documentos'
import { estadoLlantas, useReglaLlantas, fechaEstimada, type CambioLlanta, type Ritmo } from '../components/MantenimientoExtra'
import { tipoEquipo, rubroDe } from '../lib/mantenimiento'

/* Reporte visual por vehículo: diagrama tipo HUD con lo que trae (servicio, llantas, documentos, combustible, golpes). */

type V = { id: string; codigo: string; descripcion: string; serie: string | null; numero_economico: string | null; estatus: string; empresa: string; empresa_id: string; categoria: string; es_vehiculo: boolean
  marca: string | null; modelo: string | null; modelo_id: string | null; responsable: string | null; responsable_puesto: string | null; ubicacion: string | null; placa: string | null; foto_principal: string | null; modelo_foto: string | null; ultimo_uso: string | null; valor_referencia: number | null }
type Veh = { anio: number | null; color: string | null; combustible: string | null; transmision: string | null; capacidad_tanque: number | null; kilometraje: number | null }
type Doc = { tipo: string; numero: string | null; fecha_emision: string | null; fecha_vencimiento: string | null; avisar_dias: number | null; costo: number | null; vigente: boolean }
type Plan = { plan: string; disparo: 'dias' | 'km' | 'horas'; intervalo: number; restante: number; estado: 'vencido' | 'proximo' | 'ok'; proxima_fecha: string | null; proxima_lectura: number | null; lectura_actual: number | null; fecha_ultimo: string | null }
type OT = { id: string; folio: string; titulo: string; tipo: string; estatus: string; fecha_fin: string | null; fecha_realizado?: string | null; costo: number | null; total?: number | null; tipo_origen?: string; created_at: string }
type Carga = { fecha: string; litros: number; lectura: number | null; lleno: boolean }
type Chk = { created_at: string; operador: string; respuestas: { punto: string; ok: boolean; nota?: string }[]; golpes: { zona: string; nota?: string }[]; todo_ok: boolean; combustible: number | null }
type Pieza = { cantidad_minima: number; consumible_id: string; consumibles: { nombre: string; unidad: string } | null }
type Mov = { cantidad: number; costo_unitario: number | null; created_at: string; consumibles: { nombre: string } | null; ordenes_trabajo: { folio: string } | null }

type Nivel = 'ok' | 'aviso' | 'mal' | 'nd'
const COLOR: Record<Nivel, string> = { ok: '#34F5C5', aviso: '#FFC24B', mal: '#FF4D6A', nd: '#6B8BA4' }
const TXT: Record<Nivel, string> = { ok: 'ÓPTIMO', aviso: 'ATENCIÓN', mal: 'CRÍTICO', nd: 'SIN DATOS' }
const PUNTAJE: Record<Nivel, number> = { ok: 100, aviso: 60, mal: 15, nd: 55 }
const DIA = 864e5
const f = (d?: string | null) => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
const nmx = (x: number) => Math.round(x).toLocaleString('es-MX')
const pesos = (x: number) => x.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })
const peor = (...n: Nivel[]): Nivel => n.includes('mal') ? 'mal' : n.includes('aviso') ? 'aviso' : n.every(x => x === 'nd') ? 'nd' : 'ok'

/* Coordenadas del dibujo (viewBox 0 0 1000 420); se colocan en el lienzo grande con X = 300 + 0.8x, Y = 150 + 0.8y */
const T = (x: number, y: number) => [300 + 0.8 * x, 150 + 0.8 * y] as const
const PICKUP = {
  cuerpo: 'M 95 300 L 95 236 Q 100 212 132 208 L 360 196 L 440 118 Q 450 108 472 108 L 610 108 Q 628 108 632 125 L 642 190 L 905 190 Q 918 190 918 205 L 918 300 L 836 300 A 76 76 0 0 0 684 300 L 306 300 A 76 76 0 0 0 154 300 Z',
  vidrios: ['M 452 128 L 384 196 L 530 196 L 530 128 Z', 'M 545 128 L 545 196 L 626 196 L 618 128 Z'],
  lineas: ['M 538 128 L 538 296', 'M 642 196 L 642 296', 'M 140 250 L 360 244', 'M 660 205 L 905 205'],
  ruedas: [[230, 318], [760, 318]] as [number, number][],
  puntos: { motor: [250, 228], tablero: [430, 186], guantera: [480, 222], tanque: [690, 262], caja: [790, 200], llantaD: [230, 318], llantaT: [760, 318] } as Record<string, [number, number]>,
}
const MAQUINA = {
  cuerpo: 'M 520 300 L 520 190 L 560 190 L 560 70 Q 560 60 572 60 L 712 60 Q 724 60 724 72 L 724 190 L 900 190 Q 920 190 920 210 L 920 300 L 830 300 A 70 70 0 0 0 690 300 L 400 300 A 70 70 0 0 0 260 300 L 240 300 L 240 270 L 520 270 Z',
  vidrios: ['M 576 76 L 576 176 L 708 176 L 708 76 Z'],
  lineas: ['M 530 210 L 300 175', 'M 530 240 L 300 205', 'M 300 160 L 150 170 L 120 270 L 250 290 L 300 220 Z', 'M 760 210 L 900 210', 'M 760 235 L 900 235'],
  ruedas: [[330, 318], [760, 318]] as [number, number][],
  puntos: { motor: [830, 222], tablero: [640, 150], guantera: [600, 205], tanque: [700, 262], caja: [190, 230], llantaD: [330, 318], llantaT: [760, 318] } as Record<string, [number, number]>,
}
/* Zonas de golpes del checklist sobre el dibujo */
const ZONA_XY: Record<string, [number, number]> = { 'Defensa delantera': [100, 285], 'Cofre': [250, 202], 'Parabrisas': [412, 158], 'Faros': [108, 230], 'Puerta delantera izq.': [490, 250], 'Puerta trasera izq.': [590, 250], 'Puerta delantera der.': [490, 262], 'Puerta trasera der.': [590, 262], 'Costado izquierdo': [400, 268], 'Costado derecho': [760, 250], 'Espejos': [438, 196], 'Techo': [540, 108], 'Caja / batea': [780, 192], 'Defensa trasera': [915, 285], 'Calaveras': [912, 214], 'Rines / llantas': [230, 318] }

type Callout = { id: string; titulo: string; nivel: Nivel; lineas: string[]; puntos: string[]; lado: 'izq' | 'der'; fila: 0 | 1 | 2 }

export default function ReporteVehiculo() {
  const { id } = useParams()
  const regla = useReglaLlantas()
  const [d, setD] = useState<null | { baterias: { fecha: string; costo: number | null; total: number | null }[]; v: V; veh: Veh | null; docs: Doc[]; planes: Plan[]; ots: OT[]; llantas: CambioLlanta[]; ritmo: Ritmo[]; cargas: Carga[]; chk: Chk | null; piezas: Pieza[]; exist: Map<string, number>; movs: Mov[]; criticidad: string | null }>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    (async () => {
      const { data: v, error } = await supabase.from('v_activos').select('*').eq('id', id!).single()
      if (error || !v) { setError('No se encontró el vehículo.'); return }
      const a = v as V
      const [veh, docs, planes, ots, llantas, bats, ritmo, cargas, chk, extra, movs] = await Promise.all([
        supabase.from('activo_vehiculo').select('*').eq('activo_id', a.id).maybeSingle(),
        supabase.from('documentos').select('tipo,numero,fecha_emision,fecha_vencimiento,avisar_dias,costo,vigente').eq('activo_id', a.id).order('fecha_emision', { ascending: false, nullsFirst: false }),
        supabase.from('v_mantenimiento').select('plan,disparo,intervalo,restante,estado,proxima_fecha,proxima_lectura,lectura_actual,fecha_ultimo').eq('activo_id', a.id).order('restante'),
        supabase.from('ordenes_trabajo').select('id,folio,titulo,tipo,estatus,fecha_fin,fecha_realizado,costo,total,created_at').eq('activo_id', a.id).neq('estatus', 'cancelada').order('created_at', { ascending: false }).limit(60),
        supabase.from('llantas_cambios').select('*').eq('activo_id', a.id).order('fecha', { ascending: false }),
        supabase.from('baterias_cambios').select('fecha,costo,total,marca').eq('activo_id', a.id).order('fecha', { ascending: false }),
        supabase.from('v_ritmo_lecturas').select('*').eq('activo_id', a.id),
        supabase.from('cargas_combustible').select('fecha,litros,lectura,lleno').eq('activo_id', a.id).order('fecha', { ascending: false }).limit(30),
        supabase.from('checklists').select('created_at,operador,respuestas,golpes,todo_ok,combustible').eq('activo_id', a.id).order('created_at', { ascending: false }).limit(1),
        supabase.from('activos').select('criticidad').eq('id', a.id).maybeSingle(),
        supabase.from('movimientos_consumible').select('cantidad,costo_unitario,created_at,consumibles(nombre),ordenes_trabajo!inner(folio,activo_id)').eq('ordenes_trabajo.activo_id', a.id).eq('tipo', 'salida').order('created_at', { ascending: false }).limit(12),
      ])
      const filtro = a.modelo_id ? `activo_id.eq.${a.id},modelo_id.eq.${a.modelo_id}` : `activo_id.eq.${a.id}`
      const [{ data: piezas }, { data: ex }] = await Promise.all([
        supabase.from('piezas_criticas').select('cantidad_minima,consumible_id,consumibles(nombre,unidad)').or(filtro),
        supabase.from('v_existencias').select('consumible_id,existencia').eq('empresa_id', a.empresa_id),
      ])
      const exist = new Map<string, number>()
      for (const e of (ex as { consumible_id: string; existencia: number }[] | null) ?? []) exist.set(e.consumible_id, (exist.get(e.consumible_id) ?? 0) + Number(e.existencia))
      setD({ baterias: (bats.data as { fecha: string; costo: number | null; total: number | null }[]) ?? [], v: a, veh: (veh.data as Veh | null) ?? null, docs: (docs.data as Doc[]) ?? [], planes: (planes.data as Plan[]) ?? [], ots: (ots.data as OT[]) ?? [], llantas: (llantas.data as CambioLlanta[]) ?? [],
        ritmo: (ritmo.data as Ritmo[]) ?? [], cargas: (cargas.data as Carga[]) ?? [], chk: ((chk.data as Chk[] | null) ?? [])[0] ?? null, piezas: (piezas as unknown as Pieza[]) ?? [], exist,
        movs: (movs.data as unknown as Mov[]) ?? [], criticidad: (extra.data as { criticidad: string | null } | null)?.criticidad ?? null })
    })()
  }, [id])

  const r = useMemo(() => {
    if (!d) return null
    const { v, veh, docs, planes, ots, llantas, ritmo, cargas, chk } = d
    const tipo = tipoEquipo(v.categoria, v.es_vehiculo)
    const maquina = tipo === 'maquinaria' || /excavadora|cargador|motoconf|compactador|gr[uú]a|montacarga|retro/.test(`${v.categoria} ${v.descripcion}`.toLowerCase())
    const unidad = maquina ? 'horas' : 'km'
    const rit = ritmo.find(x => x.tipo === unidad) ?? ritmo[0]
    const lectura = rit?.ultima_lectura ?? veh?.kilometraje ?? null

    // Documentos: el más reciente de cada tipo
    const tiposDoc = [...BASICOS_VEHICULO, ...OPCIONALES_VEHICULO.filter(t => docs.some(x => x.tipo === t)), ...[...new Set(docs.map(x => x.tipo))].filter(t => !BASICOS_VEHICULO.includes(t) && !OPCIONALES_VEHICULO.includes(t))]
    const docsEst = tiposDoc.map(t => {
      const x = docs.find(y => y.tipo === t && y.vigente) ?? docs.find(y => y.tipo === t)
      const obligatorio = BASICOS_VEHICULO.includes(t)
      let nivel: Nivel = 'ok', estado = 'Vigente', dias: number | null = null
      if (!x) { nivel = obligatorio ? 'mal' : 'nd'; estado = 'No registrado' }
      else if (x.fecha_vencimiento) {
        dias = Math.ceil((new Date(x.fecha_vencimiento + 'T12:00:00').getTime() - Date.now()) / DIA)
        if (dias < 0) { nivel = 'mal'; estado = `Vencido hace ${-dias} días` }
        else if (dias <= (x.avisar_dias ?? 30)) { nivel = 'aviso'; estado = `Vence en ${dias} días` }
        else estado = `Vence ${f(x.fecha_vencimiento)}`
      } else if (TIPOS_DOC[t]?.vence) { nivel = 'aviso'; estado = 'Sin fecha de vencimiento' }
      return { tipo: t, texto: TIPOS_DOC[t]?.texto ?? t, doc: x ?? null, nivel, estado, dias, obligatorio }
    })
    const nDocs = peor(...docsEst.filter(x => x.obligatorio || x.doc).map(x => x.nivel))

    // Servicio
    const nServ: Nivel = planes.length === 0 ? 'nd' : planes.some(p => p.estado === 'vencido') ? 'mal' : planes.some(p => p.estado === 'proximo') ? 'aviso' : 'ok'
    const prox = planes[0]
    const servLineas = prox ? [prox.plan, prox.restante < 0 ? `Vencido por ${nmx(-prox.restante)} ${prox.disparo === 'dias' ? 'días' : prox.disparo}` : `Faltan ${nmx(prox.restante)} ${prox.disparo === 'dias' ? 'días' : prox.disparo}`,
      prox.disparo === 'dias' ? `Próximo: ${f(prox.proxima_fecha)}` : (() => { const e = fechaEstimada(prox.restante, ritmo.find(x => x.tipo === prox.disparo)); return e ? `≈ ${f(e)}` : `A los ${nmx(prox.proxima_lectura ?? 0)} ${prox.disparo}` })()] : ['Sin plan de mantenimiento', 'Créalo en Mantenimiento → Planes']
    const otAbiertas = ots.filter(o => !['terminada', 'cancelada'].includes(o.estatus))
    const ultimoServ = ots.find(o => o.estatus === 'terminada')

    // Llantas
    const ll = estadoLlantas(llantas[0], lectura, regla)
    const nLl: Nivel = ll.nivel === 'revisar' ? 'mal' : ll.nivel === 'pronto' ? 'aviso' : ll.nivel === 'ok' ? 'ok' : 'nd'
    const frenos = chk?.respuestas.find(x => /freno/i.test(x.punto))
    const llChk = chk?.respuestas.find(x => /llanta|oruga/i.test(x.punto))

    // Kilometraje
    const nKm: Nivel = !rit ? 'nd' : rit.dias_sin_lectura > 30 ? 'mal' : rit.dias_sin_lectura > 14 ? 'aviso' : 'ok'

    // Combustible: rendimiento entre cargas con lectura
    const conLect = cargas.filter(c => c.lectura != null).sort((a, b) => a.fecha.localeCompare(b.fecha))
    let rend: number | null = null
    if (conLect.length >= 2) { const dist = conLect[conLect.length - 1].lectura! - conLect[0].lectura!, lit = conLect.slice(1).reduce((s, c) => s + Number(c.litros), 0); if (dist > 0 && lit > 0) rend = dist / lit }
    const ultCarga = cargas[0]
    const nComb: Nivel = !ultCarga && chk?.combustible == null ? 'nd' : (chk?.combustible ?? 100) < 20 ? 'aviso' : 'ok'

    // Carrocería / checklist
    const golpes = chk?.golpes ?? []
    const fallas = chk?.respuestas.filter(x => !x.ok) ?? []
    const chkViejo = chk ? (Date.now() - new Date(chk.created_at).getTime()) / DIA : null
    const nCarr: Nivel = !chk ? 'nd' : golpes.length || fallas.length ? (fallas.length > 2 ? 'mal' : 'aviso') : chkViejo! > 30 ? 'aviso' : 'ok'

    const P = maquina ? MAQUINA : PICKUP
    const call: Callout[] = [
      { id: 'serv', titulo: maquina ? 'Motor · servicio' : 'Motor · servicio', nivel: nServ, lineas: [...servLineas, otAbiertas.length ? `${otAbiertas.length} orden(es) abierta(s): ${otAbiertas[0].folio}` : ultimoServ ? `Último: ${f(ultimoServ.fecha_fin)} (${ultimoServ.folio})` : 'Sin servicios registrados'], puntos: ['motor'], lado: 'izq', fila: 0 },
      { id: 'docs', titulo: 'Documentos y permisos', nivel: nDocs, lineas: [`${docsEst.filter(x => x.nivel === 'ok').length} de ${docsEst.filter(x => x.obligatorio || x.doc).length} en regla`, ...docsEst.filter(x => x.nivel === 'mal' || x.nivel === 'aviso').slice(0, 2).map(x => `${x.texto}: ${x.estado}`)], puntos: ['guantera'], lado: 'der', fila: 0 },
      { id: 'llantas', titulo: maquina ? 'Llantas / rodado' : 'Llantas y frenos', nivel: peor(nLl, llChk && !llChk.ok ? 'aviso' : 'nd', frenos && !frenos.ok ? 'mal' : 'nd'), lineas: [llantas[0] ? `Último cambio ${f(llantas[0].fecha)}` : 'Sin cambios registrados', ll.dias != null ? `${ll.dias} días${ll.km != null ? ` · ${nmx(ll.km)} km` : ''} de uso` : `Regla: ${regla.dias} días / ${nmx(regla.km)} km`, frenos ? `Frenos: ${frenos.ok ? 'bien' : 'FALLA' + (frenos.nota ? ` · ${frenos.nota}` : '')}` : 'Frenos: sin checklist'], puntos: ['llantaD', 'llantaT'], lado: 'izq', fila: 2 },
      { id: 'km', titulo: maquina ? 'Horómetro' : 'Odómetro', nivel: nKm, lineas: [lectura != null ? `${nmx(lectura)} ${unidad}` : 'Sin lectura', rit?.ritmo_dia ? `Ritmo: ${nmx(rit.ritmo_dia)} ${unidad}/día` : 'Ritmo: faltan lecturas', rit ? `Lectura de hace ${rit.dias_sin_lectura} días` : '—'], puntos: ['tablero'], lado: 'izq', fila: 1 },
      { id: 'comb', titulo: 'Combustible', nivel: nComb, lineas: [ultCarga ? `Última carga ${f(ultCarga.fecha)} · ${nmx(ultCarga.litros)} L` : 'Sin cargas registradas', rend ? `Rendimiento ≈ ${rend.toFixed(1)} ${unidad}/L` : 'Rendimiento: sin datos', chk?.combustible != null ? `Nivel en checklist: ${chk.combustible}%` : veh?.combustible ? `Tipo: ${veh.combustible}` : ''].filter(Boolean), puntos: ['tanque'], lado: 'der', fila: 1 },
      { id: 'carr', titulo: maquina ? 'Estructura' : 'Carrocería', nivel: nCarr, lineas: chk ? [`Checklist ${f(chk.created_at)} · ${chk.operador}`, golpes.length ? `${golpes.length} golpe(s): ${golpes.slice(0, 2).map(g => g.zona).join(', ')}` : 'Sin golpes reportados', fallas.length ? `${fallas.length} punto(s) con falla` : 'Todos los puntos bien'] : ['Sin checklist registrado', 'Hazlo desde el celular con el QR'], puntos: ['caja'], lado: 'der', fila: 2 },
    ]
    const salud = Math.round(call.reduce((s, c) => s + PUNTAJE[c.nivel], 0) / call.length)
    const anio = new Date().getFullYear()
    const gasto = {
      prev: ots.filter(o => o.tipo === 'preventivo' && o.estatus === 'terminada' && (o.fecha_realizado ?? o.fecha_fin)?.startsWith(String(anio))).reduce((s, o) => s + (o.total ?? o.costo ?? 0), 0),
      corr: ots.filter(o => o.tipo === 'correctivo' && o.estatus === 'terminada' && (o.fecha_realizado ?? o.fecha_fin)?.startsWith(String(anio))).reduce((s, o) => s + (o.total ?? o.costo ?? 0), 0),
      baterias: d.baterias.filter(x => x.fecha.startsWith(String(anio))).reduce((s, x) => s + (x.total ?? x.costo ?? 0), 0),
      docs: docs.filter(x => (x.fecha_emision ?? '').startsWith(String(anio))).reduce((s, x) => s + (x.costo ?? 0), 0),
      llantas: llantas.filter(x => x.fecha.startsWith(String(anio))).reduce((s, x) => s + (x.total ?? x.costo ?? 0), 0),
    }
    return { tipo, maquina, P, call, salud, docsEst, unidad, lectura, otAbiertas, golpes, fallas, gasto, anio, rubro: rubroDe(`${v.categoria} ${v.descripcion} ${v.modelo ?? ''}`)?.nombre }
  }, [d, regla])

  if (error) return <Aviso>{error}</Aviso>
  if (!d || !r) return <Cargando />
  const { v, veh } = d
  const nivelSalud: Nivel = r.salud >= 80 ? 'ok' : r.salud >= 55 ? 'aviso' : 'mal'
  const BOX_W = 300, BOX_H = 150, filaY = [30, 245, 460]
  return (
    <div className="hud-wrap">
      <style>{CSS}</style>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link to={`/activos/${v.id}`} className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-tinta"><ArrowLeft size={15} />Ficha del vehículo</Link>
        <div className="flex gap-2"><Link className="btn-sec" to={`/documentos-vehiculos?v=${v.id}`}><FileText size={16} />Expediente</Link><button className="btn-primario" onClick={() => window.print()}><Printer size={16} />Imprimir / PDF</button></div>
      </div>

      <div className="hud">
        <div className="hud-grid" />
        <div className="hud-scan" />
        {/* Encabezado */}
        <header className="relative flex flex-wrap items-center gap-5 border-b border-[#0E3A52] px-5 py-4 sm:px-7">
          <FotoActivo foto={v.foto_principal} fotoModelo={v.modelo_foto} categoria={v.categoria} className="h-16 w-20 shrink-0 rounded-lg ring-1 ring-[#1B6A8F]" icono={22} />
          <div className="min-w-0 flex-1">
            <p className="hud-mono text-[11px] tracking-[.3em] text-[#4FD8FF]">DIAGNÓSTICO DE UNIDAD · {v.codigo}{v.numero_economico ? ` · ${v.numero_economico}` : ''}</p>
            <h1 className="truncate text-2xl font-semibold text-[#F2FBFF] sm:text-3xl">{[v.marca, v.modelo].filter(Boolean).join(' ') || v.descripcion}{veh?.anio ? <span className="text-[#6FA8C4]"> {veh.anio}</span> : null}</h1>
            <p className="hud-mono mt-1 text-[11px] text-[#7FB3CC]">{[v.placa && `PLACA ${v.placa}`, v.serie && `SERIE ${v.serie}`, veh?.color, r.rubro ?? v.categoria, v.empresa].filter(Boolean).join('  ·  ')}</p>
            <p className="hud-mono text-[11px] text-[#7FB3CC]">{v.responsable ? `RESPONSABLE: ${v.responsable.toUpperCase()}` : 'SIN RESPONSABLE'}{d.criticidad ? `  ·  CRITICIDAD ${d.criticidad.toUpperCase()}` : ''}  ·  ESTATUS {v.estatus.toUpperCase()}</p>
          </div>
          <Anillo valor={r.salud} nivel={nivelSalud} />
        </header>

        {/* Diagrama */}
        <div className="relative px-2 py-4 sm:px-4">
          <svg viewBox="0 0 1400 640" className="block w-full" role="img" aria-label={`Diagrama de ${v.descripcion}`}>
            <defs>
              <filter id="brillo" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
              <linearGradient id="cuerpo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4FD8FF" stopOpacity=".16" /><stop offset="1" stopColor="#4FD8FF" stopOpacity=".02" /></linearGradient>
              <radialGradient id="piso" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#4FD8FF" stopOpacity=".18" /><stop offset="1" stopColor="#4FD8FF" stopOpacity="0" /></radialGradient>
            </defs>
            {/* piso y anillos */}
            <ellipse cx="700" cy="440" rx="420" ry="36" fill="url(#piso)" />
            <ellipse cx="700" cy="440" rx="380" ry="28" fill="none" stroke="#1B6A8F" strokeDasharray="3 9" className="hud-flujo" />
            <g transform="translate(300 150) scale(.8)" filter="url(#brillo)">
              <path d={r.P.cuerpo} fill="url(#cuerpo)" stroke="#4FD8FF" strokeWidth="2.5" />
              {r.P.vidrios.map((p, i) => <path key={i} d={p} fill="#4FD8FF" fillOpacity=".08" stroke="#4FD8FF" strokeOpacity=".7" strokeWidth="1.5" />)}
              {r.P.lineas.map((p, i) => <path key={i} d={p} fill="none" stroke="#4FD8FF" strokeOpacity=".45" strokeWidth="1.2" />)}
              {r.P.ruedas.map(([x, y], i) => (
                <g key={i}>
                  <circle cx={x} cy={y} r="62" fill="#04121C" stroke="#4FD8FF" strokeWidth="2.5" />
                  <circle cx={x} cy={y} r="40" fill="none" stroke="#4FD8FF" strokeOpacity=".6" strokeWidth="1.5" />
                  <circle cx={x} cy={y} r="12" fill="#4FD8FF" fillOpacity=".3" stroke="#4FD8FF" />
                  <g className="hud-gira">{[0, 60, 120, 180, 240, 300].map(a => <line key={a} x1={x} y1={y} x2={x + 40 * Math.cos(a * Math.PI / 180)} y2={y + 40 * Math.sin(a * Math.PI / 180)} stroke="#4FD8FF" strokeOpacity=".35" />)}</g>
                </g>
              ))}
              {!r.maquina && r.golpes.map((g, i) => { const z = ZONA_XY[g.zona]; return z ? <g key={i}><circle cx={z[0]} cy={z[1]} r="16" fill="#FF4D6A" fillOpacity=".25" stroke="#FF4D6A" strokeWidth="2" className="hud-pulso" /><text x={z[0]} y={z[1] - 22} textAnchor="middle" fontSize="15" fill="#FF8095" className="hud-mono">{g.zona}</text></g> : null })}
            </g>
            {/* líneas y cajas */}
            {r.call.map(c => {
              const bx = c.lado === 'izq' ? 20 : 1400 - 20 - BOX_W, by = filaY[c.fila], ax = c.lado === 'izq' ? bx + BOX_W : bx, ay = by + 34
              const col = COLOR[c.nivel]
              return (
                <g key={c.id}>
                  {c.puntos.map(pn => { const [hx, hy] = T(...r.P.puntos[pn]); const ex = c.lado === 'izq' ? Math.min(hx - 40, ax + 50) : Math.max(hx + 40, ax - 50)
                    return <g key={pn}>
                      <polyline points={`${ax},${ay} ${ex},${ay} ${hx},${hy}`} fill="none" stroke={col} strokeOpacity=".75" strokeWidth="1.5" strokeDasharray="6 4" className="hud-flujo" />
                      <circle cx={hx} cy={hy} r="14" fill="none" stroke={col} strokeWidth="1.5" className="hud-pulso" />
                      <circle cx={hx} cy={hy} r="5" fill={col} />
                    </g> })}
                  <foreignObject x={bx} y={by} width={BOX_W} height={BOX_H}>
                    <div className="hud-caja" style={{ borderColor: col, boxShadow: `0 0 18px ${col}33, inset 0 0 22px ${col}14` }}>
                      <div className="flex items-center justify-between gap-2"><span className="hud-mono text-[13px] font-semibold uppercase tracking-[.14em] text-[#F2FBFF]">{c.titulo}</span><span className="hud-mono rounded px-1.5 text-[10px] font-bold" style={{ color: '#03121B', background: col }}>{TXT[c.nivel]}</span></div>
                      {c.lineas.slice(0, 4).map((l, i) => <p key={i} className={`hud-mono truncate text-[12px] leading-snug ${i === 0 ? 'text-[#CFEFFF]' : 'text-[#7FB3CC]'}`} title={l}>{l}</p>)}
                    </div>
                  </foreignObject>
                </g>
              )
            })}
            <text x="700" y="625" textAnchor="middle" fontSize="13" fill="#4C7891" className="hud-mono" letterSpacing="4">GRUPO FIRME · DEPARTAMENTO DE TICS · {new Date().toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' }).toUpperCase()}</text>
          </svg>
        </div>

        <div className="relative grid gap-2 px-4 pb-4 sm:grid-cols-2 md:hidden">{r.call.map(c => <div key={c.id} className="hud-panel !p-3" style={{ borderColor: COLOR[c.nivel] }}><div className="mb-1 flex justify-between gap-2"><span className="hud-mono text-[12px] font-semibold uppercase text-[#F2FBFF]">{c.titulo}</span><span className="hud-mono rounded px-1.5 text-[10px] font-bold" style={{ color: '#03121B', background: COLOR[c.nivel] }}>{TXT[c.nivel]}</span></div>{c.lineas.map((l, i) => <p key={i} className="hud-mono text-[11px] text-[#7FB3CC]">{l}</p>)}</div>)}</div>

        {/* Paneles */}
        <div className="relative grid gap-4 px-4 pb-6 sm:px-6 lg:grid-cols-3">
          <Panel titulo="Documentos y permisos" className="lg:col-span-2">
            <div className="grid gap-2 sm:grid-cols-2">
              {r.docsEst.map(x => (
                <div key={x.tipo} className="flex items-center gap-3 rounded-lg border border-[#0E3A52] bg-[#061A27]/70 px-3 py-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLOR[x.nivel], boxShadow: `0 0 8px ${COLOR[x.nivel]}` }} />
                  <div className="min-w-0 flex-1"><p className="truncate text-sm text-[#F2FBFF]">{x.texto}{!x.obligatorio && <span className="text-[10px] text-[#4C7891]"> · opcional</span>}</p><p className="hud-mono truncate text-[11px]" style={{ color: COLOR[x.nivel] }}>{x.estado}{x.doc?.numero ? ` · ${x.doc.numero}` : ''}</p></div>
                  {x.dias != null && x.dias >= 0 && <Barra pct={Math.min(100, (x.dias / 365) * 100)} color={COLOR[x.nivel]} />}
                  {x.doc?.costo != null && <span className="hud-mono text-[11px] text-[#7FB3CC]">{pesos(x.doc.costo)}</span>}
                </div>
              ))}
            </div>
          </Panel>
          <Panel titulo={`Gasto ${r.anio} · con IVA`}>
            {(() => { const g = r.gasto, tot = g.prev + g.corr + g.docs + g.llantas + g.baterias, max = Math.max(1, g.prev, g.corr, g.docs, g.llantas, g.baterias)
              return <div className="space-y-2.5">
                <p className="hud-mono text-3xl font-semibold text-[#F2FBFF]">{pesos(tot)}</p>
                {([['Preventivo', g.prev], ['Correctivo', g.corr], ['Documentos y permisos', g.docs], ['Llantas', g.llantas], ['Baterías', g.baterias]] as const).map(([k, x]) => <div key={k}><div className="hud-mono flex justify-between text-[11px] text-[#7FB3CC]"><span>{k}</span><span>{pesos(x)}</span></div><div className="mt-1 h-1.5 rounded-full bg-[#0A2636]"><div className="h-full rounded-full bg-[#4FD8FF]" style={{ width: `${(x / max) * 100}%`, boxShadow: '0 0 8px #4FD8FF' }} /></div></div>)}
                {v.valor_referencia ? <p className="hud-mono pt-1 text-[11px] text-[#4C7891]">Valor de referencia {pesos(v.valor_referencia)}</p> : null}
              </div> })()}
          </Panel>
          <Panel titulo="Plan de mantenimiento">
            {d.planes.length === 0 ? <p className="text-sm text-[#7FB3CC]">Sin planes. Créalo en Mantenimiento → Planes.</p> : <div className="space-y-3">{d.planes.map((p, i) => { const pct = Math.min(100, Math.max(0, ((p.intervalo - p.restante) / p.intervalo) * 100)), n: Nivel = p.estado === 'vencido' ? 'mal' : p.estado === 'proximo' ? 'aviso' : 'ok'
              return <div key={i}><div className="flex justify-between gap-2 text-sm"><span className="truncate text-[#F2FBFF]">{p.plan}</span><span className="hud-mono shrink-0 text-[11px]" style={{ color: COLOR[n] }}>{p.restante < 0 ? `-${nmx(-p.restante)}` : nmx(p.restante)} {p.disparo === 'dias' ? 'días' : p.disparo}</span></div><Barra pct={pct} color={COLOR[n]} ancho /></div> })}</div>}
            {r.otAbiertas.length > 0 && <div className="mt-3 border-t border-[#0E3A52] pt-2">{r.otAbiertas.map(o => <Link key={o.id} to={`/mantenimiento/ot/${o.id}`} className="hud-mono block truncate text-[11px] text-[#FFC24B] hover:underline">▸ {o.folio} · {o.titulo}</Link>)}</div>}
          </Panel>
          <Panel titulo="Piezas críticas en almacén">
            {d.piezas.length === 0 ? <p className="text-sm text-[#7FB3CC]">Sin piezas críticas definidas para esta unidad.</p> : <div className="space-y-2">{d.piezas.map((p, i) => { const hay = d.exist.get(p.consumible_id) ?? 0, n: Nivel = hay >= p.cantidad_minima ? 'ok' : hay > 0 ? 'aviso' : 'mal'
              return <div key={i} className="flex items-center gap-2 text-sm"><span className="h-2 w-2 rounded-full" style={{ background: COLOR[n] }} /><span className="min-w-0 flex-1 truncate text-[#F2FBFF]">{p.consumibles?.nombre}</span><span className="hud-mono text-[11px]" style={{ color: COLOR[n] }}>{nmx(hay)} / {nmx(p.cantidad_minima)}</span></div> })}</div>}
            {d.movs.length > 0 && <div className="mt-3 border-t border-[#0E3A52] pt-2"><p className="hud-mono mb-1 text-[10px] tracking-[.2em] text-[#4C7891]">ÚLTIMAS REFACCIONES CAMBIADAS</p>{d.movs.slice(0, 6).map((m, i) => <p key={i} className="hud-mono truncate text-[11px] text-[#7FB3CC]">{f(m.created_at)} · {nmx(m.cantidad)} {m.consumibles?.nombre}{m.ordenes_trabajo ? ` · ${m.ordenes_trabajo.folio}` : ''}</p>)}</div>}
          </Panel>
          <Panel titulo="Último checklist">
            {!d.chk ? <p className="text-sm text-[#7FB3CC]">Sin checklist. El operador lo hace escaneando el QR del vehículo.</p> : <>
              <p className="hud-mono mb-2 text-[11px] text-[#7FB3CC]">{f(d.chk.created_at)} · {d.chk.operador}</p>
              <div className="grid grid-cols-1 gap-1">{d.chk.respuestas.map((x, i) => <p key={i} className="flex items-center gap-2 text-[13px]"><span style={{ color: x.ok ? COLOR.ok : COLOR.mal }}>{x.ok ? '●' : '✕'}</span><span className={x.ok ? 'text-[#CFEFFF]' : 'text-[#FF8095]'}>{x.punto}{x.nota ? ` · ${x.nota}` : ''}</span></p>)}</div>
              {r.golpes.length > 0 && <p className="hud-mono mt-2 text-[11px] text-[#FF8095]">Golpes: {r.golpes.map(g => g.zona + (g.nota ? ` (${g.nota})` : '')).join(', ')}</p>}
            </>}
          </Panel>
        </div>
      </div>
    </div>
  )
}

function Anillo({ valor, nivel }: { valor: number; nivel: Nivel }) {
  const c = 2 * Math.PI * 34, col = COLOR[nivel]
  return (
    <div className="relative grid h-24 w-24 shrink-0 place-items-center">
      <svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90"><circle cx="40" cy="40" r="34" fill="none" stroke="#0A2636" strokeWidth="6" /><circle cx="40" cy="40" r="34" fill="none" stroke={col} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(valor / 100) * c} ${c}`} style={{ filter: `drop-shadow(0 0 6px ${col})` }} /></svg>
      <svg viewBox="0 0 80 80" className="hud-gira absolute inset-0"><circle cx="40" cy="40" r="39" fill="none" stroke="#1B6A8F" strokeDasharray="2 6" /></svg>
      <div className="text-center"><p className="hud-mono text-2xl font-bold leading-none" style={{ color: col }}>{valor}</p><p className="hud-mono text-[8px] tracking-[.2em] text-[#7FB3CC]">ESTADO</p></div>
    </div>
  )
}
function Panel({ titulo, children, className = '' }: { titulo: string; children: React.ReactNode; className?: string }) {
  return <section className={`hud-panel ${className}`}><h2 className="hud-mono mb-3 flex items-center gap-2 text-[11px] font-semibold tracking-[.25em] text-[#4FD8FF]"><span className="h-px w-4 bg-[#4FD8FF]" />{titulo.toUpperCase()}</h2>{children}</section>
}
function Barra({ pct, color, ancho }: { pct: number; color: string; ancho?: boolean }) {
  return <div className={`${ancho ? 'mt-1 w-full' : 'w-14'} h-1.5 shrink-0 rounded-full bg-[#0A2636]`}><div className="h-full rounded-full" style={{ width: `${pct}%`, background: color, boxShadow: `0 0 6px ${color}` }} /></div>
}

const CSS = `
.hud{position:relative;overflow:hidden;border-radius:20px;background:radial-gradient(120% 80% at 50% 0%,#082234 0%,#030B13 60%,#02070C 100%);border:1px solid #0E3A52;color:#CFEFFF;box-shadow:0 0 0 1px #04161F,0 20px 60px -20px #000}
.hud-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.hud-grid{position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(#0B2E42 1px,transparent 1px),linear-gradient(90deg,#0B2E42 1px,transparent 1px);background-size:40px 40px;opacity:.35;mask-image:radial-gradient(80% 60% at 50% 40%,#000,transparent)}
.hud-scan{position:absolute;left:0;right:0;height:120px;top:-120px;pointer-events:none;background:linear-gradient(transparent,#4FD8FF14,transparent);animation:hudscan 6s linear infinite}
@keyframes hudscan{to{top:100%}}
.hud-caja{height:100%;box-sizing:border-box;border:1px solid;border-radius:12px;padding:10px 12px;background:#04131DE6;display:flex;flex-direction:column;gap:3px;clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,14px 100%,0 calc(100% - 14px))}
.hud-panel{position:relative;border:1px solid #0E3A52;border-radius:14px;padding:16px;background:#04131DCC;min-width:0}
.hud-pulso{animation:hudpulso 1.8s ease-out infinite;transform-box:fill-box;transform-origin:center}
@keyframes hudpulso{0%{opacity:1;transform:scale(.7)}100%{opacity:0;transform:scale(1.6)}}
.hud-flujo{animation:hudflujo 1.2s linear infinite}
@keyframes hudflujo{to{stroke-dashoffset:-20}}
.hud-gira{animation:hudgira 14s linear infinite;transform-box:fill-box;transform-origin:center}
@keyframes hudgira{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.hud-scan,.hud-pulso,.hud-flujo,.hud-gira{animation:none}}
@media print{
  @page{size:letter landscape;margin:8mm}
  body *{visibility:hidden}
  .hud-wrap,.hud-wrap *{visibility:visible}
  .hud-wrap{position:absolute;left:0;top:0;width:100%}
  .no-print{display:none!important}
  .hud{-webkit-print-color-adjust:exact;print-color-adjust:exact;border-radius:0}
  .hud-scan{display:none}
  .hud-pulso,.hud-flujo,.hud-gira{animation:none}
}
`
