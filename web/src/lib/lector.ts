/**
 * Lector de documentos SIN IA (gratis, todo en el navegador):
 *  - XML de factura (CFDI 3.3 / 4.0): receptor, emisor, folio y conceptos, exacto.
 *  - PDF: saca el texto; si es escaneado, lo lee con OCR.
 *  - Fotos: OCR (Tesseract, español).
 *  - Excel (.xlsx), CSV y TXT: por encabezados (descripción, marca, modelo, serie, placa, cantidad…).
 * Con el texto, unas reglas arman la lista de equipos. Lo que no quede bien se corrige en pantalla.
 */
import type { DocumentoLeido, EquipoLeido } from './ia'

export type Lectura = DocumentoLeido & { metodo: 'xml' | 'pdf' | 'ocr' | 'excel' | 'texto'; rfcs: string[]; texto?: string }
type Avance = (msg: string) => void

const MARCAS = ['Lenovo', 'HP', 'Hewlett Packard', 'Dell', 'Apple', 'Samsung', 'Motorola', 'Kenwood', 'Hytera', 'Asus', 'Acer', 'Huawei', 'Xiaomi', 'Epson', 'Brother', 'Canon', 'Cisco', 'Ubiquiti', 'TP-Link', 'Hikvision', 'Dahua', 'Logitech', 'Microsoft', 'LG', 'BenQ', 'APC', 'CyberPower', 'Garmin',
  'Toyota', 'Nissan', 'Ford', 'Chevrolet', 'GMC', 'Dodge', 'RAM', 'Jeep', 'Kia', 'Hyundai', 'Mitsubishi', 'Volkswagen', 'Isuzu', 'Freightliner', 'International', 'Kenworth', 'Hino', 'Honda', 'Mazda',
  'Caterpillar', 'CAT', 'Komatsu', 'John Deere', 'JCB', 'Case', 'New Holland', 'Bobcat', 'Volvo', 'Doosan', 'Hyundai CE', 'Kubota', 'Takeuchi', 'Wacker Neuson', 'Bomag', 'Dynapac', 'Genie', 'JLG', 'Atlas Copco', 'Ingersoll Rand', 'Sullair', 'Generac', 'Cummins', 'Perkins',
  'Bosch', 'Makita', 'DeWalt', 'Milwaukee', 'Hilti', 'Truper', 'Stihl', 'Husqvarna', 'Black & Decker', 'Ryobi', 'Metabo', 'Urrea', 'Pretul', 'Lincoln Electric', 'Miller', 'Infra',
  'Leica', 'Trimble', 'Topcon', 'Sokkia', 'Spectra', 'South', 'Nikon', 'DJI']
