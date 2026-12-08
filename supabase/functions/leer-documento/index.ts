// Alta inteligente: lee una factura, bitácora, lista o foto (imagen o PDF) y regresa los equipos que trae.
// Usa la API de Claude (visión y PDF). Requiere el secreto ANTHROPIC_API_KEY; ANTHROPIC_MODEL es opcional.
// Solo control de activos: no se extraen precios ni importes.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const INSTRUCCIONES = `Eres el asistente de almacén y TI de un grupo constructor en México. Te paso un documento: puede ser una factura (CFDI),
una bitácora o lista de equipo, una orden de compra, una nota de remisión o la foto de un equipo o de su etiqueta.
Tu trabajo es sacar los EQUIPOS / ACTIVOS que se van a dar de alta. No extraigas precios, importes, IVA ni totales.
Ignora renglones que sean servicios, fletes, envíos, garantías extendidas, licencias de software o consumibles (papel, tóner, cables sueltos).

Devuelve SOLO un objeto JSON (sin texto antes ni después) con esta forma; usa null si algo no se ve claro y no inventes:
{
  "tipo_documento": "factura|bitacora|lista|remision|foto|otro",
  "empresa": {"razon_social": "", "rfc": ""},
  "proveedor": {"nombre": "", "rfc": ""},
  "folio": "", "fecha": "AAAA-MM-DD",
  "equipos": [
    {"descripcion": "", "marca": "", "modelo": "", "serie": "", "numero_economico": "", "placa": "",
     "categoria": "", "cantidad": 1, "notas": "",
     "vehiculo": {"anio": 2024, "color": "", "numero_motor": "", "version": "", "cilindros": 4, "transmision": "", "combustible": ""}}
  ],
  "observaciones": "", "confianza": "alta|media|baja"
}
Reglas:
- "empresa": a quién se le factura o quién es dueño del equipo (en un CFDI, el receptor). "proveedor": quien vende (el emisor).
- Un renglón por equipo distinto. Si el documento trae varias series del mismo modelo, pon un renglón por serie con cantidad 1.
  Si trae cantidad mayor a 1 sin series, deja un renglón con esa cantidad y serie null.
- "serie": S/N, número de serie, IMEI o VIN (vehículos). Cópialo exacto.
- "categoria": la subcategoría MÁS precisa de esta lista (cópiala exacta):
  Vehículos operativos, Vehículos administrativos, Directivos, Camiones (incluye pipa), Tractocamiones, Transporte de personal;
  Remolques y RV; Excavadoras, Retroexcavadoras, Motoconformadoras, Vibrocompactadores, Maquinaria Pesada;
  Compresores, Generadores, Bailarinas, Bombas, Herramienta manual, Herramienta eléctrica, Equipo neumático, Equipos de soldadura, Cortadoras,
  Compactadoras ligeras, Vibradores, Escaleras, Maquinaria Ligera y Equipo Menor;
  Estaciones totales, Niveles, GPS RTK, Drones, Escáner láser, Colimador, Ecosondas, Equipo Topográfico;
  Computadoras (lap top y CPU), Servidores, Tablets, Celulares, Radios, Impresoras, CCTV, Redes, Monitores, No-break y energía, Proyectores y pantallas, Equipo Informático;
  Escritorios, Sillas, Archiveros, Salas de juntas, Aires acondicionados, Electrodomésticos, Mobiliario;
  Oficinas móviles, Contenedores, Cercados, Campamentos temporales, Instalaciones provisionales;
  Chase, RZR, Carros competencia (equipo de carreras).
- "descripcion": nombre corto en español de qué es (ej. "Laptop 14 pulgadas", "Camioneta pick-up doble cabina", "Estación total").
- "modelo": el modelo comercial (ej. "THINKPAD E14 GEN 5", "HILUX DOBLE CABINA", "TS07"). "marca": solo la marca (ej. "LENOVO", "TOYOTA", "LEICA"). Marca y modelo SIEMPRE en MAYÚSCULAS.
- "vehiculo": solo para vehículos y maquinaria con motor; en lo demás pon null.

