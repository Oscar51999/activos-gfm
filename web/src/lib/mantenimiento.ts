export type EstatusOT = 'abierta' | 'en_proceso' | 'espera_refaccion' | 'terminada' | 'cancelada'
export const ESTATUS_OT: Record<EstatusOT, { texto: string; clase: string; color: string }> = {
  abierta: { texto: 'Por iniciar', clase: 'bg-sky-50 text-sky-700 ring-sky-200', color: '#38BDF8' },
  en_proceso: { texto: 'En proceso', clase: 'bg-amber-50 text-amber-800 ring-amber-200', color: '#E2A64B' },
  espera_refaccion: { texto: 'Espera refacción', clase: 'bg-violet-50 text-violet-700 ring-violet-200', color: '#A78BFA' },
  terminada: { texto: 'Terminada', clase: 'bg-emerald-50 text-emerald-700 ring-emerald-200', color: '#34D399' },
  cancelada: { texto: 'Cancelada', clase: 'bg-stone-100 text-stone-600 ring-stone-200', color: '#6B7280' },
}
export const DISPARO = { dias: 'días', km: 'km', horas: 'horas' } as const
export type Disparo = keyof typeof DISPARO

export type TipoEquipo = 'vehiculo' | 'maquinaria' | 'otro'
export function tipoEquipo(categoria?: string | null, esVehiculo?: boolean | null): TipoEquipo {
  const c = (categoria ?? '').toLowerCase()
  if (/maquinaria|excavadora|motoconf|vibrocompact|compactador|cargador|gr[uú]a|montacarga/.test(c)) return 'maquinaria'
  if (esVehiculo || c.includes('vehíc') || c.includes('vehic')) return 'vehiculo'
  return 'otro'
}
export const unidadLectura = (t: TipoEquipo) => t === 'maquinaria' ? 'horas' : 'km'

/** Puntos del checklist diario según el tipo de equipo. */
export const PUNTOS: Record<TipoEquipo, string[]> = {
  vehiculo: ['Llantas y presión', 'Luces y direccionales', 'Frenos', 'Nivel de aceite', 'Nivel de anticongelante', 'Limpiaparabrisas', 'Cinturones', 'Extintor y señalamientos', 'Tarjeta de circulación y póliza a bordo', 'Limpieza'],
  maquinaria: ['Fugas de aceite o hidráulico', 'Nivel de aceite de motor', 'Nivel hidráulico', 'Llantas u orugas', 'Uñas, cucharón y pernos', 'Luces y alarma de reversa', 'Cinturón de seguridad', 'Espejos y cristales', 'Extintor', 'Engrasado'],
  otro: ['Enciende y funciona', 'Sin daños visibles', 'Accesorios completos', 'Limpio'],
}