const CATS: [RegExp, string][] = [
  // Bienes Patrimoniales: se devuelve la subcategoría más precisa (Alta inteligente la busca por nombre).
  [/\b(tractocami[oó]n|tracto ?cami[oó]n|tracto\b|quinta rueda)/i, 'Tractocamiones'],
  [/\b(pipa|cami[oó]n(?!eta)|chasis cabina|volteo)/i, 'Camiones (incluye pipa)'],
  [/\b(remolque|semirremolque|caja seca|trailer|motorhome|casa rodante)/i, 'Remolques y RV'],
  [/\b(rzr|razor|utv|side ?by ?side)/i, 'RZR'],
  [/\b(camioneta|pick ?up|autom[oó]vil|veh[ií]culo|sedan|suv|van|vin\b|niv\b)/i, 'Vehículos operativos'],
  [/\b(retroexcavadora)/i, 'Retroexcavadoras'],
  [/\b(excavadora)/i, 'Excavadoras'],
  [/\b(motoconformadora|motoniveladora)/i, 'Motoconformadoras'],
  [/\b(placa (vibratoria|compactadora)|compactadora ligera|apisonador)/i, 'Compactadoras ligeras'],
  [/\b(bailarina)/i, 'Bailarinas'],
  [/\b(vibrocompactador|compactador|rodillo)/i, 'Vibrocompactadores'],
  [/\b(cargador frontal|minicargador|bulldozer|tractor|gr[uú]a|montacargas|pavimentadora|plataforma elevadora)/i, 'Maquinaria Pesada'],
  [/\b(colimador)/i, 'Colimador'],
  [/\b(ecosonda)/i, 'Ecosondas'],
  [/\b(esc[aá]ner l[aá]ser|lidar|slam)/i, 'Escáner láser'],
  [/\b(estaci[oó]n total|teodolito)/i, 'Estaciones totales'],
  [/\b(nivel autom|nivel [oó]ptico|nivel digital|nivel l[aá]ser)/i, 'Niveles'],
  [/\b(gps|gnss|receptor rtk|rtk|colectora)/i, 'GPS RTK'],
  [/\b(dron|drone|zenmuse)/i, 'Drones'],
  [/\b(prisma|bast[oó]n|tr[ií]pode)/i, 'Equipo Topográfico'],
  [/\b(radio|walkie)/i, 'Radios'],
  [/\b(celular|smartphone|tel[eé]fono|iphone)/i, 'Celulares'],
  [/\b(c[aá]mara de seguridad|cctv|dvr|nvr|videovigilancia)/i, 'CCTV'],
  [/\b(switch|router|access point|repetidor|antena|firewall)/i, 'Redes'],
  [/\b(servidor)/i, 'Servidores'],
  [/\b(laptop|computadora|notebook|cpu|desktop|all ?in ?one)/i, 'Computadoras (lap top y CPU)'],
  [/\b(monitor)/i, 'Monitores'],
  [/\b(impresora|multifuncional|plotter)/i, 'Impresoras'],
  [/\b(tablet|ipad)/i, 'Tablets'],
  [/\b(no ?break|ups)/i, 'No-break y energía'],
  [/\b(proyector)/i, 'Proyectores y pantallas'],
  [/\b(disco duro|ssd|esc[aá]ner)/i, 'Equipo Informático'],
  [/\b(compresor)/i, 'Compresores'],
  [/\b(generador|planta de luz)/i, 'Generadores'],
  [/\b(bomba)/i, 'Bombas'],
  [/\b(soldadora)/i, 'Equipos de soldadura'],
  [/\b(cortadora)/i, 'Cortadoras'],
  [/\b(vibrador)/i, 'Vibradores'],
  [/\b(escalera)/i, 'Escaleras'],
  [/\b(neum[aá]tic)/i, 'Equipo neumático'],
  [/\b(taladro|rotomartillo|esmeril|amoladora|sierra|pulidora|atornillador|demoledor)/i, 'Herramienta eléctrica'],
  [/\b(revolvedora|hidrolavadora)/i, 'Maquinaria Ligera y Equipo Menor'],
  [/\b(aire acondicionado|minisplit|mini split)/i, 'Aires acondicionados'],
  [/\b(refrigerador|microondas|cafetera|frigobar|despachador de agua|enfriador)/i, 'Electrodomésticos'],
  [/\b(silla)/i, 'Sillas'],
  [/\b(escritorio)/i, 'Escritorios'],
  [/\b(archivero|librero)/i, 'Archiveros'],
  [/\b(mesa de juntas|sala de juntas)/i, 'Salas de juntas'],
  [/\b(mesa|locker|anaquel|estante)/i, 'Mobiliario'],
  [/\b(contenedor)/i, 'Contenedores'],
  [/\b(oficina m[oó]vil|caseta)/i, 'Oficinas móviles'],
]
const SERVICIO = /\b(flete|env[ií]o|servicio|instalaci[oó]n|mano de obra|garant[ií]a|licencia|suscripci[oó]n|mantenimiento|renta|arrendamiento|capacitaci[oó]n|anticipo|descuento|seguro|maniobra|cable|t[oó]ner|cartucho|papel)\b/i
const RE_SERIE = /(?:\bS\s?[/I1l|]\s?N\b|S\.N\.|\bSN\b|N[º°o]?\.?\s*(?:DE\s*)?SERIE|\bSERIE\b|\bSERIAL\b|IMEI|\bVIN\b|\bNIV\b)\s*[:#.\-]?\s*([A-Z0-9][A-Z0-9\-]{3,24})/gi
const RE_VIN = /\b([A-HJ-NPR-Z0-9]{17})\b/g
const RE_PLACA = /\bPLACAS?\s*[:#.\-]?\s*([A-Z0-9]{2,4}[\- ]?[A-Z0-9]{2,4}(?:[\- ]?[A-Z0-9]{1,3})?)/i
const RE_MODELO = /\bMOD(?:ELO)?\.?\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\- /.]{1,24})/i
const RE_RFC = /\b([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3})\b/g
const PALABRA_SERIE = /^(?:DE|LA|EL|DEL|Y|CON|PARA|NUMERO|NO)$/i

const limpiar = (s: string) => s.replace(/\s+/g, ' ').trim()
export const categoriaPorTexto = (t: string) => CATS.find(([re]) => re.test(t))?.[1] ?? null

function marcaEn(t: string): string | null {
  const T = ` ${t.toUpperCase()} `
  const m = MARCAS.filter(x => new RegExp(`[^A-Z0-9]${x.toUpperCase().replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')}[^A-Z0-9]`).test(T)).sort((a, b) => b.length - a.length)[0]
  return m ? (m === 'CAT' ? 'Caterpillar' : m === 'Hewlett Packard' ? 'HP' : m) : null
}
function seriesEn(t: string): string[] {
  const out = new Set<string>()
  for (const m of t.matchAll(RE_SERIE)) if (!PALABRA_SERIE.test(m[1]) && /\d/.test(m[1])) out.add(m[1].toUpperCase())
  if (/veh[ií]culo|camioneta|vin|niv|autom[oó]vil|cami[oó]n/i.test(t)) for (const m of t.toUpperCase().matchAll(RE_VIN)) if (/\d/.test(m[1]) && /[A-Z]/.test(m[1])) out.add(m[1])
  return [...out]
}
function modeloEn(t: string, marca: string | null): string | null {
  const m = t.match(RE_MODELO)
  if (m) return limpiar(m[1]).replace(/\s+(SERIE|S\/N|COLOR|MARCA).*$/i, '').slice(0, 30) || null
  if (marca) { // lo que sigue a la marca: "LENOVO THINKPAD E14 GEN 5 ..."
    const r = new RegExp(`${marca.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')}\\s+([A-Z0-9][A-Za-z0-9\\-]*(?:\\s+(?!PULGADAS|PULG|GB|TB|COLOR|NEGR|BLANC)[A-Z0-9][A-Za-z0-9\\-]*){0,2})`, 'i').exec(t)
    if (r) return limpiar(r[1]).replace(/\s+\d+(?:\.\d+)?\s*$/, '').slice(0, 30)
  }
  return null
}
function descripcionDe(t: string): string {
  let d = limpiar(t.replace(RE_SERIE, ' ').replace(RE_PLACA, ' ').replace(/\b(marca|modelo|mod\.?)\s*[:\-]?/gi, ' '))
  d = d.replace(/^[\d.,]+\s*(pzas?|piezas?|pz|und|unidad(?:es)?|h87|e48|ea|pza\.?)?\s*/i, '')
  return d.length > 70 ? d.slice(0, 70).replace(/\s\S*$/, '') : d
}
/** Un renglón (concepto, línea de texto, fila) → uno o varios equipos (uno por serie). */
function equiposDe(texto: string, cantidad = 1, extra: Partial<EquipoLeido> = {}): EquipoLeido[] {
  const marca = extra.marca ?? marcaEn(texto)
  const series = extra.serie ? [extra.serie] : seriesEn(texto)
  const base: EquipoLeido = {
    descripcion: extra.descripcion ?? descripcionDe(texto), marca, modelo: extra.modelo ?? modeloEn(texto, marca), serie: null,
    numero_economico: extra.numero_economico ?? null, placa: extra.placa ?? texto.match(RE_PLACA)?.[1]?.toUpperCase() ?? null,
    categoria: extra.categoria ?? categoriaPorTexto(texto), cantidad, notas: null,
  }
  if (!series.length) return [base]
  return series.map(s => ({ ...base, serie: s, cantidad: 1 }))
}

