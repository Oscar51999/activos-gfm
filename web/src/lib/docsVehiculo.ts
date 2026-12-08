import { arreglarVin } from './lector'

/** Lo que se pudo sacar de una póliza, revista, tarjeta de circulación, tenencia o factura de un vehículo. */
export type DocVehLeido = {
  tipo: string | null; numero: string | null; emisor: string | null; fecha_emision: string | null; fecha_vencimiento: string | null
  vin: string | null; placa: string | null; economico: string | null; avisos: string[]
}

const ASEGURADORAS = ['Qualitas', 'Quálitas', 'GNP', 'AXA', 'HDI', 'Chubb', 'Mapfre', 'Zurich', 'Banorte', 'Inbursa', 'Afirme', 'Allianz', 'Atlas', 'El Potosí', 'ANA Seguros',
  'Sura', 'BBVA', 'General de Seguros', 'Primero Seguros', 'Ve por Más', 'Bx+', 'Thona', 'Seguros Monterrey', 'Aseguradora Patrimonial']
const MESES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 }

const iso = (y: number, m: number, d: number) => {
  if (y < 100) y += 2000
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
const masDias = (f: string, dias: number) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + dias); return d.toISOString().slice(0, 10) }
const masAnio = (f: string) => { const [y, m, d] = f.split('-').map(Number); return iso(y + 1, m, m === 2 && d === 29 ? 28 : d) }

/** Todas las fechas del texto con su posición: 01/03/2026, 1-3-26, 2026-03-01, 1 de marzo de 2026, 01/MAR/2026. */
export function fechasEn(texto: string): { f: string; i: number }[] {
  const out: { f: string; i: number }[] = []
  const T = texto.toLowerCase()
  for (const m of T.matchAll(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) { const f = iso(+m[1], +m[2], +m[3]); if (f) out.push({ f, i: m.index! }) }
  for (const m of T.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/g)) { const f = iso(+m[3], +m[2], +m[1]); if (f) out.push({ f, i: m.index! }) }
  for (const m of T.matchAll(/\b(\d{1,2})\s*(?:de\s+|[-/.]\s*)?(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-zé]*\.?\s*(?:de(?:l)?\s+|[-/.]\s*)?(\d{2,4})\b/g)) {
    const f = iso(+m[3], MESES[m[2]], +m[1]); if (f) out.push({ f, i: m.index! })
  }
  return out.sort((a, b) => a.i - b.i)
}

function tipoDe(T: string): string | null {
  if (/revista\s+(f[ií]sico[\s-]*mec[aá]nica|vehicular)|revisi[oó]n\s+vehicular|\brevista\b/i.test(T)) return 'revista_vehicular'
  if (/tarjeta\s+de\s+circulaci[oó]n/i.test(T)) return 'tarjeta_circulacion'
  if (/verificaci[oó]n\s+vehicular|constancia\s+de\s+verificaci[oó]n|holograma/i.test(T)) return 'verificacion'
  if (/tenencia|refrendo|derechos?\s+(de\s+)?control\s+vehicular|impuesto\s+sobre\s+tenencia/i.test(T)) return 'tenencia'
  if (/alta\s+de\s+placas|asignaci[oó]n\s+de\s+placas|emplacamiento/i.test(T)) return 'alta_placas'
  if (/p[oó]liza|asegurad[oa]|cobertura|prima\s+(neta|total)|responsabilidad\s+civil|deducible/i.test(T)) return 'poliza_seguro'
  if (/cfdi|comprobante\s+fiscal|factura|uuid|folio\s+fiscal/i.test(T)) return 'factura'
  return null
}

