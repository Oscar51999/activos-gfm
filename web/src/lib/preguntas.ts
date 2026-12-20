import { supabase } from './supabase'
import { bajoMinimo, num, plural, type Existencia } from './almacen'
import { TIPOS_DOC } from '../components/Documentos'
import { GUIA, buscarTema } from './guia'
import { buscarAprendida } from './conocimiento'

/** Respuesta del asistente: texto con [enlaces](#/ruta), **negritas**, listas "- " y extras interactivos. */
export type Kpi = { etiqueta: string; valor: string; tono?: 'ok' | 'alerta' | 'peligro' | 'neutro'; ruta?: string }
export type Grafica = { titulo: string; datos: { etiqueta: string; valor: number; ruta?: string }[]; unidad?: string }
export type Accion = { texto: string; ruta: string }
export type Respuesta = { texto: string; fuente: 'ia' | 'local'; consultas?: string[]; sugerencias?: string[]; acciones?: Accion[]; kpis?: Kpi[]; grafica?: Grafica; tema?: string }
export type Contexto = { puede: (ruta: string) => boolean; nombre?: string | null; pagina?: string }

const sinAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const enDias = (n: number) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const fecha = (d: string | null | undefined) => d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const pesos = (n: number | null | undefined) => n == null ? '' : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })
const lista = (xs: string[], max = 12) => xs.slice(0, max).map(x => `- ${x}`).join('\n') + (xs.length > max ? `\n- … y ${xs.length - max} más` : '')
const contar = <T,>(xs: T[], f: (x: T) => string | null | undefined) => { const g: Record<string, number> = {}; for (const x of xs) { const k = f(x) || 'Sin dato'; g[k] = (g[k] ?? 0) + 1 } return Object.entries(g).sort((a, b) => b[1] - a[1]) }
const ESTATUS: Record<string, string> = { disponible: 'disponible', disponibles: 'disponible', libres: 'disponible', asignado: 'asignado', asignados: 'asignado', mantenimiento: 'mantenimiento', taller: 'mantenimiento', siniestrado: 'siniestrado', siniestrados: 'siniestrado', baja: 'baja', bajas: 'baja' }
const VACIAS = new Set('el la los las un una unos unas de del en y o que cual cuales cuantos cuantas hay tiene tienen tengo esta estan donde quien quienes me dime dame muestra ver lista activos activo equipos equipo cosas por para con a al se su sus mi mis hoy todos todas sistema favor porfa'.split(' '))
type Act = { id: string; codigo: string; descripcion: string; marca: string | null; modelo: string | null; serie: string | null; estatus: string; empresa: string; categoria: string | null; ubicacion: string | null; responsable: string | null; responsable_id: string | null; numero_economico: string | null; placa: string | null }
const etiqueta = (a: Act) => `[${a.codigo}](#/activos/${a.id}) ${[a.marca, a.modelo].filter(Boolean).join(' ') || a.descripcion}${a.numero_economico ? ` · ${a.numero_economico}` : ''}`
const COLOR_ESTATUS: Record<string, string> = { disponible: 'Disponible', asignado: 'Asignado', mantenimiento: 'Mantenimiento', siniestrado: 'Siniestrado', baja: 'Baja' }

let cacheActivos: { t: number; xs: Act[] } | null = null
async function activos(): Promise<Act[]> {
  if (cacheActivos && Date.now() - cacheActivos.t < 60_000) return cacheActivos.xs
  const { data } = await supabase.from('v_activos').select('id,codigo,descripcion,marca,modelo,serie,estatus,empresa,categoria,ubicacion,responsable,responsable_id,numero_economico,placa').neq('estatus', 'baja').limit(20000)
  cacheActivos = { t: Date.now(), xs: (data ?? []) as Act[] }
  return cacheActivos.xs
}

/** Qué sabe hacer, en tarjetas: se usa en el saludo y en "ayuda". */
export const CAPACIDADES: { titulo: string; ruta: string; ejemplos: string[] }[] = [
  { titulo: 'Activos', ruta: '/activos', ejemplos: ['¿Cuántas laptops hay disponibles?', '¿Dónde está la estación total?', 'Activos por categoría'] },
  { titulo: 'Personas', ruta: '/empleados', ejemplos: ['¿Qué tiene asignado Abril Castro?', '¿Quién tiene el ACT-000081?', '¿Cuántos empleados hay por empresa?'] },
  { titulo: 'Resguardos', ruta: '/movimientos', ejemplos: ['¿Qué resguardos faltan por firmar?', 'Últimos movimientos', '¿Qué préstamos están vencidos?'] },
  { titulo: 'Vencimientos', ruta: '/vigencias', ejemplos: ['¿Qué vence en los próximos 30 días?', '¿Qué contratos de renta vencen?', '¿Qué licencias vencen pronto?'] },
  { titulo: 'Inmuebles', ruta: '/inmuebles', ejemplos: ['¿Cuánto pagamos de renta al mes?', '¿Qué servicios están vencidos?', '¿Cuáles son las oficinas generales?'] },
  { titulo: 'Operación', ruta: '/reportes', ejemplos: ['¿Hay fallas abiertas?', '¿Qué tickets están pendientes?', '¿Qué mantenimientos están vencidos?'] },
  { titulo: '¿Cómo se hace?', ruta: '/preguntar', ejemplos: ['¿Cómo asigno un activo?', '¿Cómo grabo un sticker NFC?', '¿Cómo funciona la bóveda?'] },
]

/** Sugerencias según la pantalla donde está la persona. */
export function sugerenciasDe(pagina: string): string[] {
  const p = '/' + (pagina.split('/')[1] ?? '')
  const m: Record<string, string[]> = {
    '/activos': ['¿Cuántos activos hay por estatus?', '¿Qué activos no tienen responsable?', '¿Qué número económico sigue para cómputo?'],
    '/inmuebles': ['¿Cuánto pagamos de renta al mes?', '¿Qué contratos de renta están vencidos?', '¿Cuáles son las oficinas generales?'],
    '/servicios': ['¿Qué servicios están vencidos?', '¿Qué hay que pagar esta semana?', '¿Cómo registro un pago?'],
    '/empleados': ['¿Cuántos empleados hay por empresa?', '¿Qué empleados no tienen activos?', '¿Cómo hago un resguardo general?'],
    '/resguardos': ['¿Qué resguardos faltan por firmar?', '¿Cómo transfiero un activo?', 'Últimos movimientos'],
    '/movimientos': ['¿Qué resguardos faltan por firmar?', '¿Cuántos movimientos hubo esta semana?'],
    '/vigencias': ['¿Qué vence en los próximos 30 días?', '¿Qué documentos ya vencieron?'],
    '/tickets': ['¿Qué tickets están pendientes?', '¿Cuántos tickets hay por urgencia?'],
    '/reportes': ['¿Hay fallas abiertas?', '¿Cómo se reporta una falla?'],
    '/boveda': ['¿Cómo funciona la bóveda?', '¿Cómo creo una carpeta con contraseña?'],
    '/almacen': ['¿Qué material está bajo mínimo?', '¿Cuántos cascos hay?'],
    '/compras': ['¿Qué órdenes de compra faltan por autorizar?', '¿Qué gastos están pendientes?'],
  }
  return m[p] ?? ['¿Cómo vamos?', '¿Qué vence este mes?', '¿Hay fallas abiertas?']
}