// ───────────── XML de factura (CFDI) ─────────────
function leerCFDI(xml: string): Lectura {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('El XML está dañado o no es una factura.')
  const porNombre = (n: string) => [...doc.getElementsByTagName('*')].filter(e => e.localName === n)
  const comp = porNombre('Comprobante')[0]
  if (!comp) throw new Error('Este XML no es un CFDI (no trae Comprobante).')
  const emisor = porNombre('Emisor')[0], receptor = porNombre('Receptor')[0]
  const equipos: EquipoLeido[] = []
  for (const c of porNombre('Concepto')) {
    const desc = c.getAttribute('Descripcion') ?? ''
    const clave = c.getAttribute('ClaveProdServ') ?? '', unidad = c.getAttribute('ClaveUnidad') ?? ''
    // fuera servicios (claves 7x-9x, unidad E48) y renglones que claramente no son equipo
    if (unidad === 'E48' || /^(7[0-9]|8[0-9]|9[0-9])/.test(clave) || (SERVICIO.test(desc) && !categoriaPorTexto(desc))) continue
    const partes = [...c.getElementsByTagName('*')].filter(e => e.localName === 'Parte').map(p => p.getAttribute('Descripcion') ?? '').join(' ')
    const cant = Math.max(1, Math.round(Number(c.getAttribute('Cantidad') ?? '1')) || 1)
    const texto = `${desc} ${partes}`
    const es = equiposDe(texto, cant, { descripcion: descripcionDe(desc) })
    // si la factura trae menos series que piezas, deja el resto como cantidad sin serie
    const conSerie = es.filter(e => e.serie).length
    if (conSerie && conSerie < cant) es.push({ ...es[0], serie: null, cantidad: cant - conSerie })
    equipos.push(...es)
  }
  const folio = [comp.getAttribute('Serie'), comp.getAttribute('Folio')].filter(Boolean).join('-') || null
  return {
    metodo: 'xml', tipo_documento: 'factura', confianza: 'alta', observaciones: null, rfcs: [receptor?.getAttribute('Rfc') ?? ''].filter(Boolean),
    empresa: { razon_social: receptor?.getAttribute('Nombre') ?? null, rfc: receptor?.getAttribute('Rfc') ?? null },
    proveedor: { nombre: emisor?.getAttribute('Nombre') ?? null, rfc: emisor?.getAttribute('Rfc') ?? null },
    folio, fecha: (comp.getAttribute('Fecha') ?? '').slice(0, 10) || null, equipos,
  }
}