MUY IMPORTANTE — facturas de VEHÍCULOS (autos, camionetas, camiones, motos, cuatrimotos):
- Una factura de vehículo describe UNA unidad por cada NIV/VIN (número de serie de 17 caracteres). Los renglones MARCA, MODELO, LÍNEA,
  VERSIÓN, COLOR, MOTOR, CILINDROS, PUERTAS, TRANSMISIÓN, COMBUSTIBLE, CLAVE VEHICULAR, REPUVE, PEDIMENTO, ADUANA, etc. son DATOS de esa
  misma unidad: NUNCA los conviertas en equipos separados. Si hay un solo NIV, "equipos" debe tener exactamente 1 elemento.
- En las facturas mexicanas "MODELO" casi siempre es el AÑO (ej. 2025): ponlo en vehiculo.anio, no en "modelo".
  En "modelo" pon la línea/submarca/versión comercial (ej. "NP300 FRONTIER SE", "HILUX DOBLE CABINA SR", "RAV4 HYBRID LIMITED").
- "serie" = el NIV/VIN exacto. vehiculo.numero_motor = el número de motor. "descripcion" = tipo de unidad + marca + modelo (ej. "Camioneta pick-up Toyota Hilux").
- Accesorios incluidos (tapetes, gato, llanta de refacción, kit de seguridad) van en "notas" de la unidad, no como equipos.`

const ODOMETRO = `Es la foto del tablero de un vehículo. Lee el ODÓMETRO TOTAL (el kilometraje acumulado del vehículo).
No uses el odómetro parcial (TRIP A/B), ni la velocidad, ni las RPM, ni la autonomía o rango (km restantes de combustible), ni la temperatura.
Si el tablero muestra millas (mi/MILES), conviértelo a km y dilo en "nota".
Devuelve SOLO JSON: {"km": 123456, "unidad": "km|mi", "confianza": "alta|media|baja", "nota": ""}. Si no se ve claro, "km": null.`

const DOC_VEHICULAR = `Es un documento de un vehículo de una empresa mexicana (póliza de seguro, revista vehicular / físico-mecánica, tarjeta de circulación,
tenencia o refrendo, verificación, factura o alta de placas). Devuelve SOLO JSON:
{"tipo": "poliza_seguro|revista_vehicular|tarjeta_circulacion|tenencia|verificacion|factura|alta_placas|otro", "numero": "número de póliza o folio",
 "emisor": "aseguradora o dependencia", "fecha_emision": "AAAA-MM-DD", "fecha_vencimiento": "AAAA-MM-DD (fin de vigencia; tenencia = 31 de diciembre del ejercicio; null si no vence)",
 "vin": "NIV/serie de 17 caracteres", "placa": "placas", "economico": "número económico si aparece", "nota": "algo que deba revisar una persona, o vacío"}