const BASE_MAQ = ['Nivel de aceite de motor', 'Nivel hidráulico', 'Nivel de anticongelante', 'Fugas de aceite, hidráulico o combustible', 'Cinturón de seguridad', 'Luces, torreta y alarma de reversa', 'Espejos y cristales', 'Extintor']
/** Checklist específico por rubro (excavadora, grúa, pipa…). Si no reconoce el equipo, usa el genérico. */
const RUBROS: { re: RegExp; nombre: string; puntos: string[] }[] = [
  { re: /retroexcavadora|retro\b/, nombre: 'Retroexcavadora', puntos: [...BASE_MAQ, 'Llantas y presión', 'Cucharón delantero y trasero', 'Uñas y pernos', 'Estabilizadores', 'Engrasado de articulaciones'] },
  { re: /excavadora/, nombre: 'Excavadora', puntos: [...BASE_MAQ, 'Orugas, zapatas y tensión', 'Rodillos y ruedas guía', 'Cucharón, uñas y pernos', 'Pluma y brazo sin fisuras', 'Giro (tornamesa) sin ruido', 'Engrasado de articulaciones'] },
  { re: /cargador|payloader/, nombre: 'Cargador frontal', puntos: [...BASE_MAQ, 'Llantas y presión', 'Cucharón, cuchilla y pernos', 'Articulación central', 'Frenos y freno de estacionamiento', 'Engrasado'] },
  { re: /motoconf|motoniveladora/, nombre: 'Motoconformadora', puntos: [...BASE_MAQ, 'Llantas y presión', 'Cuchilla y gavilanes', 'Escarificador', 'Círculo y tornamesa', 'Frenos', 'Engrasado'] },
  { re: /vibrocompact|compactador|rodillo/, nombre: 'Compactadora', puntos: [...BASE_MAQ, 'Rodillo / tambor sin daños', 'Raspadores del tambor', 'Sistema de vibración', 'Llantas (si aplica)', 'Sistema de riego de agua', 'Frenos'] },
  { re: /gr[uú]a|titan/, nombre: 'Grúa', puntos: [...BASE_MAQ, 'Cable de acero sin hilos rotos', 'Gancho y seguro (pestillo)', 'Pluma y secciones', 'Estabilizadores / gatos', 'Limitador de carga y alarma', 'Tabla de cargas a bordo', 'Llantas y presión'] },
  { re: /montacarga/, nombre: 'Montacargas', puntos: ['Nivel de aceite de motor', 'Nivel hidráulico', 'Gas o carga de batería', 'Horquillas sin fisuras', 'Cadenas del mástil', 'Mástil y cilindros sin fugas', 'Llantas', 'Frenos y freno de mano', 'Claxon, luces y alarma de reversa', 'Cinturón de seguridad', 'Extintor'] },
  { re: /pipa|cisterna|tanque/, nombre: 'Pipa / cisterna', puntos: ['Llantas y presión', 'Luces y direccionales', 'Frenos y aire (si aplica)', 'Nivel de aceite', 'Nivel de anticongelante', 'Tanque sin fugas', 'Válvulas y mangueras', 'Bomba de descarga', 'Escalera y pasarela', 'Señalamientos y extintor', 'Documentos a bordo'] },
  { re: /cami[oó]n|volteo|tracto|torton|rabon|plataforma/, nombre: 'Camión', puntos: ['Llantas, birlos y presión', 'Luces y direccionales', 'Frenos y aire (si aplica)', 'Nivel de aceite', 'Nivel de anticongelante', 'Caja / volteo y pistón', 'Quinta rueda o enganche (si aplica)', 'Cinturón de seguridad', 'Extintor y triángulos', 'Tarjeta de circulación y póliza a bordo'] },
  { re: /moto(cicleta)?\b|cuatrimoto/, nombre: 'Motocicleta', puntos: ['Llantas y presión', 'Frenos delantero y trasero', 'Luces y direccionales', 'Cadena y tensión', 'Nivel de aceite', 'Claxon', 'Espejos', 'Casco y equipo', 'Tarjeta de circulación y póliza'] },
]
export function rubroDe(texto?: string | null) {
  const t = (texto ?? '').toLowerCase()
  return RUBROS.find(r => r.re.test(t)) ?? null
}
/** Puntos del checklist según el tipo y, si se puede, el rubro exacto (categoría + descripción + modelo). */
export function puntosDe(tipo: TipoEquipo, texto?: string | null): string[] {
  const r = rubroDe(texto)
  if (r && tipo !== 'otro') return r.puntos
  return PUNTOS[tipo]
}

/* ── Origen, qué se atiende y revisiones de cada orden ── */
export const ORIGENES: Record<string, string> = { calendario: 'Calendario', kilometraje: 'Kilometraje', horometro: 'Horómetro', garantia: 'Garantía de fábrica', averia: 'Avería', cambio_partes: 'Cambio de partes' }
export const ORIGEN_POR_TIPO: Record<'preventivo' | 'correctivo', string[]> = { preventivo: ['calendario', 'kilometraje', 'horometro', 'garantia'], correctivo: ['averia', 'cambio_partes', 'garantia'] }
export const origenDePlan = (disparo?: string | null) => disparo === 'dias' ? 'calendario' : disparo === 'km' ? 'kilometraje' : disparo === 'horas' ? 'horometro' : ''
export const SISTEMAS = ['Cambio de aceite y filtros', 'Llantas', 'Suspensión', 'Frenos', 'Afinación', 'Transmisión / embrague', 'Batería y sistema eléctrico', 'Enfriamiento / radiador', 'Aire acondicionado', 'Dirección', 'Sistema hidráulico', 'Motor', 'Carrocería', 'Otro']
export const REVISABLES = ['Llantas', 'Frenos', 'Suspensión', 'Batería', 'Luces', 'Niveles de fluidos', 'Bandas y mangueras', 'Dirección', 'Sistema hidráulico', 'Rotación de llantas']
export type Revision = { sistema: string; resultado?: 'bien' | 'atencion' | 'cambiar' | null; nota?: string; proxima_fecha?: string | null; proxima_km?: number | null }
export const RESULTADOS: Record<'bien' | 'atencion' | 'cambiar', { t: string; c: string }> = {
  bien: { t: 'Bien', c: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  atencion: { t: 'Requiere atención', c: 'bg-amber-50 text-amber-800 ring-amber-200' },
  cambiar: { t: 'Cambiar / reparar', c: 'bg-red-50 text-red-700 ring-red-200' },
}
export type PiezaComprada = { descripcion: string; cantidad: number; costo_unitario: number | null; proveedor?: string }