// ───────────── Factura de vehículo: TODO el documento es UNA unidad por NIV ─────────────
// En las facturas de autos cada dato viene en su renglón o en tablas (MARCA, AÑO/MODELO, COLOR, MOTOR, NIV…); no son equipos distintos.
// Funciona con texto de PDF y con OCR de facturas escaneadas (corrige O→0, I→1 en el NIV y descarta los datos "en letra").
const EN_LETRA = /\b(CERO|UNO|DOS|TRES|CUATRO|CINCO|SEIS|SIETE|OCHO|NUEVE)\b/
const TIPOS_VEH = /\b(CAMIONETA|AUTOM[OÓ]VIL|SED[AÁ]N|PICK ?UP|CAMI[OÓ]N|TRACTOCAMI[OÓ]N|MOTOCICLETA|CUATRIMOTO|VAN|SUV|CHASIS CABINA)\b/
/** NIV de 17 caracteres; el OCR confunde O/0, I/1 y Q/0. */
export function arreglarVin(t: string): string | null {
  const v = t.toUpperCase().replace(/[O]/g, '0').replace(/[IL](?=\d)/g, '1').replace(/Q/g, '0')
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(v) && (v.match(/\d/g)?.length ?? 0) >= 6 && /[A-Z]/.test(v) && /\d{4}$/.test(v) ? v : null
}
function primero(T: string, res: RegExp[], valido: (v: string) => boolean = () => true): string | null {
  for (const re of res) for (const m of T.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) {
    const v = limpiar(m[1] ?? '').replace(/^[\s:;,.\-—–|]+|[\s:;,.\-—–|]+$/g, '')
    if (v && !EN_LETRA.test(v) && valido(v)) return v
  }
  return null
}
export function vehiculosDeTexto(texto: string): EquipoLeido[] | null {
  const T = texto.toUpperCase().replace(/[—–]/g, '-').replace(/[ \t]+/g, ' ')
  const U = T.replace(/\s*\n\s*/g, ' ')   // todo en un renglón (descripciones partidas)
  const pistas = [/VEH[IÍ]CULO|AUTOM[OÓ]VIL|CAMIONETA|PICK ?UP|CHASIS|CAMI[OÓ]N|TRACTOCAMI[OÓ]N|MOTOCICLETA|CUATRIMOTO/, /\bNIV\b|\bVIN\b|REPUVE|CLAVE VEHICULAR|PEDIMENTO/, /MOTOR/, /CILINDROS|TRANSMISI[OÓ]N|PUERTAS|COMBUSTIBLE/]
    .filter(re => re.test(T)).length
  // NIV: primero los que vienen etiquetados, luego cualquier palabra de 17 caracteres que lo parezca
  const vins = new Set<string>()
  for (const m of U.matchAll(/(?:\bNIV\b|\bVIN\b|N[UÚ]M(?:ERO|\.)?\s*DE\s*SERIE|NRO\.?\s*DE\s*SERIE|NO\.?\s*(?:DE\s*)?SERIE|\bSERIE\b)\s*[:#.\-]?\s*([A-Z0-9]{17})\b/g)) { const v = arreglarVin(m[1]); if (v) vins.add(v) }
  if (!vins.size) for (const m of U.matchAll(/\b([A-Z0-9]{17})\b/g)) { const v = arreglarVin(m[1]); if (v && /^[A-Z0-9]{3}/.test(v) && /[A-Z].*\d|\d.*[A-Z]/.test(v.slice(0, 11))) vins.add(v) }
  if (pistas < 2 && !(pistas >= 1 && vins.size)) return null

  const marca = (() => {
    const c = primero(U, [/\bMARCA\s*:?\s*([A-Z][A-Z\-]+(?: [A-Z][A-Z\-]+)?)/], v => !/^(AÑO|ANO|MODELO|COLOR|TIPO)/.test(v))
    const m = marcaEn(c ?? '') ?? marcaEn(U)
    return (m ?? c?.split(' ')[0])?.toUpperCase() ?? null
  })()
  const anio = primero(U, [/\bMODELO\s*:?\s*((?:19|20)\d{2})\b/, /A[ÑN]O(?:\s*\/?\s*MODELO)?\s*:?\s*((?:19|20)\d{2})\b/, /CAT[AÁ]LOGO\s*:?\s*\d+\/((?:19|20)\d{2})\b/])
    ?? (() => { const ls = T.split('\n'); const i = ls.findIndex(l => /A[ÑN]O ?\/ ?MODELO|A[ÑN]O MODELO/.test(l)); return i >= 0 ? ls[i + 1]?.match(/\b((?:19|20)\d{2})\b/)?.[1] ?? null : null })()
  const parar = '(?=\\s*(?:[.,;|]|\\bCOLOR\\b|\\bTRANSMISI|\\bNO\\.|\\bNRO\\b|\\bN[UÚ]M|\\bCLASE\\b|\\bMARCA\\b|\\bMODELO\\b|\\bA[ÑN]O\\b|\\bNIV\\b|\\bPUERTAS\\b|\\bMOTOR\\b|\\bSERIE\\b|\\s\\d[\\d,]*\\.\\d{2}|$))'
  const modelo = primero(U, [
    new RegExp(`\\bMODELO\\s*:?\\s*(?:19|20)\\d{2}\\s+([A-Z0-9][A-Z0-9 \\-/]{2,40}?)${parar}`),      // "MODELO 2027 HILUX DOBLE CABINA SR."
    new RegExp(`\\b(?:L[IÍ]NEA|SUBMARCA|VERSI[OÓ]N)\\s*:\\s*([A-Z0-9][A-Z0-9 \\-/]{2,40}?)${parar}`),
    new RegExp(`\\bTIPO\\s*:\\s*([A-Z0-9][A-Z0-9 \\-/]{2,40}?)${parar}`),                         // Toyota: "TIPO: HILUX DOBLE CABINA SR"
  ], v => /[A-Z]{2}/.test(v) && !/^(NUEVO|USADO|DE |I - |INGRESO|AUTOM|MANUAL|COLOR|NO\.|NRO|N[UÚ]M|TIPO|MARCA)/.test(v) && !(marca && v === marca))?.replace(/\b(19|20)\d{2}\b/, '').trim()
    ?? (() => { // renglón debajo de "Descripción"
      const ls = T.split('\n').map(limpiar); const i = ls.findIndex(l => /^DESCRIPCI[OÓ]N\b/.test(l)); const l = i >= 0 ? ls[i + 1] : ''
      return l && /[A-Z]{2}/.test(l) && !/^(MARCA|MODELO|COLOR|CANT)/.test(l) ? l.replace(/^\d+\s+\S+\s+\S+\s+/, '').replace(/\s[\d,]+\.\d{2}.*$/, '').replace(new RegExp(`^(?:VEH[IÍ]CULO\\s+(?:NUEVO\\s+)?)?(?:MARCA\\s+)?${marca ?? '@@'}\\s+`), '').slice(0, 40) : null
    })()
  const color = (primero(U, [/COLOR\s*EXTERIOR\s*:\s*([A-ZÁÉÍÓÚÑ]+(?: [A-ZÁÉÍÓÚÑ]+)?)/, /\bEXTERIOR\s*:\s*([A-ZÁÉÍÓÚÑ]+(?: [A-ZÁÉÍÓÚÑ]+)?)/, /\bCOLOR\s*:\s*([A-ZÁÉÍÓÚÑ]+(?: [A-ZÁÉÍÓÚÑ]+)?)/], v => !/^(EXTERIOR|INTERIOR)$/.test(v))
    ?? primero(T, [/(?:^|\n)\s*COLOR(?: EXTERIOR)?\s+([A-ZÁÉÍÓÚÑ]{3,}(?: [A-ZÁÉÍÓÚÑ]+)?)\s*(?:\n|$)/], v => !/^(EXTERIOR|INTERIOR)/.test(v))
    ?? (() => { // tabla "... AÑO/MODELO | COLOR EXTERIOR" → renglón de abajo: "... 2027 PLATA NEGRO"
      const ls = T.split('\n'); const i = ls.findIndex(l => /COLOR EXTERIOR/.test(l) && /A[ÑN]O/.test(l)); const v = i >= 0 ? ls[i + 1]?.match(/\b(?:19|20)\d{2}\b[\s|]+([A-ZÁÉÍÓÚÑ]{3,})/)?.[1] : null
      return v ?? null
    })())?.replace(/\s+(TRANSMISION|NO|INTERIOR).*$/, '') ?? null
  const motorTabla = (() => { // tabla: "NIV  MOTOR  CLAVE VEHICULAR" en el mismo renglón
      if (!vins.size) return null
      for (const l of T.split('\n')) {
        const toks = l.split(/[\s|]+/).filter(Boolean); const k = toks.findIndex(x => vins.has(arreglarVin(x) ?? ''))
        if (k < 0) continue
        const sig: string[] = []
        for (const x of toks.slice(k + 1)) { if (/^\d{6,}$/.test(x) || sig.length >= 2) break; sig.push(x) }
        const v = sig.join(' '); if ((v.match(/\d/g)?.length ?? 0) >= 5 && !EN_LETRA.test(v)) return v
      }
      return null
    })()
  const motor = motorTabla ?? primero(U, [/(?:NO\.?|N[UÚ]M(?:ERO|\.)?|NRO\.?)\s*(?:DE\s*)?MOTOR\s*:?\s*([A-Z0-9][A-Z0-9\-]{1,6}(?:[ \-]?[A-Z]?\d{4,10}[A-Z]{0,2}))/, /\bMOTOR\s*:\s*([A-Z0-9][A-Z0-9\-]{1,6}(?:[ \-]?[A-Z]?\d{4,10}[A-Z]{0,2}))/], v => (v.match(/\d/g)?.length ?? 0) >= 5)
  const cil = primero(U, [/CILINDROS\s*:?\s*(\d{1,2})\b/])
  const trans = primero(U, [/TRANSMISI[OÓ]N\s*:?\s*(MANUAL|AUTOM[AÁ]TICA|EST[AÁ]NDAR|CVT|T\/?M|T\/?A)\b/])
  const comb = primero(U, [/COMBUSTIBLE\s*:?\s*-?\s*(GASOLINA|DI[EÉ]SEL|H[IÍ]BRIDO|EL[EÉ]CTRICO|GAS LP|GAS)\b/]) ?? (/\bDI[EÉ]SEL\b/.test(U) ? 'DIESEL' : /\bGASOLINA\b/.test(U) ? 'GASOLINA' : null)
  const repuve = primero(U, [/REPUVE\s*:?\s*([A-Z0-9]{6,12})\b/], v => /\d/.test(v) && !/^CATALOGO/.test(v))
  const pedimento = primero(U, [/PEDIMENTO\s*:?\s*(\d{2}\s?\d{2}\s?\d{4}\s?\d{7})/])
  const puertas = primero(U, [/PUERTAS\s*:?\s*(\d)\b/])
  const placa = T.match(RE_PLACA)?.[1] ?? null
  const tipo = U.match(/\bCLASE\b[^A-Z]*?(?:[A-Z ]+?\s)?\b(CAMIONETA|AUTOM[OÓ]VIL|SED[AÁ]N|CAMI[OÓ]N|MOTOCICLETA)\b/)?.[1] ?? U.match(TIPOS_VEH)?.[1] ?? 'VEHÍCULO'
  const tipoTxt = tipo.charAt(0) + tipo.slice(1).toLowerCase()
  const desc = limpiar(`${tipoTxt} ${marca ?? ''} ${modelo ?? ''}`).slice(0, 70)
  const notas = [anio && `Año ${anio}`, color && `Color ${color}`, motor && `Motor ${motor}`, cil && `${cil} cilindros`, puertas && `${puertas} puertas`, trans && `Transmisión ${trans}`,
    comb && `Combustible ${comb}`, repuve && `REPUVE ${repuve}`, pedimento && `Pedimento ${pedimento}`].filter(Boolean).join(' · ') || null
  const vehiculo = { anio: anio ? Number(anio) : null, color, numero_motor: motor, version: modelo, cilindros: Number(cil) || null, transmision: trans, combustible: comb }
  const base: EquipoLeido = { descripcion: desc, marca, modelo: modelo?.toUpperCase() ?? null, serie: null, numero_economico: null, placa: placa?.toUpperCase() ?? null, categoria: categoriaPorTexto(desc) ?? 'Vehículos operativos', cantidad: 1, notas, vehiculo }
  return vins.size ? [...vins].slice(0, 50).map(v => ({ ...base, serie: v })) : [base]
}

/** Datos generales de la factura (quién vende, a quién, folio, fecha) aunque venga de OCR. */
function datosFactura(texto: string) {
  const T = texto.toUpperCase().replace(/[—–]/g, '-')
  const ls = T.split('\n').map(limpiar)
  const iRfc = ls.findIndex(l => /\bR[.,]?\s?F[.,]?\s?C\b/.test(l))
  const emisor = iRfc > 0 ? ls.slice(0, iRfc + 1).map(l => l.replace(/\bR[.,]?\s?F[.,]?\s?C\b.*$/, '').replace(/\s+NUEVO$/, '').replace(/^[^A-Z]+/, '').trim()).filter(l => /[A-Z]{4}/.test(l) && !/FACTURA|^NUEVO$/.test(l)).pop() ?? null : null
  const cliente = T.match(/\b(?:CLIENTE|CL[A-Z]{3,5}(?=\s*:\s*\d))\s*:\s*(?:\d+\s*-\s*)?([A-ZÁÉÍÓÚÑ0-9 ,.&]{6,90}?)(?=\s{2,}|\s+REPUVE|\s+DOMICILIO|\n|$)/)?.[1]?.replace(/\bOE\b/g, 'DE').trim() ?? null
  const receptor = T.match(/RECEPTOR\s*:?\s*([A-ZÁÉÍÓÚÑ0-9 ,.&]{6,90}?)(?=\s+RFC|\n|$)/)?.[1]?.trim() ?? null
  const serieFolio = T.match(/SERIE\s*:?\s*([A-Z]{1,5})\s+FOLIO\s*:?\s*(\d{1,10})/)
  const fechaIso = T.match(/\b(20\d{2})-(\d{2})-(\d{2})T\d{2}:\d{2}/)
  const fechaEm = T.match(/FECHA DE EMISI[OÓ]N[^\n]*\n?[^\n]*?\b(\d{2})\/(\d{2})\/(20\d{2})/)
  return {
    proveedor: emisor ? { nombre: emisor.replace(/\s+-\s*$/, ''), rfc: null } : null,
    empresa: cliente || receptor ? { razon_social: cliente ?? receptor, rfc: null } : null,
    folio: serieFolio ? `${serieFolio[1]} ${serieFolio[2]}` : null,
    fecha: fechaEm ? `${fechaEm[3]}-${fechaEm[2]}-${fechaEm[1]}` : fechaIso ? fechaIso.slice(1, 4).join('-') : null,
  }
}

// ───────────── Texto libre (PDF, OCR, TXT) ─────────────
export function equiposDeTexto(texto: string): Lectura {
  const veh = vehiculosDeTexto(texto)
  const lineas = texto.split(/\r?\n/).map(limpiar).filter(l => l.length > 2)
  const equipos: EquipoLeido[] = []
  const usadas = new Set<number>()
  if (veh) equipos.push(...veh)
  else lineas.forEach((l, i) => {
    if (usadas.has(i)) return
    const cat = categoriaPorTexto(l), marca = marcaEn(l)
    if (!cat && !marca) return
    if (SERVICIO.test(l) && !cat) return
    if (/^(r\.?f\.?c|subtotal|total|iva|importe|forma de pago|uso cfdi|r[eé]gimen|fecha|folio|cliente|domicilio)/i.test(l)) return
    // la serie a veces viene en la(s) línea(s) siguiente(s)
    let bloque = l
    for (let k = 1; k <= 2 && i + k < lineas.length; k++) {
      const sig = lineas[i + k]
      if (categoriaPorTexto(sig) || marcaEn(sig)) break
      if (/S\/N|SERIE|SERIAL|IMEI|VIN|NIV|MODELO|PLACA/i.test(sig)) { bloque += ' ' + sig; usadas.add(i + k) }
    }
    const cant = Number(l.match(/^(\d{1,3})(?:[.,]0+)?\s+(?:pzas?|piezas?|pz|und|unidad|h87|ea|pza)?/i)?.[1] ?? 1) || 1
    equipos.push(...equiposDe(bloque, cant))
  })
  // documento de un solo equipo (foto de etiqueta): todo el texto es un equipo
  if (!equipos.length) { const s = seriesEn(texto); if (s.length || marcaEn(texto)) equipos.push(...equiposDe(texto.slice(0, 400))) }
  const rfcs = [...new Set([...texto.toUpperCase().matchAll(RE_RFC)].map(m => m[1]))]
  const folio = texto.match(/\bfolio\s*(?:fiscal)?\s*[:#]?\s*([A-Z]{0,4}[\- ]?\d{1,10})\b/i)?.[1] ?? null
  const fecha = texto.match(/\b(20\d{2})[-/](\d{2})[-/](\d{2})\b/)?.slice(1).join('-') ?? (() => { const m = texto.match(/\b(\d{2})[-/](\d{2})[-/](20\d{2})\b/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null })()
  const tipo = /factura|cfdi|comprobante fiscal/i.test(texto) ? 'factura' : /bit[aá]cora/i.test(texto) ? 'bitacora' : /remisi[oó]n/i.test(texto) ? 'remision' : 'lista'
  const df = datosFactura(texto)
  return { metodo: 'texto', tipo_documento: tipo, empresa: df.empresa, proveedor: df.proveedor, folio: df.folio ?? folio, fecha: df.fecha ?? fecha, equipos, observaciones: null, confianza: equipos.length ? 'media' : 'baja', rfcs, texto }
}

// ───────────── Excel / CSV ─────────────
const COLS: Record<Exclude<keyof EquipoLeido, 'vehiculo'> | 'ignorar', RegExp> = {
  descripcion: /descrip|equipo|art[ií]culo|concepto|producto|nombre|tipo/i, marca: /marca/i, modelo: /modelo/i, serie: /serie|s\/n|serial|imei|vin|niv/i,
  numero_economico: /econ[oó]mico|no\.? eco|n[uú]m\.? eco|inventario|activo/i, placa: /placa/i, categoria: /categor|clase|familia/i, cantidad: /cant|piezas|pzas|unidades/i, notas: /nota|observ|coment/i, ignorar: /^$/,
}
function equiposDeTabla(filas: string[][]): Lectura {
  const iEnc = filas.findIndex(f => f.filter(c => Object.values(COLS).some(re => re.test(c))).length >= 2)
  if (iEnc < 0) return equiposDeTexto(filas.map(f => f.join(' ')).join('\n'))
  const enc = filas[iEnc]
  const col = (k: Exclude<keyof EquipoLeido, 'vehiculo'>) => enc.findIndex(c => COLS[k].test(c) && !(k === 'descripcion' && /marca|modelo|serie/i.test(c)))
  const ix = { descripcion: col('descripcion'), marca: col('marca'), modelo: col('modelo'), serie: col('serie'), numero_economico: col('numero_economico'), placa: col('placa'), categoria: col('categoria'), cantidad: col('cantidad'), notas: col('notas') }
  const v = (f: string[], i: number) => (i >= 0 ? limpiar(f[i] ?? '') : '') || null
  const equipos: EquipoLeido[] = []
  for (const f of filas.slice(iEnc + 1)) {
    if (!f.some(c => c && c.trim())) continue
    const desc = v(f, ix.descripcion) ?? [v(f, ix.marca), v(f, ix.modelo)].filter(Boolean).join(' ')
    if (!desc) continue
    const texto = f.join(' ')
    equipos.push({
      descripcion: desc, marca: v(f, ix.marca) ?? marcaEn(texto), modelo: v(f, ix.modelo), serie: v(f, ix.serie)?.toUpperCase() ?? null,
      numero_economico: v(f, ix.numero_economico), placa: v(f, ix.placa)?.toUpperCase() ?? null, categoria: v(f, ix.categoria) ?? categoriaPorTexto(texto),
      cantidad: Math.max(1, Math.round(Number(v(f, ix.cantidad) ?? 1)) || 1), notas: v(f, ix.notas),
    })
  }
  return { metodo: 'excel', tipo_documento: 'lista', empresa: null, proveedor: null, folio: null, fecha: null, equipos, observaciones: null, confianza: 'alta', rfcs: [] }
}
function csv(t: string): string[][] {
  const sep = (t.split('\n')[0].match(/;/g)?.length ?? 0) > (t.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : t.includes('\t') ? '\t' : ','
  const filas: string[][] = []; let f: string[] = [], c = '', q = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) { if (ch === '"' && t[i + 1] === '"') { c += '"'; i++ } else if (ch === '"') q = false; else c += ch }
    else if (ch === '"') q = true
    else if (ch === sep) { f.push(c); c = '' }
    else if (ch === '\n') { f.push(c.replace(/\r$/, '')); filas.push(f); f = []; c = '' }
    else c += ch
  }
  if (c || f.length) { f.push(c); filas.push(f) }
  return filas
}
/** .xlsx sin librerías: abre el ZIP con DecompressionStream y lee la primera hoja. */
async function xlsx(buf: ArrayBuffer): Promise<string[][]> {
  const u8 = new Uint8Array(buf), dv = new DataView(buf)
  let fin = u8.length - 22; while (fin > 0 && dv.getUint32(fin, true) !== 0x06054b50) fin--
  const n = dv.getUint16(fin + 10, true); let p = dv.getUint32(fin + 16, true)
  const archivos = new Map<string, () => Promise<string>>()
  for (let i = 0; i < n; i++) {
    const metodo = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true), ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true)
    const nombre = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + ln))
    archivos.set(nombre, async () => {
      const ini = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), datos = u8.slice(ini, ini + tam)
      if (metodo === 0) return new TextDecoder().decode(datos)
      const s = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
      return new Response(s).text()
    })
    p += 46 + ln + le + lc
  }
  const leer = (k: string) => archivos.get(k)?.() ?? Promise.resolve('')
  const comp = (await leer('xl/sharedStrings.xml'))
  const dom = (x: string) => new DOMParser().parseFromString(x, 'application/xml')
  const compartidas = [...dom(comp || '<sst/>').getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join(''))
  const hoja = [...archivos.keys()].filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0]
  if (!hoja) throw new Error('El Excel no trae hojas.')
  const filas: string[][] = []
  for (const r of dom(await leer(hoja)).getElementsByTagName('row')) {
    const f: string[] = []
    for (const c of r.getElementsByTagName('c')) {
      const ref = c.getAttribute('r') ?? '', colL = ref.replace(/\d+/g, '')
      const idx = [...colL].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1
      const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent ?? c.getElementsByTagName('t')[0]?.textContent ?? ''
      f[idx] = t === 's' ? compartidas[Number(v)] ?? '' : v
    }
    filas.push([...f].map(x => x ?? ''))
  }
  return filas
}