No inventes datos: lo que no aparezca va en null.`

type Eq = { descripcion?: string | null; marca?: string | null; modelo?: string | null; serie?: string | null; categoria?: string | null; notas?: string | null; vehiculo?: Record<string, unknown> | null }
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/
/** Red de seguridad: si la IA partió una factura de vehículo en varios renglones, se juntan en una unidad por NIV. */
function unirVehiculos(eqs: Eq[]): Eq[] {
  const conVin = eqs.filter(e => VIN.test(String(e.serie ?? '').replace(/\s+/g, '').toUpperCase()))
  const vehic = eqs.some(e => /veh[ií]culo|cami[oó]n|tracto|directivo|remolque|rzr|chase|transporte de personal/i.test(String(e.categoria ?? ''))) || conVin.length > 0
  if (!vehic || eqs.length < 2) return eqs
  const vins = [...new Set(conVin.map(e => String(e.serie).replace(/\s+/g, '').toUpperCase()))]
  const sueltos = eqs.filter(e => !conVin.includes(e))
  // solo se juntan los renglones sin serie que parecen datos del vehículo (o de la misma marca / categoría)
  const datos = sueltos.filter(e => /veh[ií]culo|cami[oó]n|tracto|directivo|remolque|rzr|chase|transporte de personal/i.test(String(e.categoria ?? '')) || !e.categoria || (conVin[0] && e.marca && conVin[0].marca && String(e.marca).toUpperCase() === String(conVin[0].marca).toUpperCase()))
  const otros = sueltos.filter(e => !datos.includes(e))
  if (!datos.length) return eqs
  const extra = datos.map(e => [e.descripcion, e.modelo, e.notas].filter(Boolean).join(' ')).filter(Boolean).join(' · ').slice(0, 400)
  if (!vins.length) { // sin NIV: todo es una sola unidad
    const base = { ...datos[0] }
    for (const e of datos.slice(1)) { base.marca ??= e.marca; base.modelo ??= e.modelo; base.vehiculo ??= e.vehiculo }
    base.notas = [base.notas, extra].filter(Boolean).join(' · ').slice(0, 500) || null
    return [base, ...otros]
  }
  const unidades = vins.map(v => conVin.find(e => String(e.serie).replace(/\s+/g, '').toUpperCase() === v)!)
  if (unidades.length === 1) unidades[0].notas = [unidades[0].notas, extra].filter(Boolean).join(' · ').slice(0, 500) || null
  return [...unidades, ...otros]
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const key = Deno.env.get('ANTHROPIC_API_KEY')
    if (!key) return json({ error: 'Falta configurar ANTHROPIC_API_KEY en los secretos de las funciones de Supabase.' }, 503)
    const { archivo, nota, modo } = await req.json() as { archivo?: string; nota?: string; modo?: string }
    const m = archivo?.match(/^data:(image\/(?:jpeg|png|webp|gif)|application\/pdf);base64,(.+)$/)
    if (!m) return json({ error: 'Manda el archivo como imagen (jpg, png, webp) o PDF.' }, 400)
    if (m[2].length > 14_000_000) return json({ error: 'El archivo es demasiado grande (máx. ~10 MB).' }, 413)
    const bloque = m[1] === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: m[2] } }
      : { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-sonnet-4-5', max_tokens: 4000,
        messages: [{ role: 'user', content: [bloque, { type: 'text', text: modo === 'odometro' ? ODOMETRO : modo === 'documento_vehicular' ? DOC_VEHICULAR : INSTRUCCIONES + (nota ? `\n\nNota de quien sube el documento: ${String(nota).slice(0, 500)}` : '') }] }],
      }),
    })
    if (!r.ok) return json({ error: `El servicio de lectura respondió ${r.status}.`, detalle: (await r.text()).slice(0, 300) }, 502)
    const out = await r.json() as { content: { type: string; text?: string }[] }
    const texto = out.content.filter(c => c.type === 'text').map(c => c.text).join('')
    const j = texto.match(/\{[\s\S]*\}/)
    if (!j) return json({ error: 'No encontré equipos en el documento.', texto: texto.slice(0, 500) }, 422)
    const datos = JSON.parse(j[0])
    if (modo === 'documento_vehicular') return json(datos)
    if (modo === 'odometro') {
      const km = Number(String(datos.km ?? '').replace(/[^\d.]/g, ''))
      return json({ km: Number.isFinite(km) && km > 0 ? Math.round(km) : null, unidad: datos.unidad ?? 'km', confianza: datos.confianza ?? 'media', nota: datos.nota ?? null })
    }
    if (!Array.isArray(datos.equipos)) datos.equipos = []
    datos.equipos = unirVehiculos(datos.equipos)
    for (const e of datos.equipos) {
      if (e.marca) e.marca = String(e.marca).trim().toUpperCase()
      if (e.modelo) e.modelo = String(e.modelo).trim().toUpperCase()
      if (e.serie) e.serie = String(e.serie).replace(/\s+/g, '').toUpperCase()
    }
    return json(datos)
  } catch (e) {
    return json({ error: (e as Error).message }, 500)
  }
})