/** Intérprete sin IA: contesta lo más común consultando la base con los permisos de quien pregunta. Gratis y al instante. */
export async function responderLocal(pregunta: string, ctx: Contexto = { puede: () => true }): Promise<Respuesta> {
  const p = sinAcentos(pregunta).replace(/[¿?¡!]/g, ' ').replace(/\s+/g, ' ').trim()
  const puede = ctx.puede
  const r = (texto: string, extra: Partial<Respuesta> = {}): Respuesta => ({ texto, fuente: 'local', ...extra })
  const hoy = hoyISO()
  const sinPermiso = (q: string) => r(`No tienes acceso a ${q}. Pídeselo a un administrador.`)

  // ── Saludo y ayuda ──
  if (/^(hola|buen(os|as)? (dias|tardes|noches)|que tal|hey|ayuda|help|que (puedes|sabes) hacer|que haces|para que sirves|menu|opciones)\b/.test(p) || p === '') {
    const n = ctx.nombre ? ctx.nombre.split(' ')[0] : ''
    return r(`¡Hola${n ? ' ' + n : ''}! Soy el asistente del ERP de Grupo Firme. Consulto en vivo los datos que tus permisos te dejan ver y te explico cómo se hace cada cosa.\n\nPregúntame como le preguntarías a alguien de almacén o de TICS. Por ejemplo:`,
      { sugerencias: CAPACIDADES.filter(c => puede(c.ruta)).flatMap(c => c.ejemplos.slice(0, 1)).slice(0, 6), tema: 'ayuda' })
  }

  // ── Lo que le enseñaron (gana si se parece más que la guía) ──
  const ap = await buscarAprendida(pregunta).catch(() => null)
  const tg = buscarTema(p, puede)
  // si la pregunta pide datos (cuántos, cuáles, pendientes…) solo gana una respuesta enseñada casi idéntica
  const pideDatos = /(cuant|cuales|lista|vencid|vence|pendient|por firmar|hay |por (estatus|empresa|categoria|marca)|quien tiene|que tiene|donde esta)/.test(p)
  if (ap && ap.puntos >= (pideDatos ? 6 : 2) && (!tg || ap.puntos >= tg.puntos)) {
    void supabase.rpc('asistente_uso', { p_id: ap.a.id })
    return r(ap.a.respuesta, { acciones: ap.a.ruta ? [{ texto: ap.a.boton || 'Ir', ruta: ap.a.ruta }] : undefined, sugerencias: ap.a.sugerencias?.length ? ap.a.sugerencias : undefined, tema: 'aprendida' })
  }

  // ── ¿Cómo se hace…? (guía del sistema) ──
  const pideGuia = /(^| )(como|pasos|que es|para que sirve|explica|explicame|enseñame|ensename|donde (se|puedo|hago)|se puede|puedo)( |$)/.test(p)
  const t = tg
  if (t && (pideGuia || t.puntos >= 3) && !/(cuant|quien tiene|que tiene|lista|vencid|pendient|por firmar|sigue|siguiente|hay )/.test(p)) {
    const g = t.tema
    const rel = (g.relacionadas ?? []).concat(GUIA.filter(x => x.id !== g.id && x.claves.some(c => g.claves.includes(c))).map(x => `¿${x.titulo}?`)).slice(0, 3)
    return r(`**${g.titulo}**\n\n${g.pasos.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
      { acciones: [{ texto: g.boton, ruta: g.ruta }], sugerencias: rel.length ? rel : ['¿Qué más puedes hacer?'], tema: 'guia' })
  }

  if (/(cuanto cuesta|precio de|valor en pesos de)/.test(p)) return r('El valor de referencia de cada activo está en su ficha. Pregúntame por un activo en particular (por código) o entra a **Activos**.', { acciones: [{ texto: 'Ir a Activos', ruta: '/activos' }] })

  // ── Resumen general ──
  if (/(como vamos|resumen|panorama|estado general|dashboard|tablero|indicadores|como estamos|reporte general)/.test(p)) {
    const [acts, vig, rep, prest, serv, tk] = await Promise.all([
      activos(),
      puede('/vigencias') ? supabase.from('v_vigencias').select('estado').neq('estado', 'vigente') : Promise.resolve({ data: [] }),
      puede('/reportes') ? supabase.from('reportes').select('id').in('estatus', ['abierto', 'en_proceso']) : Promise.resolve({ data: [] }),
      puede('/prestamos') ? supabase.from('v_prestamos').select('activo_id').lt('fecha_devolucion', hoy) : Promise.resolve({ data: [] }),
      puede('/servicios') ? supabase.from('inmueble_pagos').select('id').eq('pagado', false).lt('fecha_limite', hoy) : Promise.resolve({ data: [] }),
      puede('/tickets') ? supabase.from('tickets_ayuda').select('id').in('estado', ['pendiente', 'en_proceso']) : Promise.resolve({ data: [] }),
    ])
    const vv = (vig.data ?? []) as { estado: string }[]
    const asig = acts.filter(a => a.estatus === 'asignado').length
    const kpis: Kpi[] = [
      { etiqueta: 'Activos', valor: num(acts.length), ruta: '/activos', tono: 'neutro' },
      { etiqueta: 'Asignados', valor: acts.length ? `${Math.round(asig / acts.length * 100)}%` : '—', ruta: '/activos?estatus=asignado', tono: 'ok' },
      { etiqueta: 'Docs vencidos', valor: num(vv.filter(x => x.estado === 'vencido').length), ruta: '/vigencias', tono: vv.some(x => x.estado === 'vencido') ? 'peligro' : 'ok' },
      { etiqueta: 'Fallas abiertas', valor: num(rep.data?.length ?? 0), ruta: '/reportes', tono: (rep.data?.length ?? 0) ? 'alerta' : 'ok' },
      { etiqueta: 'Préstamos vencidos', valor: num(prest.data?.length ?? 0), ruta: '/prestamos', tono: (prest.data?.length ?? 0) ? 'alerta' : 'ok' },
      { etiqueta: 'Servicios vencidos', valor: num(serv.data?.length ?? 0), ruta: '/servicios', tono: (serv.data?.length ?? 0) ? 'peligro' : 'ok' },
      ...(puede('/tickets') ? [{ etiqueta: 'Tickets abiertos', valor: num(tk.data?.length ?? 0), ruta: '/tickets', tono: (tk.data?.length ?? 0) ? 'alerta' : 'ok' } as Kpi] : []),
    ]
    return r(`Así va todo hoy, **${fecha(hoy)}**:`, {
      kpis, grafica: { titulo: 'Activos por estatus', datos: contar(acts, a => COLOR_ESTATUS[a.estatus] ?? a.estatus).map(([etiqueta, valor]) => ({ etiqueta, valor, ruta: `/activos?estatus=${sinAcentos(etiqueta)}` })) },
      sugerencias: ['Activos por empresa', '¿Qué vence en los próximos 30 días?', '¿Qué resguardos faltan por firmar?'] })
  }

  // ── Número económico siguiente ──
  if (/(numero economico|economico).*(sigue|siguiente|toca|proximo)|siguiente (numero )?economico/.test(p)) {
    const PRE: [RegExp, string, string][] = [[/vehicul|camion|camioneta|auto/, 'V', 'vehículos'], [/computo|laptop|computadora|pc|informatic/, 'EC', 'equipo de cómputo'], [/maquinaria pesada|retro|excavadora|pesada/, 'MP', 'maquinaria pesada'],
      [/maquinaria ligera|ligera|equipo menor/, 'ML', 'maquinaria ligera'], [/herramienta/, 'HE', 'herramientas'], [/topograf|estacion total/, 'ET', 'equipo topográfico'], [/mobiliario|mueble|escritorio|silla/, 'MB', 'mobiliario'], [/remolque/, 'RM', 'remolques'], [/infraestructura/, 'IT', 'infraestructura temporal']]
    const elegido = PRE.filter(([re]) => re.test(p))
    const usar = elegido.length ? elegido : PRE.slice(0, 4)
    const res = await Promise.all(usar.map(async ([, pre, t]) => { const { data } = await supabase.rpc('siguiente_economico', { p_prefijo: pre }); return `**${t}**: ${data ?? '—'}` }))
    return r(`Siguiente número económico libre:\n${lista(res)}`, { sugerencias: ['¿Cómo pongo el número económico?', '¿Qué número económico sigue para maquinaria pesada?'] })
  }

  // ── Resguardos por firmar / movimientos ──
  if (/(por firmar|sin firma|falta(n)? (la )?firma|pendientes? de firma|firmas pendientes)/.test(p) || /(ultimos|recientes) movimientos|movimientos (de hoy|de la semana|recientes)|que se asigno/.test(p)) {
    if (!puede('/movimientos')) return sinPermiso('los resguardos')
    const porFirmar = /firm/.test(p)
    let q = supabase.from('v_movimientos').select('id,folio,tipo,fecha,empresa,a_empleado,a_ubicacion,num_activos,firmado_ambas,cancelado').eq('cancelado', false).order('fecha', { ascending: false }).limit(porFirmar ? 200 : 15)
    if (porFirmar) q = q.eq('firmado_ambas', false)
    const xs = ((await q).data ?? []) as { id: string; folio: string; tipo: string; fecha: string; empresa: string; a_empleado: string | null; a_ubicacion: string | null; num_activos: number; firmado_ambas: boolean }[]
    if (!xs.length) return r(porFirmar ? 'Todos los resguardos están firmados.' : 'No hay movimientos recientes.')
    const txt = lista(xs.map(m => `[${m.folio}](#/resguardos/${m.id}) · ${m.tipo} · ${m.a_empleado ?? m.a_ubicacion ?? '—'} · ${m.num_activos} activo(s) · ${fecha(m.fecha)}${!m.firmado_ambas ? ' · **sin firma**' : ''}`))
    return r(porFirmar ? `Hay **${xs.length}** resguardo(s) sin firmar completos:\n${txt}` : `Los últimos ${xs.length} movimientos:\n${txt}`,
      { acciones: [{ texto: porFirmar ? 'Ver por firmar' : 'Últimos movimientos', ruta: '/movimientos' }], grafica: porFirmar ? undefined : { titulo: 'Por tipo', datos: contar(xs, m => m.tipo).map(([etiqueta, valor]) => ({ etiqueta, valor })) },
        sugerencias: porFirmar ? ['¿Cómo firmo un resguardo?', 'Últimos movimientos'] : ['¿Qué resguardos faltan por firmar?', '¿Cómo transfiero un activo?'] })
  }

  // ── Préstamos ──
  if (/prestam|deben regresar|regresar equipo/.test(p)) {
    if (!puede('/prestamos')) return sinPermiso('los préstamos')
    const { data } = await supabase.from('v_prestamos').select('activo_id,codigo,descripcion,empleado,fecha_devolucion').order('fecha_devolucion')
    const xs = (data ?? []) as { activo_id: string; codigo: string; descripcion: string; empleado: string; fecha_devolucion: string }[]
    const venc = xs.filter(x => x.fecha_devolucion < hoy)
    if (!xs.length) return r('No hay préstamos con fecha de regreso.', { sugerencias: ['¿Cómo presto un equipo?'] })
    return r(`Hay **${xs.length}** préstamo(s); **${venc.length}** ya debió regresar.\n${lista((venc.length ? venc : xs).map(x => `[${x.codigo}](#/activos/${x.activo_id}) ${x.descripcion} · ${x.empleado} · ${x.fecha_devolucion < hoy ? 'debió regresar' : 'regresa'} el ${fecha(x.fecha_devolucion)}`))}`,
      { kpis: [{ etiqueta: 'Préstamos', valor: num(xs.length) }, { etiqueta: 'Vencidos', valor: num(venc.length), tono: venc.length ? 'peligro' : 'ok' }], acciones: [{ texto: 'Ir a Préstamos', ruta: '/prestamos' }] })
  }

  // ── Servicios por pagar ──
  if (/(servicio|recibo|luz|cfe|agua|oomsapas|internet|telmex|pagar|pago).*(vencid|pagar|pendient|semana|mes|proxim|hay)|que (hay que|tengo que) pagar|servicios (vencidos|pendientes|por pagar)/.test(p) && !/como/.test(p)) {
    if (!puede('/servicios')) return sinPermiso('los servicios por pagar')
    const dias = /semana/.test(p) ? 7 : /mes/.test(p) ? 31 : 15
    const { data } = await supabase.from('v_servicios_inmuebles').select('id,inmueble_id,inmueble,concepto,tipo,proveedor,monto,fecha_limite,fiscal,empresa').eq('pagado', false).lte('fecha_limite', enDias(dias)).order('fecha_limite').limit(300)
    const xs = (data ?? []) as { inmueble_id: string; inmueble: string; concepto: string; tipo: string; proveedor: string | null; monto: number | null; fecha_limite: string; fiscal: boolean | null; empresa: string }[]
    if (!xs.length) return r(`No hay servicios por pagar en los próximos ${dias} días.`, { acciones: [{ texto: 'Ir a Servicios', ruta: '/servicios' }] })
    const venc = xs.filter(x => x.fecha_limite < hoy)
    const total = xs.reduce((s, x) => s + Number(x.monto ?? 0), 0)
    return r(`**${venc.length}** servicio(s) vencido(s) y **${xs.length - venc.length}** por vencer en ${dias} días:\n${lista(xs.map(x => `${x.concepto} · [${x.inmueble}](#/inmuebles/${x.inmueble_id}) · ${x.fecha_limite < hoy ? '**venció**' : 'vence'} ${fecha(x.fecha_limite)}${x.monto ? ' · ' + pesos(x.monto) : ''}${x.fiscal == null ? '' : x.fiscal ? ' · fiscal' : ' · no fiscal'}`), 15)}`,
      { kpis: [{ etiqueta: 'Vencidos', valor: num(venc.length), tono: venc.length ? 'peligro' : 'ok', ruta: '/servicios' }, { etiqueta: `Próximos ${dias} días`, valor: num(xs.length - venc.length), tono: 'alerta' }, ...(total ? [{ etiqueta: 'Monto conocido', valor: pesos(total) } as Kpi] : [])],
        grafica: { titulo: 'Por tipo de servicio', datos: contar(xs, x => x.tipo).map(([etiqueta, valor]) => ({ etiqueta, valor })) },
        acciones: [{ texto: 'Ir a Servicios', ruta: '/servicios' }], sugerencias: ['¿Cuánto pagamos de renta al mes?', '¿Cómo registro un pago?'] })
  }

  // ── Rentas e inmuebles ──
  if (/(renta|arrend|contrato(s)? de renta|rentado|rentados|propios)/.test(p) && !/como/.test(p)) {
    if (!puede('/inmuebles')) return sinPermiso('los inmuebles')
    const { data } = await supabase.from('inmuebles').select('id,codigo,nombre,tenencia,arrendador,renta_monto,renta_dia,contrato_vence,empresas(nombre_corto,nombre)').eq('activo', true).order('nombre')
    const xs = (data ?? []) as unknown as { id: string; codigo: string; nombre: string; tenencia: string | null; arrendador: string | null; renta_monto: number | null; renta_dia: string | null; contrato_vence: string | null; empresas: { nombre_corto: string | null; nombre: string } | null }[]
    const rent = xs.filter(x => x.tenencia === 'rentado')
    const total = rent.reduce((s, x) => s + Number(x.renta_monto ?? 0), 0)
    const vence = /(venc|vence|vencen|contrato)/.test(p)
    if (vence) {
      const lim = enDias(60)
      const vv = rent.filter(x => x.contrato_vence && x.contrato_vence <= lim).sort((a, b) => a.contrato_vence!.localeCompare(b.contrato_vence!))
      if (!vv.length) return r('Ningún contrato de renta vence en los próximos 60 días.', { acciones: [{ texto: 'Ir a Inmuebles', ruta: '/inmuebles' }] })
      const ya = vv.filter(x => x.contrato_vence! < hoy)
      return r(`**${ya.length}** contrato(s) de renta **vencido(s)** y **${vv.length - ya.length}** que vencen en 60 días:\n${lista(vv.map(x => `[${x.nombre}](#/inmuebles/${x.id}) · ${x.contrato_vence! < hoy ? '**venció**' : 'vence'} ${fecha(x.contrato_vence)} · ${x.arrendador ?? 'sin arrendador'}${x.renta_monto ? ' · ' + pesos(x.renta_monto) : ''}`), 15)}`,
        { kpis: [{ etiqueta: 'Vencidos', valor: num(ya.length), tono: ya.length ? 'peligro' : 'ok' }, { etiqueta: 'Por vencer (60 días)', valor: num(vv.length - ya.length), tono: 'alerta' }], acciones: [{ texto: 'Ir a Inmuebles', ruta: '/inmuebles' }], sugerencias: ['¿Cuánto pagamos de renta al mes?'] })
    }
    if (!rent.length) return r('No hay inmuebles marcados como **rentados** todavía. En la ficha de cada inmueble se captura la tenencia, el arrendador y la renta.', { acciones: [{ texto: 'Ir a Inmuebles', ruta: '/inmuebles' }] })
    const porEmp = Object.entries(rent.reduce<Record<string, number>>((g, x) => { const k = x.empresas?.nombre_corto || x.empresas?.nombre || '—'; g[k] = (g[k] ?? 0) + Number(x.renta_monto ?? 0); return g }, {})).sort((a, b) => b[1] - a[1])
    return r(`Se rentan **${rent.length}** inmuebles por un total de **${pesos(total)}** al mes (${xs.filter(x => x.tenencia === 'propio').length} son propios).\n${lista(rent.filter(x => x.renta_monto).sort((a, b) => Number(b.renta_monto) - Number(a.renta_monto)).map(x => `[${x.nombre}](#/inmuebles/${x.id}) · ${pesos(x.renta_monto)}${x.renta_dia ? ' · paga el ' + x.renta_dia : ''}`), 10)}`,
      { kpis: [{ etiqueta: 'Renta mensual', valor: pesos(total), tono: 'neutro' }, { etiqueta: 'Rentados', valor: num(rent.length) }, { etiqueta: 'Propios', valor: num(xs.filter(x => x.tenencia === 'propio').length) }],
        grafica: { titulo: 'Renta mensual por empresa', datos: porEmp.map(([etiqueta, valor]) => ({ etiqueta, valor })), unidad: 'MXN' },
        acciones: [{ texto: 'Ir a Inmuebles', ruta: '/inmuebles' }], sugerencias: ['¿Qué contratos de renta están vencidos?', '¿Qué servicios están vencidos?'] })
  }
  if (/oficinas? generales?|oficinas centrales/.test(p) && !/como/.test(p)) {
    const { data } = await supabase.from('inmuebles').select('id,nombre,municipio,ubicacion_id').eq('oficina_general', true).eq('activo', true).order('nombre')
    const xs = (data ?? []) as { id: string; nombre: string; municipio: string | null; ubicacion_id: string | null }[]
    return r(xs.length ? `Las **oficinas generales** (ubicación para activos de cualquier empresa) son:\n${lista(xs.map(x => `[${x.nombre}](#/inmuebles/${x.id})${x.municipio ? ' · ' + x.municipio : ''}${x.ubicacion_id ? ` · [ver activos](#/activos?ubicacion=${x.ubicacion_id})` : ''}`))}` : 'No hay oficinas generales marcadas.',
      { acciones: [{ texto: 'Ver oficinas generales', ruta: '/inmuebles?grupo=generales' }], sugerencias: ['¿Cómo funcionan las oficinas generales?'] })
  }
  if (/(campamento|hospedaje|inmueble|terreno|bodega|predio|oficinas)/.test(p) && !/donde esta|como/.test(p)) {
    if (!puede('/inmuebles')) return sinPermiso('los inmuebles')
    const { data } = await supabase.from('inmuebles').select('id,codigo,nombre,tipo,tenencia,municipio,empresas(nombre_corto,nombre)').eq('activo', true).order('nombre')
    let xs = (data ?? []) as unknown as { id: string; codigo: string; nombre: string; tipo: string; tenencia: string | null; municipio: string | null; empresas: { nombre_corto: string | null; nombre: string } | null }[]
    const tipo = /campamento/.test(p) ? 'campamento' : /hospedaje/.test(p) ? 'hospedaje' : /terreno/.test(p) ? 'terreno' : /bodega/.test(p) ? 'bodega' : /oficina/.test(p) ? 'oficina' : null
    if (tipo) xs = xs.filter(x => x.tipo === tipo)
    return r(`Hay **${xs.length}** ${tipo ? tipo + '(s)' : 'inmuebles'}:\n${lista(xs.map(x => `[${x.nombre}](#/inmuebles/${x.id}) · ${x.empresas?.nombre_corto || x.empresas?.nombre || ''}${x.municipio ? ' · ' + x.municipio : ''}${x.tenencia ? ' · ' + x.tenencia : ''}`), 15)}`,
      { grafica: { titulo: tipo ? 'Por municipio' : 'Por tipo', datos: contar(xs, x => tipo ? x.municipio : x.tipo).map(([etiqueta, valor]) => ({ etiqueta, valor })) }, acciones: [{ texto: 'Ir a Inmuebles', ruta: '/inmuebles' }], sugerencias: ['¿Cuánto pagamos de renta al mes?', '¿Cuáles son las oficinas generales?'] })
  }

  // ── Vigencias ──
  if (/vence|vencid|vigenc|poliza|seguro|predial|verificacion|tarjeta de circulacion|uso de suelo|proteccion civil/.test(p) && !/licencia(s)? de software|licencias y cuentas|contrato|ticket/.test(p)) {
    if (!puede('/vigencias')) return sinPermiso('las vigencias')
    const dias = Number(p.match(/(\d+)\s*dias/)?.[1] ?? (/semana/.test(p) ? 7 : /ano|año/.test(p) ? 365 : 30))
    const { data } = await supabase.from('v_vigencias').select('tipo,numero,fecha_vencimiento,activo_id,activo_codigo,activo_descripcion,empleado,empleado_id,inmueble_id,inmueble,empresa_corto').order('fecha_vencimiento')
    const lim = enDias(dias)
    const xs = ((data ?? []) as { tipo: string; fecha_vencimiento: string; activo_id: string | null; activo_codigo: string | null; activo_descripcion: string | null; empleado: string | null; empleado_id: string | null; inmueble_id: string | null; inmueble: string | null; empresa_corto: string }[])
      .filter(x => x.fecha_vencimiento <= lim)
    if (!xs.length) return r(`Nada vence en los próximos ${dias} días.`, { sugerencias: ['¿Qué vence en los próximos 90 días?'] })
    const de = (x: typeof xs[number]) => x.activo_id ? `[${x.activo_codigo}](#/activos/${x.activo_id}) ${x.activo_descripcion}` : x.inmueble_id ? `[${x.inmueble}](#/inmuebles/${x.inmueble_id})` : `[${x.empleado}](#/empleados/${x.empleado_id})`
    const venc = xs.filter(x => x.fecha_vencimiento < hoy).length
    return r(`**${venc}** documento(s) vencido(s) y **${xs.length - venc}** que vencen en ${dias} días:\n${lista(xs.map(x => `${TIPOS_DOC[x.tipo]?.texto ?? x.tipo} de ${de(x)} · ${x.fecha_vencimiento < hoy ? '**venció**' : 'vence'} ${fecha(x.fecha_vencimiento)}`))}`,
      { kpis: [{ etiqueta: 'Vencidos', valor: num(venc), tono: venc ? 'peligro' : 'ok', ruta: '/vigencias' }, { etiqueta: `Vencen en ${dias} días`, valor: num(xs.length - venc), tono: 'alerta', ruta: '/vigencias' }],
        grafica: { titulo: 'Por tipo de documento', datos: contar(xs, x => TIPOS_DOC[x.tipo]?.texto ?? x.tipo).map(([etiqueta, valor]) => ({ etiqueta, valor })) },
        acciones: [{ texto: 'Ir a Vigencias', ruta: '/vigencias' }], sugerencias: ['¿Qué contratos de renta vencen?', '¿Qué licencias vencen pronto?'] })
  }

  // ── Licencias y contratos ──
  if (/licencia(s)?( de software| y cuentas)?|suscripcion|office|antivirus|cuentas de/.test(p) && !/manejo/.test(p)) {
    if (!puede('/licencias')) return sinPermiso('las licencias')
    const { data } = await supabase.from('v_licencias').select('id,nombre,fabricante,asientos,usados,fecha_vencimiento,dias_restantes,empresa').eq('activo', true).order('fecha_vencimiento', { nullsFirst: false })
    const xs = (data ?? []) as { nombre: string; fabricante: string | null; asientos: number | null; usados: number | null; fecha_vencimiento: string | null; dias_restantes: number | null; empresa: string }[]
    const pronto = xs.filter(x => x.dias_restantes != null && x.dias_restantes <= 60)
    return r(`Hay **${xs.length}** licencia(s) o cuenta(s); **${pronto.length}** vencen en 60 días o ya vencieron:\n${lista((pronto.length ? pronto : xs).map(x => `${x.nombre}${x.fabricante ? ' (' + x.fabricante + ')' : ''} · ${x.usados ?? 0}/${x.asientos ?? '∞'} usadas · ${x.fecha_vencimiento ? (x.dias_restantes! < 0 ? '**venció** ' : 'vence ') + fecha(x.fecha_vencimiento) : 'sin vencimiento'}`))}`,
      { acciones: [{ texto: 'Ir a Licencias', ruta: '/licencias' }] })
  }
  if (/contrato|poliza de mantenimiento|garantia extendida|soporte/.test(p) && !/renta/.test(p)) {
    if (!puede('/contratos')) return sinPermiso('los contratos')
    const { data } = await supabase.from('v_contratos').select('id,nombre,tipo,proveedor,vencimiento,dias_restantes,empresa,equipos').eq('activo', true).order('vencimiento', { nullsFirst: false })
    const xs = (data ?? []) as { nombre: string; tipo: string; proveedor: string | null; vencimiento: string | null; dias_restantes: number | null; empresa: string; equipos: number | null }[]
    if (!xs.length) return r('No hay contratos ni pólizas registrados.', { acciones: [{ texto: 'Ir a Contratos', ruta: '/contratos' }] })
    return r(`Hay **${xs.length}** contrato(s) y póliza(s):\n${lista(xs.map(x => `${x.nombre} · ${x.tipo}${x.proveedor ? ' · ' + x.proveedor : ''} · ${x.vencimiento ? (x.dias_restantes! < 0 ? '**venció** ' : 'vence ') + fecha(x.vencimiento) : 'sin vencimiento'}`))}`,
      { acciones: [{ texto: 'Ir a Contratos', ruta: '/contratos' }], sugerencias: ['¿Qué contratos de renta vencen?'] })
  }

  // ── Mesa de ayuda ──
  if (/ticket|mesa de ayuda|soporte tecnico|tics pendientes/.test(p)) {
    if (!puede('/tickets')) return sinPermiso('la mesa de ayuda')
    const { data } = await supabase.from('tickets_ayuda').select('id,creado,nombre,area,categoria,urgencia,descripcion,estado,empresa_txt').in('estado', ['pendiente', 'en_proceso']).order('creado', { ascending: false }).limit(200)
    const xs = (data ?? []) as { creado: string; nombre: string; area: string | null; categoria: string | null; urgencia: string | null; descripcion: string; estado: string }[]
    if (!xs.length) return r('No hay tickets abiertos en la mesa de ayuda.', { acciones: [{ texto: 'Ir a Mesa de ayuda', ruta: '/tickets' }] })
    return r(`Hay **${xs.length}** ticket(s) abiertos (${xs.filter(x => x.estado === 'pendiente').length} pendientes, ${xs.filter(x => x.estado === 'en_proceso').length} en proceso):\n${lista(xs.map(x => `${x.urgencia ? '**' + x.urgencia + '** · ' : ''}${x.nombre}${x.area ? ' (' + x.area + ')' : ''} · ${x.descripcion.slice(0, 80)} · ${fecha(x.creado)}`), 10)}`,
      { grafica: { titulo: 'Por urgencia', datos: contar(xs, x => x.urgencia).map(([etiqueta, valor]) => ({ etiqueta, valor })) }, acciones: [{ texto: 'Ir a Mesa de ayuda', ruta: '/tickets' }] })
  }

  // ── Fallas en inmuebles ──
  if (/falla(s)? (en|de) (los )?inmueble|gotera|fuga|plomeria/.test(p)) {
    if (!puede('/inmuebles')) return sinPermiso('las fallas en inmuebles')
    const { data } = await supabase.from('fallas_inmuebles').select('id,creado,inmueble_txt,categoria,urgencia,descripcion,estado,responsable').neq('estado', 'resuelto').order('creado', { ascending: false }).limit(200)
    const xs = (data ?? []) as { creado: string; inmueble_txt: string | null; categoria: string | null; urgencia: string | null; descripcion: string; estado: string; responsable: string | null }[]
    if (!xs.length) return r('No hay fallas abiertas en inmuebles.', { acciones: [{ texto: 'Ver fallas en inmuebles', ruta: '/fallas-inmuebles' }] })
    return r(`Hay **${xs.length}** falla(s) abiertas en inmuebles:\n${lista(xs.map(x => `${x.inmueble_txt ?? '—'} · ${x.categoria ?? ''} · ${x.descripcion.slice(0, 70)}${x.responsable ? ' · ' + x.responsable : ''}`), 10)}`,
      { grafica: { titulo: 'Por inmueble', datos: contar(xs, x => x.inmueble_txt).map(([etiqueta, valor]) => ({ etiqueta, valor })) }, acciones: [{ texto: 'Ver fallas en inmuebles', ruta: '/fallas-inmuebles' }] })
  }

  // ── Mantenimiento ──
  if (/mantenim|preventiv|afinacion|orden(es)? de trabajo/.test(p)) {
    if (!puede('/mantenimiento')) return sinPermiso('el mantenimiento')
    const { data } = await supabase.from('v_mantenimiento').select('activo_id,codigo,descripcion,plan,restante,disparo,estado').neq('estado', 'ok').order('restante')
    const xs = (data ?? []) as { activo_id: string; codigo: string; descripcion: string; plan: string; restante: number; disparo: string; estado: string }[]
    if (!xs.length) return r('Todos los preventivos están al día.', { acciones: [{ texto: 'Ir a Mantenimiento', ruta: '/mantenimiento' }] })
    const u = (x: typeof xs[number]) => x.disparo === 'horas' ? 'h' : x.disparo === 'km' ? 'km' : 'días'
    const v = xs.filter(x => x.estado === 'vencido').length
    return r(`**${v}** servicio(s) vencido(s) y **${xs.length - v}** próximos:\n${lista(xs.map(x => `[${x.codigo}](#/activos/${x.activo_id}) ${x.descripcion} · ${x.plan} · ${x.restante < 0 ? `pasado por ${num(-x.restante)} ${u(x)}` : `faltan ${num(x.restante)} ${u(x)}`}`))}`,
      { kpis: [{ etiqueta: 'Vencidos', valor: num(v), tono: v ? 'peligro' : 'ok' }, { etiqueta: 'Próximos', valor: num(xs.length - v), tono: 'alerta' }], acciones: [{ texto: 'Ir a Mantenimiento', ruta: '/mantenimiento' }] })
  }

  // ── Reportes de falla de equipos ──
  if (/reporte|falla|descompuest|danad|robo|extravi|averia/.test(p)) {
    if (!puede('/reportes')) return sinPermiso('los reportes de falla')
    const { data } = await supabase.from('reportes').select('folio,tipo,prioridad,descripcion,activo_id,ticket_externo,activos(codigo)').in('estatus', ['abierto', 'en_proceso']).order('created_at', { ascending: false })
    const xs = (data ?? []) as unknown as { folio: string; prioridad: string; descripcion: string; activo_id: string; ticket_externo: string | null; activos: { codigo: string } | null }[]
    if (!xs.length) return r('No hay reportes de falla abiertos.', { sugerencias: ['¿Cómo se reporta una falla?', '¿Hay tickets pendientes?'] })
    return r(`Hay **${xs.length}** reporte(s) por atender:\n${lista(xs.map(x => `${x.folio} · [${x.activos?.codigo}](#/activos/${x.activo_id}) · ${x.prioridad} · ${x.descripcion}${x.ticket_externo ? ' · ticket ' + x.ticket_externo : ''}`))}`,
      { grafica: { titulo: 'Por prioridad', datos: contar(xs, x => x.prioridad).map(([etiqueta, valor]) => ({ etiqueta, valor })) }, acciones: [{ texto: 'Ir a Reportes', ruta: '/reportes' }] })
  }

  // ── Compras, gastos, requisiciones, incidencias (según permisos) ──
  if (/orden(es)? de compra|\boc\b|compras? por autorizar/.test(p)) {
    if (!puede('/compras')) return sinPermiso('compras')
    const { data, error } = await supabase.from('compras_oc').select('folio,estado,fecha,empresa_txt,proveedor,solicitante,total_mxn').eq('estado', 'por_autorizar').order('fecha', { ascending: false }).limit(100)
    if (error) return sinPermiso('las órdenes de compra')
    const xs = (data ?? []) as { folio: string; fecha: string; empresa_txt: string | null; proveedor: string | null; solicitante: string | null; total_mxn: number | null }[]
    return r(xs.length ? `**${xs.length}** orden(es) de compra por autorizar, por **${pesos(xs.reduce((s, x) => s + Number(x.total_mxn ?? 0), 0))}**:\n${lista(xs.map(x => `${x.folio} · ${x.proveedor ?? ''} · ${x.empresa_txt ?? ''} · ${pesos(x.total_mxn)} · ${x.solicitante ?? ''}`))}` : 'No hay órdenes de compra por autorizar.',
      { acciones: [{ texto: 'Ir a Compras', ruta: '/compras' }], sugerencias: ['¿Qué gastos están pendientes?'] })
  }
  if (/gasto|comprobacion|reembolso/.test(p) && !/como/.test(p)) {
    if (!puede('/compras')) return sinPermiso('los gastos')
    const { data, error } = await supabase.from('compras_gastos').select('folio,estado,tipo,solicitante,empresa_txt,monto_solicitado').in('estado', ['pendiente', 'recibida']).order('fecha_registro', { ascending: false }).limit(100)
    if (error) return sinPermiso('los gastos')
    const xs = (data ?? []) as { folio: string; estado: string; tipo: string | null; solicitante: string | null; empresa_txt: string | null; monto_solicitado: number | null }[]
    return r(xs.length ? `**${xs.length}** solicitud(es) de gasto o comprobación pendientes:\n${lista(xs.map(x => `${x.folio} · ${x.tipo ?? ''} · ${x.solicitante ?? ''} · ${pesos(x.monto_solicitado)} · ${x.estado}`))}` : 'No hay gastos pendientes.', { acciones: [{ texto: 'Ir a Compras', ruta: '/compras' }] })
  }
  if (/requisicion/.test(p) && !/como/.test(p)) {
    if (!puede('/requisiciones')) return sinPermiso('las requisiciones')
    const { data, error } = await supabase.from('compras_requisiciones').select('folio,estado,fecha,solicitante,empresa_txt,obra,insumo').ilike('estado', 'pendiente%').order('fecha', { ascending: false }).limit(100)
    if (error) return sinPermiso('las requisiciones')
    const xs = (data ?? []) as { folio: string; fecha: string; solicitante: string | null; empresa_txt: string | null; obra: string | null; insumo: string | null }[]
    return r(xs.length ? `**${xs.length}** requisición(es) pendientes:\n${lista(xs.map(x => `${x.folio} · ${x.solicitante ?? ''} · ${x.obra ?? x.empresa_txt ?? ''}${x.insumo ? ' · ' + x.insumo : ''} · ${fecha(x.fecha)}`))}` : 'No hay requisiciones pendientes.', { acciones: [{ texto: 'Ir a Requisiciones', ruta: '/requisiciones' }] })
  }
  if (/incidencia|vacacion|permiso(s)? de|falta(s)? de personal/.test(p) && !/como/.test(p)) {
    if (!puede('/incidencias')) return sinPermiso('las incidencias de RH')
    const { data, error } = await supabase.from('rh_incidencias').select('folio,estado,nombre,tipo,fecha_inicio,fecha_fin,empresa_txt').in('estado', ['pendiente_jefe', 'autorizada_jefe']).order('fecha_registro', { ascending: false }).limit(100)
    if (error) return sinPermiso('las incidencias de RH')
    const xs = (data ?? []) as { folio: string; estado: string; nombre: string; tipo: string | null; fecha_inicio: string | null; fecha_fin: string | null }[]
    return r(xs.length ? `**${xs.length}** incidencia(s) por atender:\n${lista(xs.map(x => `${x.folio} · ${x.nombre} · ${x.tipo ?? ''} · ${fecha(x.fecha_inicio)}${x.fecha_fin && x.fecha_fin !== x.fecha_inicio ? ' al ' + fecha(x.fecha_fin) : ''} · ${x.estado === 'pendiente_jefe' ? 'espera al jefe' : 'espera a RH'}`))}` : 'No hay incidencias pendientes.', { acciones: [{ texto: 'Ir a Incidencias', ruta: '/incidencias' }] })
  }

  // ── Almacén ──
  if (/minimo|surtir|almacen|existencia|cuantos (cascos|chalecos|guantes|discos|brocas|lentes|botas)|consumible|epp/.test(p)) {
    if (!puede('/almacen')) return sinPermiso('el almacén')
    const { data } = await supabase.from('v_existencias').select('*')
    const ex = (data ?? []) as Existencia[]
    const palabra = p.match(/(cascos?|chalecos?|guantes?|discos?|brocas?|lentes|botas?|cinta)/)?.[1]?.replace(/s$/, '')
    if (palabra) {
      const m = ex.filter(e => sinAcentos(e.nombre).includes(palabra))
      if (!m.length) return r(`No encontré "${palabra}" en el almacén.`)
      const total = m.reduce((s, e) => s + Number(e.existencia), 0)
      return r(`Hay **${num(total)}** ${plural(m[0].unidad, total)} de ${m[0].nombre}:\n${lista(m.map(e => `${e.ubicacion ?? 'sin lugar'} (${e.empresa}): ${num(e.existencia)}`))}`)
    }
    const b = bajoMinimo(ex)
    return r(b.length ? `**${b.length}** artículo(s) bajo mínimo:\n${lista(b.map(t => `${t.nombre} · ${t.empresa}: ${num(t.total)} de ${num(t.minimo)}`))}` : 'Todo el material está por arriba de su mínimo.', { acciones: [{ texto: 'Ir a Almacén', ruta: '/almacen?bajo=1' }] })
  }
  if (/solicitud|pidieron|pedidos/.test(p)) {
    const { data } = await supabase.from('solicitudes').select('folio,estatus,solicitante,motivo').in('estatus', ['pendiente', 'aprobada']).order('created_at', { ascending: false })
    const xs = (data ?? []) as { folio: string; estatus: string; solicitante: string | null; motivo: string | null }[]
    return r(xs.length ? `**${xs.filter(x => x.estatus === 'pendiente').length}** por aprobar y **${xs.filter(x => x.estatus === 'aprobada').length}** por entregar:\n${lista(xs.map(x => `${x.folio} · ${x.estatus === 'pendiente' ? 'por aprobar' : 'por entregar'} · ${x.solicitante ?? ''}${x.motivo ? ' · ' + x.motivo : ''}`))}` : 'No hay solicitudes abiertas.', { acciones: [{ texto: 'Ir a Solicitudes', ruta: '/solicitudes' }] })
  }

  // ── Bajas ──
  if (/(bajas? (recientes|de activos|del mes)|que se dio de baja|dados de baja)/.test(p)) {
    const { data } = await supabase.from('bajas_activos').select('id,folio,motivo,estatus,created_at,activo_id,activos(codigo,descripcion)').order('created_at', { ascending: false }).limit(20)
    const xs = (data ?? []) as unknown as { folio: string; motivo: string; estatus: string; created_at: string; activo_id: string; activos: { codigo: string; descripcion: string } | null }[]
    return r(xs.length ? `Las últimas bajas:\n${lista(xs.map(x => `${x.folio} · [${x.activos?.codigo}](#/activos/${x.activo_id}) ${x.activos?.descripcion ?? ''} · ${x.motivo} · ${x.estatus} · ${fecha(x.created_at)}`))}` : 'No hay bajas registradas.', { acciones: [{ texto: 'Ir a Bajas', ruta: '/bajas' }], sugerencias: ['¿Cómo reactivo un activo dado de baja?'] })
  }

  // ── Empleados ──
  if (/(cuantos|lista de|total de) (empleados|personas|trabajadores)|empleados por empresa/.test(p)) {
    const { data } = await supabase.from('empleados').select('id,empresas(nombre_corto,nombre)').eq('activo', true).limit(5000)
    const xs = (data ?? []) as unknown as { empresas: { nombre_corto: string | null; nombre: string } | null }[]
    const g = contar(xs, x => x.empresas?.nombre_corto || x.empresas?.nombre)
    return r(`Hay **${num(xs.length)}** empleados activos.`, { grafica: { titulo: 'Empleados por empresa', datos: g.map(([etiqueta, valor]) => ({ etiqueta, valor })) }, acciones: [{ texto: 'Ir a Empleados', ruta: '/empleados' }], sugerencias: ['¿Qué empleados no tienen activos?'] })
  }
  if (/(empleados|quienes|personas) (sin|no tienen) (activos|equipo)/.test(p)) {
    const [acts, { data }] = await Promise.all([activos(), supabase.from('empleados').select('id,nombres,apellidos,puesto').eq('activo', true).limit(5000)])
    const con = new Set(acts.map(a => a.responsable_id).filter(Boolean))
    const xs = ((data ?? []) as { id: string; nombres: string; apellidos: string | null; puesto: string | null }[]).filter(e => !con.has(e.id))
    return r(`**${xs.length}** empleado(s) activos no tienen ningún activo asignado:\n${lista(xs.map(e => `[${e.nombres} ${e.apellidos ?? ''}](#/empleados/${e.id})${e.puesto ? ' · ' + e.puesto : ''}`), 15)}`, { acciones: [{ texto: 'Ir a Empleados', ruta: '/empleados' }] })
  }

  // ── Activos ──
  const acts = await activos()
  if (/(por|segun) (categoria|empresa|marca|ubicacion|estatus)|grafica|distribucion/.test(p) || /activos por/.test(p)) {
    const campo = /empresa/.test(p) ? 'empresa' : /marca/.test(p) ? 'marca' : /ubicacion/.test(p) ? 'ubicacion' : /estatus|estado/.test(p) ? 'estatus' : 'categoria'
    const g = contar(acts, a => (a as unknown as Record<string, string | null>)[campo])
    const tit: Record<string, string> = { empresa: 'empresa', marca: 'marca', ubicacion: 'ubicación', estatus: 'estatus', categoria: 'categoría' }
    return r(`**${num(acts.length)}** activos (sin bajas) por ${tit[campo]}:`, { grafica: { titulo: `Activos por ${tit[campo]}`, datos: g.slice(0, 15).map(([etiqueta, valor]) => ({ etiqueta, valor })) },
      sugerencias: ['Activos por empresa', 'Activos por categoría', 'Activos por marca'].filter(s => !s.includes(tit[campo])) })
  }
  if (/sin (responsable|asignar|ubicacion|numero economico|economico)/.test(p)) {
    const f = /ubicacion/.test(p) ? (a: Act) => !a.ubicacion : /economico/.test(p) ? (a: Act) => !a.numero_economico : (a: Act) => a.estatus === 'disponible'
    const xs = acts.filter(f)
    return r(`**${xs.length}** activo(s) ${/ubicacion/.test(p) ? 'sin ubicación' : /economico/.test(p) ? 'sin número económico' : 'disponibles (sin responsable)'}:\n${lista(xs.map(etiqueta), 15)}`, { grafica: { titulo: 'Por empresa', datos: contar(xs, a => a.empresa).map(([etiqueta, valor]) => ({ etiqueta, valor })) } })
  }
  const placa = pregunta.match(/\b([A-Z]{2,3}[- ]?\d{2,4}[- ]?[A-Z0-9]{0,3})\b/i)
  if (/placa/.test(p) && placa) {
    const k = placa[1].replace(/[\s-]/g, '').toUpperCase()
    const a = acts.find(x => (x.placa ?? '').replace(/[\s-]/g, '').toUpperCase() === k)
    return r(a ? `La placa **${a.placa}** es de ${etiqueta(a)}: está **${a.estatus}**${a.responsable ? `, la trae **${a.responsable}**` : ''} (${a.empresa}).` : `No encontré la placa ${placa[1]}.`)
  }
  const codigo = pregunta.match(/act-?\s?0*(\d+)/i)
  if (codigo) {
    const a = acts.find(x => Number(x.codigo.replace(/\D/g, '')) === Number(codigo[1]))
    return r(a ? `${etiqueta(a)} está **${a.estatus}**${a.responsable ? `, lo tiene **${a.responsable}**` : ''}${a.ubicacion ? ` en ${a.ubicacion}` : ''} (${a.empresa}).` : 'No encontré ese código.',
      a ? { acciones: [{ texto: 'Abrir ficha', ruta: `/activos/${a.id}` }], sugerencias: [...(a.responsable ? [`¿Qué tiene asignado ${a.responsable}?`] : []), '¿Cómo transfiero un activo?'] } : {})
  }
  const { data: emps } = await supabase.from('empleados').select('id,nombres,apellidos,puesto').eq('activo', true).limit(5000)
  const persona = ((emps ?? []) as { id: string; nombres: string; apellidos: string | null; puesto: string | null }[]).find(e => {
    const n = sinAcentos(e.nombres).split(' ')[0], a = sinAcentos(e.apellidos ?? '').split(' ')[0]
    const ambos = n.length > 2 && a.length > 2 && new RegExp(`\\b${n}\\b`).test(p) && new RegExp(`\\b${a}\\b`).test(p)
    return ambos || (n.length > 2 && new RegExp(`\\b${n}\\b`).test(p)) || (a.length > 3 && new RegExp(`\\b${a}\\b`).test(p))
  })
  if (persona && /(tiene|asignad|resguardo|trae|de |equipo de|activos de)/.test(p)) {
    const xs = acts.filter(a => a.responsable_id === persona.id)
    const nombre = `${persona.nombres} ${persona.apellidos ?? ''}`.trim()
    return r(xs.length ? `[${nombre}](#/empleados/${persona.id})${persona.puesto ? ` (${persona.puesto})` : ''} tiene **${xs.length}** activo(s):\n${lista(xs.map(etiqueta), 20)}` : `[${nombre}](#/empleados/${persona.id}) no tiene activos asignados.`,
      { acciones: [{ texto: 'Ver ficha', ruta: `/empleados/${persona.id}` }, ...(xs.length ? [{ texto: 'Resguardo general (PDF)', ruta: `/empleados/${persona.id}/resguardo` }] : []), { texto: 'Asignarle activos', ruta: `/resguardos/nuevo?tipo=asignacion&empleado=${persona.id}` }],
        grafica: xs.length > 2 ? { titulo: 'Por categoría', datos: contar(xs, a => a.categoria).map(([etiqueta, valor]) => ({ etiqueta, valor })) } : undefined })
  }
  const quien = p.match(/(?:que tiene( asignado)?|que trae|activos de|equipo de|resguardo de) ([a-zñ]+(?: [a-zñ]+)?)/)
  if (quien && !acts.some(a => sinAcentos([a.descripcion, a.marca, a.modelo, a.categoria].filter(Boolean).join(' ')).includes(quien[2].split(' ')[0]))) {
    const parecidos = ((emps ?? []) as { id: string; nombres: string; apellidos: string | null }[]).filter(e => sinAcentos(`${e.nombres} ${e.apellidos ?? ''}`).includes(quien[2].split(' ')[0].slice(0, 4))).slice(0, 5)
    return r(`No encontré a un empleado activo llamado **${quien[2]}**.${parecidos.length ? ' ¿Quizá alguno de estos?' : ''}`, { tema: 'sin_respuesta', sugerencias: parecidos.map(e => `¿Qué tiene asignado ${e.nombres} ${e.apellidos ?? ''}?`.replace(' ?', '?')) })
  }
  const estatus = Object.entries(ESTATUS).find(([k]) => new RegExp(`\\b${k}\\b`).test(p))?.[1]
  const palabras = p.replace(/[^a-z0-9ñ\s-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !VACIAS.has(w) && !ESTATUS[w])
  const coincide = (a: Act) => palabras.every(w => { const raiz = w.replace(/(es|s)$/, ''); return sinAcentos([a.descripcion, a.marca, a.modelo, a.categoria, a.empresa, a.ubicacion, a.serie, a.numero_economico, a.placa, a.responsable].filter(Boolean).join(' ')).includes(raiz) })
  const xs = acts.filter(a => (!estatus || a.estatus === estatus) && (palabras.length === 0 || coincide(a)))
  if (/quien tiene|quien trae/.test(p)) return r(xs.length ? lista(xs.map(a => `${etiqueta(a)} · ${a.responsable ?? 'nadie (está ' + a.estatus + ')'}`)) : 'No encontré ese equipo.')
  if (/donde esta|donde estan|ubicacion de/.test(p)) return r(xs.length ? lista(xs.map(a => `${etiqueta(a)} · ${a.ubicacion ?? 'sin ubicación'}${a.responsable ? ' · ' + a.responsable : ''}`)) : 'No encontré ese equipo.')
  if (!xs.length && estatus) {
    const otros = acts.filter(a => palabras.length > 0 && coincide(a))
    if (otros.length) return r(`Ninguno está ${estatus}. Hay **${otros.length}** en total:\n${lista(otros.map(a => `${etiqueta(a)} · ${a.estatus}${a.responsable ? ' · ' + a.responsable : ''}`))}`,
      { grafica: { titulo: 'Por estatus', datos: contar(otros, a => a.estatus).map(([etiqueta, valor]) => ({ etiqueta, valor })) } })
  }
  if (!xs.length) {
    const g = t ? `\n\n¿Quizá preguntabas **${t.tema.titulo.toLowerCase()}**?` : ''
    return r(`No encontré nada con esas palabras.${g}\n\nPrueba con la marca, el modelo, el código (ACT-000012), una placa o el nombre de un empleado.`,
      { sugerencias: t ? [`¿${t.tema.titulo}?`, '¿Qué puedes hacer?'] : ['¿Qué puedes hacer?', '¿Cómo vamos?'], tema: 'sin_respuesta' })
  }
  if (/cuant/.test(p) || xs.length > 12) {
    return r(`Son **${xs.length}** activo(s)${estatus ? ` ${estatus}${xs.length === 1 ? '' : 's'}` : ''}.${xs.length <= 12 ? '\n' + lista(xs.map(etiqueta)) : ''}`,
      { grafica: { titulo: 'Por empresa', datos: contar(xs, a => a.empresa).map(([etiqueta, valor]) => ({ etiqueta, valor })) },
        kpis: estatus ? undefined : contar(xs, a => a.estatus).slice(0, 4).map(([e, n]) => ({ etiqueta: COLOR_ESTATUS[e] ?? e, valor: num(n), tono: e === 'disponible' ? 'ok' : e === 'mantenimiento' || e === 'siniestrado' ? 'alerta' : 'neutro' } as Kpi)),
        acciones: [{ texto: 'Ver en Activos', ruta: `/activos?q=${encodeURIComponent(palabras.join(' '))}` }] })
  }
  return r(`Encontré **${xs.length}**:\n${lista(xs.map(a => `${etiqueta(a)} · ${a.estatus}${a.responsable ? ' · ' + a.responsable : ''}${a.ubicacion ? ' · ' + a.ubicacion : ''}`))}`,
    { sugerencias: xs.length === 1 ? [`¿Quién tiene el ${xs[0].codigo}?`] : undefined })
}

/** Separa del texto de la IA las líneas "Sugerencias: a | b | c" y "Acciones: [texto](#/ruta)". */
function extrasDeIA(texto: string): Pick<Respuesta, 'texto' | 'sugerencias' | 'acciones'> {
  let sugerencias: string[] | undefined
  const lineas = texto.split('\n').filter(l => {
    const m = l.match(/^\s*(sugerencias|siguientes preguntas)\s*:\s*(.+)$/i)
    if (m) { sugerencias = m[2].split('|').map(s => s.trim()).filter(Boolean).slice(0, 4); return false }
    return true
  })
  return { texto: lineas.join('\n').trim(), sugerencias }
}

/** Pregunta a la IA (función `preguntar`); si no está disponible, contesta el intérprete local. */
let sinIA = false   // si la IA no está configurada, no se vuelve a intentar en esta sesión
export async function preguntar(pregunta: string, historial: { rol: 'usuario' | 'asistente'; texto: string }[], ctx?: Contexto): Promise<Respuesta> {
  if (!sinIA && navigator.onLine !== false) {
    try {
      const { data, error } = await supabase.functions.invoke('preguntar', { body: { pregunta, historial, pagina: ctx?.pagina, nombre: ctx?.nombre } })
      const d = data as { respuesta?: string; consultas?: string[] } | null
      if (!error && d?.respuesta) return { ...extrasDeIA(d.respuesta), fuente: 'ia', consultas: d.consultas }
      const st = (error as { context?: { status?: number } } | null)?.context?.status
      if (st === 503 || st === 404) sinIA = true
    } catch { /* sin IA: sigue el intérprete local */ }
  }
  return responderLocal(pregunta, ctx)
}