// ───────────── PDF y OCR ─────────────
async function pdfTexto(buf: ArrayBuffer, avance: Avance): Promise<{ texto: string; paginas: HTMLCanvasElement[] }> {
  avance('Abriendo el PDF…')
  const pdfjs = await import('pdfjs-dist')
  const { default: worker } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise
  let texto = ''
  const total = Math.min(pdf.numPages, 15)
  for (let i = 1; i <= total; i++) {
    const pg = await pdf.getPage(i)
    const tc = await pg.getTextContent()
    // reconstruye renglones por posición vertical
    const items = (tc.items as { str: string; transform: number[] }[]).filter(x => 'str' in x)
    const porY = new Map<number, { x: number; s: string }[]>()
    for (const it of items) { const y = Math.round(it.transform[5] / 3) * 3; porY.set(y, [...(porY.get(y) ?? []), { x: it.transform[4], s: it.str }]) }
    texto += [...porY.entries()].sort((a, b) => b[0] - a[0]).map(([, xs]) => xs.sort((a, b) => a.x - b.x).map(x => x.s).join(' ')).join('\n') + '\n'
  }
  const paginas: HTMLCanvasElement[] = []
  if (texto.replace(/\s/g, '').length < 40) { // escaneado: se renderiza para OCR
    for (let i = 1; i <= Math.min(pdf.numPages, 3); i++) {
      const pg = await pdf.getPage(i), vp = pg.getViewport({ scale: 2 })
      const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height
      await pg.render({ canvasContext: cv.getContext('2d')!, viewport: vp }).promise
      paginas.push(cv)
    }
  }
  return { texto, paginas }
}
async function ocr(imagenes: (File | HTMLCanvasElement)[], avance: Avance): Promise<string> {
  avance('Preparando el lector de texto (la primera vez tarda un poco)…')
  const { createWorker } = await import('tesseract.js')
  const w = await createWorker('spa', 1, { logger: m => { if (m.status === 'recognizing text') avance(`Leyendo texto… ${Math.round(m.progress * 100)}%`) } })
  let texto = ''
  try { for (const im of imagenes) texto += (await w.recognize(im)).data.text + '\n' } finally { await w.terminate() }
  return texto
}