/** Lee el texto de un documento de vehículo. No inventa: lo que no encuentra queda en null para que la persona lo llene. */
export function documentoVehicularDeTexto(texto: string, nombreArchivo = ''): DocVehLeido {
  const T = texto.replace(/\r/g, '')
  const U = T.toUpperCase()
  const avisos: string[] = []
  const tipo = tipoDe(T) ?? tipoDe(nombreArchivo)

  // NIV / VIN
  let vin: string | null = null
  for (const m of U.matchAll(/(?:N\.?I\.?V\.?|V\.?I\.?N\.?|SERIE|NO\.?\s*DE\s*SERIE|N[UÚ]MERO\s+DE\s+SERIE)\s*[:#.\-]?\s*([A-Z0-9 ]{17,21})/g)) { vin = arreglarVin(m[1].replace(/\s+/g, '').slice(0, 17)); if (vin) break }
  if (!vin) for (const m of U.matchAll(/\b([A-HJ-NPR-Z0-9]{17})\b/g)) { vin = arreglarVin(m[1]); if (vin) break }

  // placa
  const pm = U.match(/PLACAS?\s*(?:DE\s+CIRCULACI[OÓ]N)?\s*[:#.\-]?\s*([A-Z0-9]{2,4}[-\s]?[A-Z0-9]{2,4}(?:[-\s]?[A-Z0-9]{1,3})?)\b/)
  const placa = pm && /\d/.test(pm[1]) && /[A-Z]/.test(pm[1]) ? pm[1].replace(/\s+/g, '-').replace(/-+/g, '-') : null

  // número económico
  const em = U.match(/(?:N[UÚ]M(?:ERO)?\.?\s*ECON[OÓ]MICO|NO\.?\s*ECO(?:N[OÓ]MICO)?|ECON[OÓ]MICO)\s*[:#.\-]?\s*([A-Z0-9\-]{2,12})/)
  const economico = em ? em[1] : null

  // número del documento
  const reNum = tipo === 'poliza_seguro' ? [/P[OÓ]LIZA\s*(?:N[OÚ]?\.?|NUM(?:ERO)?\.?|#)?\s*[:#.\-]?\s*([A-Z0-9][A-Z0-9\-/]{4,24})/]
    : [/FOLIO\s*(?:FISCAL)?\s*[:#.\-]?\s*([A-Z0-9][A-Z0-9\-]{3,40})/, /(?:N[UÚ]M(?:ERO)?|NO)\.?\s*(?:DE\s+)?(?:TARJETA|CONSTANCIA|RECIBO|REVISTA)?\s*[:#.\-]\s*([A-Z0-9][A-Z0-9\-]{3,24})/]
  let numero: string | null = null
  for (const re of reNum) { const m = U.match(re); if (m && /\d/.test(m[1]) && m[1] !== vin) { numero = m[1]; break } }

  // emisor
  let emisor = ASEGURADORAS.find(a => new RegExp(`\\b${a.replace(/[.+]/g, '\\$&')}\\b`, 'i').test(T)) ?? null
  if (emisor === 'Quálitas') emisor = 'Qualitas'
  if (!emisor) {
    const g = T.match(/(gobierno\s+del\s+estado\s+de\s+[a-záéíóúñ ]{4,30}|secretar[ií]a\s+de\s+(?:finanzas|infraestructura|comunicaciones)[a-záéíóúñ ,]{0,40}|\bSICT\b|\bSCT\b)/i)
    if (g) emisor = g[1].replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()).replace(/\b(De|Del|Y)\b/g, w => w.toLowerCase()).slice(0, 80)
  }

  // fechas: primero "desde … hasta …", luego palabras clave de vencimiento, luego la mayor
  const fs = fechasEn(T)
  let fecha_emision: string | null = null, fecha_vencimiento: string | null = null
  const L = T.toLowerCase()
  const pos = (re: RegExp) => { const m = L.match(re); return m ? m.index! : -1 }
  const despues = (i: number) => i < 0 ? null : fs.find(x => x.i > i && x.i - i < 140)?.f ?? null
  fecha_vencimiento = despues(pos(/\b(hasta|vigencia\s+hasta|fin\s+de\s+vigencia|vence|vencimiento|v[aá]lid[oa]\s+hasta|vigente\s+hasta)\b/))
  fecha_emision = despues(pos(/\b(desde|inicio\s+de\s+vigencia|vigencia\s+desde|fecha\s+de\s+(emisi[oó]n|expedici[oó]n|revisi[oó]n|pago)|expedid[oa]|emitid[oa])\b/))
  if (!fecha_vencimiento && fs.length >= 2) {
    const orden = [...new Set(fs.map(x => x.f))].sort()
    fecha_vencimiento = orden[orden.length - 1]
    fecha_emision ??= orden.filter(f => f < fecha_vencimiento!).reverse().find(f => f >= masDias(fecha_vencimiento!, -400)) ?? orden[0]
  }
  if (!fecha_emision && fs.length) fecha_emision = fs.map(x => x.f).filter(f => !fecha_vencimiento || f < fecha_vencimiento).sort().reverse()[0] ?? null
  if (fecha_emision && fecha_vencimiento && fecha_vencimiento <= fecha_emision) fecha_vencimiento = null

  // reglas por tipo cuando el documento no dice cuándo vence
  if (!fecha_vencimiento && fecha_emision) {
    if (tipo === 'revista_vehicular' || tipo === 'poliza_seguro' || tipo === 'verificacion') { fecha_vencimiento = tipo === 'verificacion' ? masDias(fecha_emision, 182) : masAnio(fecha_emision); avisos.push('Vencimiento calculado (no venía escrito); revísalo.') }
  }
  if (tipo === 'tenencia' && !fecha_vencimiento) {
    const ej = L.match(/(?:ejercicio|año|periodo|refrendo)\s*(?:fiscal\s*)?(?:de\s+)?(20\d{2})/)
    const y = ej ? +ej[1] : fecha_emision ? +fecha_emision.slice(0, 4) : null
    if (y) { fecha_vencimiento = `${y}-12-31`; avisos.push(`Vigente por el ejercicio ${y}.`) }
  }
  if (tipo === 'factura' || tipo === 'alta_placas') fecha_vencimiento = null
  if (!tipo) avisos.push('No se reconoció el tipo de documento.')
  if (!vin && !placa && !economico) avisos.push('No trae NIV, placa ni número económico: elige el vehículo.')
  return { tipo, numero, emisor, fecha_emision, fecha_vencimiento, vin, placa, economico, avisos }
}

/** Busca el vehículo al que pertenece el documento: NIV → placa → No. económico → código o placa en el nombre del archivo. */
export function vehiculoDe<V extends { id: string; codigo: string; serie: string | null; placa: string | null; numero_economico: string | null }>(d: DocVehLeido, nombreArchivo: string, vehiculos: V[]): V | null {
  const n = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (d.vin) { const v = vehiculos.find(x => n(x.serie) === d.vin || (n(x.serie).length >= 8 && d.vin!.endsWith(n(x.serie)))); if (v) return v }
  if (d.placa) { const v = vehiculos.find(x => x.placa && n(x.placa) === n(d.placa)); if (v) return v }
  if (d.economico) { const v = vehiculos.find(x => x.numero_economico && n(x.numero_economico) === n(d.economico)); if (v) return v }
  const f = n(nombreArchivo)
  return vehiculos.find(x => (n(x.codigo) && f.includes(n(x.codigo))) || (x.placa && n(x.placa).length >= 5 && f.includes(n(x.placa)))
    || (x.serie && n(x.serie).length === 17 && f.includes(n(x.serie))) || (x.numero_economico && n(x.numero_economico).length >= 3 && f.includes(n(x.numero_economico)))) ?? null
}
