/** Órdenes de compra y comprobaciones leídas de sus apps (cada 10 min). Las apps siguen funcionando igual. */
export type Item = { descripcion?: string; cantidad?: number | string; unidad?: string; precioUnitario?: number | string; subtotal?: number | string; tasaIva?: string }
export type Mov = { f?: string; e?: string; u?: string; c?: string }

export type OC = {
  folio: string; estado: string; fecha: string | null; fecha_alta: string | null; actualizado: string | null
  empresa_txt: string | null; empresa_id: string | null; cc: string | null; frente: string | null; estimacion: string | null; tipo_oc: string | null; req_folio: string | null
  solicitante: string | null; autoriza: string | null; proveedor: string | null; servicio: string | null
  emite_factura: string | null; forma_pago: string | null; metodo_pago: string | null; dias_credito: string | null; fecha_pago_estimada: string | null
  moneda: string | null; tipo_cambio: number | null
  importe: number | null; subtotal: number | null; iva: number | null; ret_isr: number | null; ret_iva: number | null; total: number | null; total_mxn: number | null
  observaciones: string | null; comentario_admin: string | null; factura_ref: string | null; fecha_pago: string | null; pdf_url: string | null
  autorizado_por: string | null; fecha_autorizacion: string | null; comentario_autorizacion: string | null
  items: Item[]; historial: Mov[]; sincronizado_at: string
}

export type Gasto = {
  folio: string; tipo: 'comprobacion' | 'solicitud'; estado: string
  fecha_registro: string | null; fecha_actualizacion: string | null; fecha_solicitud: string | null
  empresa_txt: string | null; empresa_id: string | null; solicitante: string | null; autoriza: string | null; centro_costos: string | null; semana: string | null
  tipo_comprobacion: string | null; metodo_pago: string | null
  monto_solicitado: number | null; monto_comprobado: number | null; diferencia: number | null; num_comprobantes: number | null
  observaciones: string | null; motivo: string | null; comentarios_admin: string | null; folio_relacionado: string | null; actualizado_por: string | null; pdf_url: string | null
  partidas: Record<string, unknown>[]; sincronizado_at: string
}

export type Decision = { id: string; sistema: 'oc' | 'comprobacion' | 'solicitud' | 'incidencia' | 'requisicion'; folio: string; decision: string; comentario: string | null; nombre: string | null; estado: 'enviando' | 'hecho' | 'error'; respuesta: string | null; created_at: string }

export type Propuesta = {
  id: string; oc_folio: string; linea: number; descripcion: string; cantidad: number; unidad: string | null; tipo: string
  empresa_id: string | null; categoria_id: string | null; proveedor: string | null; factura: string | null; cc: string | null
  estado: 'pendiente' | 'aprobada' | 'descartada'; activos: string[]; decidido_at: string | null; motivo: string | null; created_at: string
}

type Est = { t: string; c: string }
const gris = 'bg-stone-100 text-stone-600 ring-stone-200', ambar = 'bg-amber-50 text-amber-800 ring-amber-200', verde = 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rojo = 'bg-red-50 text-red-700 ring-red-200', azul = 'bg-sky-50 text-sky-700 ring-sky-200', indigo = 'bg-indigo-50 text-indigo-700 ring-indigo-200'

export const ESTADO_OC: Record<string, Est> = {
  por_autorizar: { t: 'Por autorizar', c: ambar }, autorizada: { t: 'Autorizada', c: verde }, rechazada: { t: 'Rechazada', c: rojo },
  enviada: { t: 'Enviada al proveedor', c: azul }, recibida: { t: 'Recibida', c: indigo }, facturada: { t: 'Facturada', c: indigo },
  pagada: { t: 'Pagada', c: gris }, cancelada: { t: 'Cancelada', c: gris },
}
export const ESTADO_COMP: Record<string, Est> = {
  recibida: { t: 'Recibida', c: ambar }, revision: { t: 'En revisión', c: azul }, aprobada: { t: 'Autorizada', c: verde }, rechazada: { t: 'Rechazada', c: rojo }, pagada: { t: 'Reembolsada / cerrada', c: gris },
}
export const ESTADO_SOL: Record<string, Est> = {
  pendiente: { t: 'Pendiente', c: ambar }, autorizada: { t: 'Autorizada', c: verde }, rechazada: { t: 'Rechazada', c: rojo }, pagada: { t: 'Depositada', c: gris },
}
export const TIPO_EQUIPO: Record<string, string> = {
  computo: 'Cómputo', vehiculo: 'Vehículo', maquinaria: 'Maquinaria', herramienta: 'Herramienta', mobiliario: 'Mobiliario', topografia: 'Topografía',
}

export function dinero(n: number | string | null | undefined, moneda?: string | null) {
  const v = Number(n)
  if (n == null || n === '' || !Number.isFinite(v)) return '—'
  const s = v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 })
  return moneda === 'DOLARES' ? `US${s}` : s
}
export const fechaCorta = (s: string | null | undefined) => {
  if (!s) return '—'
  const d = new Date(s.length === 10 ? s + 'T12:00:00' : s)
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: '2-digit' })
}

export type ReqItem = { cantidad?: number | string; unidad?: string; descripcion?: string; prioridad?: string; sku?: string; justificacion?: string; imagenes?: number }
export type Requisicion = {
  folio: string; estado: string; recibida: string | null; fecha: string | null; solicitante: string | null; autoriza: string | null
  empresa_txt: string | null; empresa_id: string | null; cc: string | null; obra: string | null; oficina: string | null; tipo: string | null; categoria: string | null
  insumo: string | null; presupuesto: string | null; items: ReqItem[]; compras: Record<string, string>; viaje: Record<string, unknown> | null; fecha_cierre: string | null; sincronizado_at: string
}
export const ESTADO_REQ: Record<string, Est> = { pendiente: { t: 'Pendiente', c: ambar }, autorizada: { t: 'Autorizada', c: verde }, rechazada: { t: 'Rechazada', c: rojo } }
export const URL_PANEL_REQ = 'https://requisiciones.gfmexico.mx/panel.html'
export const URL_PANEL_OC = 'https://compras.gfmexico.mx/panel.html'
export const URL_PANEL_COMP = 'https://comprobaciones.gfmexico.mx/panel.html'