/** Texto de un PDF (o de su OCR si es escaneado) o de una foto. */
export async function textoDeArchivo(f: File, avance: Avance = () => {}): Promise<{ texto: string; metodo: 'pdf' | 'ocr' | 'texto' }> {
  const nombre = f.name.toLowerCase()
  if (nombre.endsWith('.pdf') || f.type === 'application/pdf') {
    const { texto, paginas } = await pdfTexto(await f.arrayBuffer(), avance)
    return paginas.length ? { texto: await ocr(paginas, avance), metodo: 'ocr' } : { texto, metodo: 'pdf' }
  }
  if (f.type.startsWith('image/')) return { texto: await ocr([f], avance), metodo: 'ocr' }
  if (nombre.endsWith('.txt') || f.type.startsWith('text/') || nombre.endsWith('.xml')) return { texto: await f.text(), metodo: 'texto' }
  throw new Error('Sube PDF o foto del documento.')
}

/** Lee cualquier archivo y regresa los equipos que encuentre. */
export async function leerArchivo(f: File, avance: Avance = () => {}): Promise<Lectura & { vista?: string }> {
  const nombre = f.name.toLowerCase()
  if (nombre.endsWith('.xlsx') || f.type.includes('spreadsheetml')) { avance('Leyendo Excel…'); return equiposDeTabla(await xlsx(await f.arrayBuffer())) }
  if (nombre.endsWith('.xml') || f.type === 'text/xml' || f.type === 'application/xml') { avance('Leyendo XML…'); return leerCFDI(await f.text()) }
  if (nombre.endsWith('.xls')) throw new Error('Guarda el Excel como .xlsx (Archivo → Guardar como) y vuelve a subirlo.')
  if (nombre.endsWith('.csv')) return equiposDeTabla(csv(await f.text()))
  if (nombre.endsWith('.txt') || f.type.startsWith('text/')) return { ...equiposDeTexto(await f.text()) }
  if (nombre.endsWith('.pdf') || f.type === 'application/pdf') {
    const { texto, paginas } = await pdfTexto(await f.arrayBuffer(), avance)
    if (!paginas.length) return { ...equiposDeTexto(texto), metodo: 'pdf' }
    return { ...equiposDeTexto(await ocr(paginas, avance)), metodo: 'ocr' }
  }
  if (f.type.startsWith('image/')) {
    const r = { ...equiposDeTexto(await ocr([f], avance)), metodo: 'ocr' as const }
    return { ...r, vista: URL.createObjectURL(f) }
  }
  throw new Error('Formato no soportado. Sube XML, PDF, foto, Excel (.xlsx), CSV o TXT.')
}

/** Lee la primera hoja de un .xlsx (o un .csv/.txt) como tabla de texto, para importar catálogos. */
export async function leerTabla(f: File): Promise<string[][]> {
  const nombre = f.name.toLowerCase()
  if (nombre.endsWith('.xlsx') || f.type.includes('spreadsheetml')) return xlsx(await f.arrayBuffer())
  if (nombre.endsWith('.xls')) throw new Error('Guarda el Excel como .xlsx (Archivo → Guardar como) y vuelve a subirlo.')
  if (nombre.endsWith('.csv') || nombre.endsWith('.txt') || f.type.startsWith('text/')) return csv(await f.text())
  throw new Error('Sube un Excel (.xlsx) o CSV.')
}
