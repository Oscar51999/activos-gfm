// Preguntas en español sobre los activos. Claude decide qué consultas hacer; las consultas corren con la sesión
// de quien pregunta, así que solo ve lo que sus permisos (RLS) le dejan ver. Solo lectura.
// Secretos: ANTHROPIC_API_KEY (obligatorio), ANTHROPIC_MODEL (opcional).
// Si no hay ANTHROPIC_API_KEY responde 503 y la app contesta con su intérprete local (sin costo).
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const hoy = () => new Date().toISOString().slice(0, 10)
const masDias = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
const lim = (n: unknown, def = 25) => Math.min(100, Math.max(1, Number(n) || def))

// Guía del sistema (generada desde web/src/lib/guia.ts)
const GUIA_TEXTO = "## Asignar un activo a un empleado (pantalla /resguardos/nuevo)\n1. Entra a Resguardos › Nuevo resguardo (o desde la ficha del empleado toca Asignar activos).\n2. Elige la empresa, el tipo Asignación, el empleado que recibe y la ubicación física (puede ser una oficina general aunque sea de otra empresa).\n3. Agrega los activos por código, escaneando el QR o buscándolos.\n4. Guarda: se genera el folio RES-… y queda pendiente de firma.\n5. Firma en pantalla quien entrega y quien recibe, o manda la liga para que firme desde su celular.\n\n## Transferir un activo de un empleado a otro (pantalla /resguardos/nuevo)\n1. Entra a Resguardos › Nuevo resguardo y elige el tipo Traspaso.\n2. Elige al nuevo responsable y agrega los activos: el sistema sabe quién los tenía.\n3. Guarda y recaben las firmas. El sticker NFC/QR no se vuelve a grabar: siempre muestra lo que dice el sistema.\n\n## Devolver un activo (que regrese al almacén) (pantalla /resguardos/nuevo)\n1. En Resguardos › Nuevo resguardo elige Devolución.\n2. Agrega los activos que regresan y la ubicación a la que llegan (almacén, oficina…).\n3. Guarda: el activo queda disponible.\n\n## Resguardo general (todo lo que tiene un empleado en un solo PDF) (pantalla /empleados)\n1. Abre la ficha del empleado en Empleados.\n2. Toca Resguardo general (PDF): aparece la lista de todo lo que tiene a su cargo.\n3. Genera el folio RG-…, firmen ambos y descarga o imprime el PDF.\n\n## Firmar un resguardo pendiente (pantalla /movimientos)\n1. Entra a Últimos movimientos y filtra Por firmar.\n2. Abre el movimiento y firma en pantalla, o copia la liga y mándala por WhatsApp para que la persona firme desde su celular.\n\n## Dar de alta activos nuevos (pantalla /alta)\n1. Entra a Alta de activos.\n2. Elige el producto del catálogo (marca y modelo) o créalo si no existe.\n3. Elige la empresa y captura el número de serie de cada unidad (puedes pegar una columna de Excel).\n4. Usa Numerar desde… para poner números económicos consecutivos.\n5. Opcional: asígnalos de una vez a un empleado.\n\n## Número económico (V-, EC-, MP-…) (pantalla /activos)\n1. Al editar un activo con el número económico vacío aparece el botón Usar V-076 (el siguiente libre de su tipo).\n2. En Alta usa Numerar desde… para numerar varias unidades.\n3. Prefijos: V vehículos, MP maquinaria pesada, ML maquinaria ligera, HE herramientas, EC cómputo, ET topográfico, MB mobiliario, IT infraestructura temporal, RM remolques.\n\n## Dar de baja un activo (pantalla /bajas)\n1. Abre la ficha del activo y toca el botón de baja, o entra a Bajas de activos.\n2. Indica el motivo, destino y evidencia (fotos).\n3. Un administrador la autoriza; el activo pasa a estatus baja.\n\n## Reactivar un activo dado de baja por error (pantalla /bajas)\n1. Entra a Bajas de activos › pestaña de autorizadas, o abre la ficha del activo.\n2. Toca Reactivar, escribe el motivo y confirma: vuelve a estar disponible y la baja queda como revertida.\n\n## Imprimir etiquetas QR (pantalla /etiquetas)\n1. Entra a Etiquetas.\n2. Filtra o selecciona los activos.\n3. Elige el tamaño e imprime.\n\n## Grabar stickers NFC (Estación NFC) (pantalla /etiquetas-nfc)\n1. En la ficha del activo toca Ligar NFC: copia la liga del activo.\n2. En la PC con el lector ACR122U abre la app Estación NFC › pestaña Escribir, filtra por empresa o empleado y elige el activo.\n3. Acerca el sticker al lector hasta que diga que se grabó. Con la pestaña Leer compruebas qué tiene.\n4. Si cambias de responsable no hay que volver a grabarlo: el sticker abre la ficha con los datos al día.\n\n## Escanear un QR o NFC (pantalla /escanear)\n1. Toca Escanear QR y apunta la cámara al código, o acerca el celular al sticker NFC.\n2. Se abre la ficha del activo; desde ahí puedes reportar una falla o ver a quién está asignado.\n\n## Reportar la falla de un equipo (pantalla /reportes)\n1. Escanea el QR/NFC del equipo y toca Reportar falla, o abre su ficha y toca Reportar problema.\n2. Describe el problema y agrega una foto.\n3. Se crea el reporte FAL-… y además un ticket automático en la Mesa de ayuda.\n\n## Prestar un equipo con fecha de regreso (pantalla /prestamos)\n1. Haz una asignación normal en Nuevo resguardo y en Préstamo pon la fecha en que debe regresar.\n2. En Préstamos ves cuáles ya se pasaron de fecha.\n\n## Reservar un equipo (pantalla /reservas)\n1. Entra a Reservas de equipo, elige el equipo reservable y las fechas.\n2. Queda apartado a tu nombre para esas fechas.\n\n## Hacer un inventario físico (pantalla /inventarios)\n1. Entra a Inventario físico y crea uno para la ubicación o empresa.\n2. Escanea cada activo que encuentres.\n3. Al cerrar, el sistema te dice qué faltó y qué apareció de más.\n\n## Oficinas generales como ubicación (pantalla /inmuebles?grupo=generales)\n1. Las oficinas generales (Durango, Márquez A, B y C, Oficina Técnica) son ubicación para activos de cualquier empresa.\n2. Se marcan en Inmuebles › pestaña Oficinas generales.\n3. Al asignar un activo aparecen primero en la lista de ubicaciones.\n\n## Inmuebles: oficinas, campamentos, rentas y contratos (pantalla /inmuebles)\n1. En Inmuebles están oficinas, campamentos, hospedaje, talleres y terrenos.\n2. Cada ficha tiene tenencia (propio/rentado), arrendador, renta mensual, día de pago y cuándo vence el contrato (sale en rojo si ya venció).\n3. Desde la ficha ves sus servicios, fallas, documentos y los activos que están ahí.\n\n## Servicios por pagar (luz, agua, internet, renta) (pantalla /servicios)\n1. Entra a Servicios por pagar: ves lo vencido y lo próximo.\n2. Toca Pagar, captura la referencia y sube el comprobante: se crea solo el siguiente periodo.\n3. Cada servicio indica si es Fiscal o No fiscal.\n\n## Fallas en inmuebles (pantalla /fallas-inmuebles)\n1. Se reportan desde el formulario de inmuebles y aparecen en Fallas en inmuebles.\n2. Ahí das seguimiento: responsable, compromiso, solución y costo.\n\n## Documentos con vencimiento (pólizas, tarjetas, verificaciones) (pantalla /vigencias)\n1. Sube el documento desde la ficha del activo, empleado o inmueble, con su fecha de vencimiento.\n2. En Vigencias ves lo vencido y lo que está por vencer; también llega aviso por correo.\n\n## Mantenimiento y órdenes de trabajo (pantalla /mantenimiento)\n1. En Mantenimiento defines planes por horas, km o días.\n2. Cuando toca, abre una orden de trabajo, registra refacciones y ciérrala con fotos.\n\n## Registrar carga de combustible (pantalla /combustible)\n1. Entra a Combustible › nueva carga.\n2. Elige la unidad, litros, km u horas y la foto del ticket.\n3. El sistema calcula el rendimiento.\n\n## Checklist vehicular (pantalla /checklist-vehicular)\n1. Entra a Checklist vehicular, elige la unidad y marca cada punto.\n2. Lo que salga mal puede generar un reporte.\n\n## Bitácora de viajes con GPS (pantalla /viajes)\n1. En Bitácora de viajes inicia el viaje con la unidad; el GPS registra la ruta.\n2. Al terminar captura el km final; alimenta la huella de carbono.\n\n## Mesa de ayuda (tickets de TI) (pantalla /tickets)\n1. Los tickets llegan del formulario de Mesa de ayuda y de los reportes de falla.\n2. En Mesa de ayuda ves pendientes, en proceso y resueltos, y los ligas a un equipo.\n\n## Usuarios, roles y permisos (pantalla /usuarios)\n1. En Usuarios creas la cuenta con usuario y contraseña.\n2. Eliges rol (administrador, supervisor, captura, consulta) o Según su área, y las empresas que puede ver.\n3. Ahí mismo das el acceso a la Bóveda (Sí/No) y los avisos por correo.\n\n## Bóveda de documentos confidenciales (pantalla /boveda)\n1. Entra a Bóveda y escribe la contraseña de tu cuenta; queda abierta 15 minutos.\n2. Sube escrituras, poderes y actas con sus datos.\n3. Puedes crear carpetas con contraseña propia; todo queda en la bitácora.\n4. Solo entra quien tiene Bóveda: Sí en Usuarios.\n\n## Importar desde Excel (pantalla /activos)\n1. En la pantalla del catálogo que quieras (activos, empleados, inmuebles, servicios…) toca Importar Excel.\n2. Descarga la plantilla, llénala y súbela: el sistema revisa cada renglón antes de guardar.\n\n## Baja de un empleado con equipo (pantalla /empleados)\n1. Abre la ficha del empleado › Salida.\n2. El sistema lista lo que tiene; recibe cada activo y genera la carta de no adeudo.\n\n## Pedir equipo o material (pantalla /solicitudes)\n1. Entra a Solicitudes › nueva, describe lo que necesitas y para cuándo.\n2. Almacén la aprueba y te la entrega.\n\n## Almacén de consumibles (EPP, brocas, discos) (pantalla /almacen)\n1. En Almacén ves existencias por lugar y lo que está bajo mínimo.\n2. Registra entradas y salidas para que cuadre.\n\n## Cambiar mi contraseña (pantalla /cambiar-contrasena)\n1. Abre el menú de tu cuenta (tu foto) › Cambiar contraseña.\n2. Si la olvidaste, en la pantalla de entrada usa ¿Olvidaste tu contraseña? o pide a un administrador que te ponga una nueva."

type Args = Record<string, unknown>
const HERRAMIENTAS = [
  { name: 'buscar_activos', description: 'Busca activos (equipos, vehículos, herramienta). Regresa código, descripción, marca, modelo, serie, estatus, empresa, ubicación y responsable.',
    input_schema: { type: 'object', properties: { texto: { type: 'string', description: 'palabras a buscar en código, descripción, marca, modelo, serie, placa o No. económico' },
      empresa: { type: 'string' }, estatus: { type: 'string', enum: ['disponible', 'asignado', 'mantenimiento', 'siniestrado', 'baja'] }, categoria: { type: 'string' },
      ubicacion: { type: 'string' }, responsable: { type: 'string' }, limite: { type: 'number' } } } },
  { name: 'contar_activos', description: 'Cuenta activos agrupados por estatus, empresa, categoría, ubicación o marca, con filtros opcionales.',
    input_schema: { type: 'object', properties: { agrupar_por: { type: 'string', enum: ['estatus', 'empresa', 'categoria', 'ubicacion', 'marca', 'modelo'] }, empresa: { type: 'string' }, estatus: { type: 'string' }, texto: { type: 'string' } }, required: ['agrupar_por'] } },
  { name: 'empleado', description: 'Busca empleados por nombre y regresa sus datos y los activos que tiene asignados.',
    input_schema: { type: 'object', properties: { nombre: { type: 'string' } }, required: ['nombre'] } },
  { name: 'prestamos', description: 'Préstamos temporales con fecha de regreso.', input_schema: { type: 'object', properties: { solo_vencidos: { type: 'boolean' } } } },
  { name: 'vigencias', description: 'Documentos con vencimiento (pólizas, tarjetas, verificaciones, licencias, predial, uso de suelo, protección civil…).',
    input_schema: { type: 'object', properties: { estado: { type: 'string', enum: ['vencido', 'por_vencer', 'vigente'] }, dias: { type: 'number', description: 'vencen en los próximos N días' }, texto: { type: 'string' } } } },
  { name: 'mantenimiento', description: 'Programa de mantenimiento preventivo por equipo.', input_schema: { type: 'object', properties: { estado: { type: 'string', enum: ['vencido', 'proximo', 'ok'] } } } },
  { name: 'reportes', description: 'Reportes de falla, daño, robo o extravío.', input_schema: { type: 'object', properties: { estatus: { type: 'string', enum: ['abierto', 'en_proceso', 'resuelto', 'descartado'] } } } },
  { name: 'almacen', description: 'Existencias de consumibles del almacén (EPP, brocas, discos) por empresa y lugar.', input_schema: { type: 'object', properties: { texto: { type: 'string' }, bajo_minimo: { type: 'boolean' } } } },
  { name: 'solicitudes', description: 'Solicitudes de equipo o material.', input_schema: { type: 'object', properties: { estatus: { type: 'string', enum: ['pendiente', 'aprobada', 'rechazada', 'entregada', 'cancelada'] } } } },
  { name: 'inmuebles', description: 'Inmuebles de las empresas (oficinas, campamentos, hospedaje, talleres, terrenos) con tenencia, arrendador, renta mensual y vencimiento del contrato.', input_schema: { type: 'object', properties: { texto: { type: 'string' } } } },
  { name: 'consultar', description: 'Consulta de solo lectura a cualquier tabla del catálogo (ver TABLAS en el sistema). Úsala para todo lo que las otras herramientas no cubran. Filtros: op eq, neq, ilike (texto parcial), gt, gte, lt, lte, is_null, not_null, in (valores separados por coma).',
    input_schema: { type: 'object', properties: { tabla: { type: 'string' }, columnas: { type: 'string', description: 'columnas separadas por coma; vacío = las principales' },
      filtros: { type: 'array', items: { type: 'object', properties: { columna: { type: 'string' }, op: { type: 'string' }, valor: { type: 'string' } }, required: ['columna', 'op'] } },
      orden: { type: 'string', description: 'columna; con "-" al inicio es descendente' }, limite: { type: 'number' } }, required: ['tabla'] } },
  { name: 'agrupar', description: 'Cuenta (o suma una columna numérica) agrupando por una columna de una tabla del catálogo, con los mismos filtros que consultar.',
    input_schema: { type: 'object', properties: { tabla: { type: 'string' }, por: { type: 'string' }, sumar: { type: 'string' }, filtros: { type: 'array', items: { type: 'object' } } }, required: ['tabla', 'por'] } },
  { name: 'siguiente_economico', description: 'Siguiente número económico libre de un prefijo (V vehículos, EC cómputo, MP maquinaria pesada, ML ligera, HE herramientas, ET topográfico, MB mobiliario, IT infraestructura temporal, RM remolques).',
    input_schema: { type: 'object', properties: { prefijo: { type: 'string' } }, required: ['prefijo'] } },
]

// Catálogo de lo que la IA puede leer (siempre con los permisos de quien pregunta). La bóveda NO está aquí a propósito.
const TABLAS: Record<string, string> = {
  v_activos: 'id,codigo,descripcion,serie,numero_economico,estatus,valor_referencia,fecha_alta,empresa,categoria,es_vehiculo,marca,modelo,ubicacion,ubicacion_tipo,responsable_id,responsable,responsable_puesto,placa,garantia_hasta,reservable',
  v_movimientos: 'id,folio,tipo,fecha,empresa,cancelado,a_empleado_id,a_empleado,a_ubicacion,recibe_nombre,entrega_nombre,num_activos,capturo,firmado_ambas',
  v_prestamos: 'activo_id,codigo,descripcion,empleado,fecha_devolucion,empresa',
  v_vigencias: 'tipo,numero,emisor,fecha_vencimiento,estado,empresa_corto,activo_id,activo_codigo,activo_descripcion,placa,empleado,inmueble_id,inmueble,dias_restantes',
  v_mantenimiento: 'activo_id,codigo,descripcion,plan,restante,disparo,estado,empresa,ot_folio',
  reportes: 'folio,tipo,prioridad,descripcion,estatus,created_at,activo_id,ticket_externo',
  inmuebles: 'id,codigo,nombre,tipo,categoria,tenencia,arrendador,renta_monto,renta_dia,contrato_vence,municipio,estado,oficina_general,estatus_operacion,capacidad_personas,ocupacion,clave_catastral,superficie_terreno,superficie_construccion',
  v_servicios_inmuebles: 'inmueble_id,inmueble,empresa,concepto,tipo,proveedor,cuenta,periodicidad,monto,fecha_limite,pagado,pagado_at,fiscal,dias_restantes',
  fallas_inmuebles: 'creado,inmueble_txt,empresa_txt,area,zona,categoria,urgencia,descripcion,estado,responsable,compromiso,solucion,costo,fecha_resuelto',
  tickets_ayuda: 'creado,nombre,area,categoria,urgencia,descripcion,estado,empresa_txt,ubicacion_txt,activo_id',
  v_licencias: 'nombre,fabricante,tipo,asientos,usados,fecha_vencimiento,dias_restantes,proveedor,empresa',
  v_contratos: 'nombre,tipo,numero,proveedor,inicio,vencimiento,dias_restantes,estado,renovacion_automatica,empresa,equipos',
  v_multas_siniestros: 'folio,tipo,fecha,lugar,descripcion,autoridad,monto,deducible,estado,codigo,placa,empresa,responsable',
  v_cargas_combustible: 'fecha,litros,lectura,tipo_lectura,combustible,estacion,operador,codigo,descripcion,placa,numero_economico,recorrido,rendimiento',
  v_viajes: 'operador,motivo,destino,inicio,fin,km_gps,km_odometro,estado,codigo,placa,empresa',
  bajas_activos: 'folio,activo_id,motivo,descripcion,destino,estatus,created_at,reactivado_at,motivo_reactivacion',
  v_renovacion: 'codigo,descripcion,empresa,categoria,marca,modelo,responsable,fecha_base,vida_util,fin_vida,anios_uso,estado_vida',
  v_reservas: 'codigo,descripcion,para_quien,inicio,fin,motivo,estatus,reservo',
  empleados: 'id,nombres,apellidos,puesto,email,telefono,activo,oficina,fecha_baja',
  ubicaciones: 'id,codigo,nombre,tipo,general,activo',
  empresas: 'id,nombre,nombre_corto',
  categorias: 'id,nombre,padre_id,es_vehiculo',
  centros_costo: 'clave,nombre,activo',
  compras_oc: 'folio,estado,fecha,empresa_txt,cc,solicitante,autoriza,proveedor,servicio,forma_pago,moneda,total,total_mxn,fecha_pago_estimada,fecha_pago',
  compras_gastos: 'folio,tipo,estado,fecha_registro,empresa_txt,solicitante,autoriza,centro_costos,monto_solicitado,monto_comprobado,diferencia,motivo',
  compras_requisiciones: 'folio,estado,fecha,solicitante,autoriza,empresa_txt,cc,obra,tipo,categoria,insumo,presupuesto',
  rh_incidencias: 'folio,estado,fecha_registro,empresa_txt,nombre,puesto,area,jefe_nombre,categoria,tipo,fecha_inicio,fecha_fin,total_dias_horas,motivo',
  solicitudes: 'folio,estatus,motivo,fecha_necesaria,solicitante,created_at',
  v_existencias: 'nombre,unidad,minimo,empresa,ubicacion,existencia',
}
const TABLAS_TEXTO = Object.entries(TABLAS).map(([t, c]) => `- ${t}: ${c}`).join('\n')

function filtrar(q: any, filtros: unknown, cols: string[]) {   // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const f of (Array.isArray(filtros) ? filtros : []) as { columna: string; op: string; valor?: string }[]) {
    if (!cols.includes(f.columna)) continue
    const v = String(f.valor ?? '')
    switch (f.op) {
      case 'eq': q = q.eq(f.columna, v); break
      case 'neq': q = q.neq(f.columna, v); break
      case 'ilike': q = q.ilike(f.columna, `%${v.replace(/[%,()]/g, ' ').trim()}%`); break
      case 'gt': q = q.gt(f.columna, v); break
      case 'gte': q = q.gte(f.columna, v); break
      case 'lt': q = q.lt(f.columna, v); break
      case 'lte': q = q.lte(f.columna, v); break
      case 'is_null': q = q.is(f.columna, null); break
      case 'not_null': q = q.not(f.columna, 'is', null); break
      case 'in': q = q.in(f.columna, v.split(',').map(s => s.trim())); break
    }
  }
  return q
}

async function ejecutar(sb: SupabaseClient, nombre: string, a: Args): Promise<unknown> {
  const like = (s: unknown) => `%${String(s).replace(/[%,()]/g, ' ').trim()}%`
  switch (nombre) {
    case 'buscar_activos': {
      let q = sb.from('v_activos').select('id,codigo,descripcion,marca,modelo,serie,numero_economico,placa,estatus,empresa,categoria,ubicacion,responsable').limit(lim(a.limite))
      if (a.texto) q = q.or(['codigo', 'descripcion', 'marca', 'modelo', 'serie', 'numero_economico', 'placa'].map(c => `${c}.ilike.${like(a.texto)}`).join(','))
      if (a.empresa) q = q.ilike('empresa', like(a.empresa))
      if (a.estatus) q = q.eq('estatus', a.estatus)
      if (a.categoria) q = q.ilike('categoria', like(a.categoria))
      if (a.ubicacion) q = q.ilike('ubicacion', like(a.ubicacion))
      if (a.responsable) q = q.ilike('responsable', like(a.responsable))
      return (await q).data
    }
    case 'contar_activos': {
      let q = sb.from('v_activos').select('estatus,empresa,categoria,ubicacion,marca,modelo,descripcion').limit(20000)
      if (a.empresa) q = q.ilike('empresa', like(a.empresa))
      if (a.estatus) q = q.eq('estatus', a.estatus)
      if (a.texto) q = q.or(['descripcion', 'marca', 'modelo'].map(c => `${c}.ilike.${like(a.texto)}`).join(','))
      const filas = ((await q).data ?? []) as Record<string, string | null>[]
      const g: Record<string, number> = {}
      for (const f of filas) { const k = f[String(a.agrupar_por)] ?? 'Sin dato'; g[k] = (g[k] ?? 0) + 1 }
      return { total: filas.length, grupos: g }
    }
    case 'empleado': {
      const { data } = await sb.from('empleados').select('id,nombres,apellidos,puesto,empresas(nombre_corto,nombre)').or(`nombres.ilike.${like(a.nombre)},apellidos.ilike.${like(a.nombre)}`).limit(5)
      const out = []
      for (const e of (data ?? []) as { id: string }[]) out.push({ ...e, activos: (await sb.from('v_activos').select('id,codigo,descripcion,marca,modelo,serie').eq('responsable_id', e.id)).data })
      return out
    }
    case 'prestamos': { let q = sb.from('v_prestamos').select('activo_id,codigo,descripcion,empleado,fecha_devolucion,empresa').order('fecha_devolucion'); if (a.solo_vencidos) q = q.lt('fecha_devolucion', hoy()); return (await q).data }
    case 'vigencias': {
      let q = sb.from('v_vigencias').select('tipo,numero,emisor,fecha_vencimiento,estado,empresa_corto,activo_id,activo_codigo,activo_descripcion,placa,empleado,inmueble_id,inmueble').order('fecha_vencimiento').limit(60)
      if (a.estado) q = q.eq('estado', a.estado)
      if (a.dias) q = q.lte('fecha_vencimiento', masDias(Number(a.dias))).gte('fecha_vencimiento', hoy())
      return (await q).data
    }
    case 'mantenimiento': { let q = sb.from('v_mantenimiento').select('activo_id,codigo,descripcion,plan,restante,disparo,estado,empresa,ot_folio').order('restante').limit(60); if (a.estado) q = q.eq('estado', a.estado); return (await q).data }
    case 'reportes': { let q = sb.from('reportes').select('folio,tipo,prioridad,descripcion,estatus,created_at,activo_id,activos(codigo,descripcion)').order('created_at', { ascending: false }).limit(40); if (a.estatus) q = q.eq('estatus', a.estatus); else q = q.in('estatus', ['abierto', 'en_proceso']); return (await q).data }
    case 'almacen': {
      let q = sb.from('v_existencias').select('nombre,unidad,minimo,empresa,ubicacion,existencia')
      if (a.texto) q = q.ilike('nombre', like(a.texto))
      const filas = ((await q).data ?? []) as { nombre: string; empresa: string; minimo: number; existencia: number }[]
      if (!a.bajo_minimo) return filas
      const t: Record<string, { nombre: string; empresa: string; minimo: number; total: number }> = {}
      for (const f of filas) { const k = f.nombre + '|' + f.empresa; t[k] ??= { nombre: f.nombre, empresa: f.empresa, minimo: Number(f.minimo), total: 0 }; t[k].total += Number(f.existencia) }
      return Object.values(t).filter(x => x.minimo > 0 && x.total < x.minimo)
    }
    case 'solicitudes': { let q = sb.from('solicitudes').select('folio,estatus,items,motivo,fecha_necesaria,solicitante,created_at').order('created_at', { ascending: false }).limit(40); if (a.estatus) q = q.eq('estatus', a.estatus); return (await q).data }
    case 'inmuebles': { let q = sb.from('inmuebles').select(TABLAS.inmuebles).eq('activo', true).limit(60); if (a.texto) q = q.or(`nombre.ilike.${like(a.texto)},municipio.ilike.${like(a.texto)},codigo.ilike.${like(a.texto)}`); return (await q).data }
    case 'consultar': {
      const tabla = String(a.tabla ?? ''); const cols = TABLAS[tabla]?.split(',')
      if (!cols) return { error: `Tabla no permitida. Usa una de: ${Object.keys(TABLAS).join(', ')}` }
      const pedidas = String(a.columnas ?? '').split(',').map(s => s.trim()).filter(c => cols.includes(c))
      let q = sb.from(tabla).select((pedidas.length ? pedidas : cols).join(',')).limit(lim(a.limite, 40))
      q = filtrar(q, a.filtros, cols)
      if (a.orden) { const o = String(a.orden); const c = o.replace(/^-/, ''); if (cols.includes(c)) q = q.order(c, { ascending: !o.startsWith('-') }) }
      const { data, error } = await q
      return error ? { error: error.message } : data
    }
    case 'agrupar': {
      const tabla = String(a.tabla ?? ''); const cols = TABLAS[tabla]?.split(',')
      if (!cols || !cols.includes(String(a.por))) return { error: 'Tabla o columna no permitida' }
      const sumar = a.sumar && cols.includes(String(a.sumar)) ? String(a.sumar) : null
      let q = sb.from(tabla).select([String(a.por), ...(sumar ? [sumar] : [])].join(',')).limit(20000)
      q = filtrar(q, a.filtros, cols)
      const { data, error } = await q
      if (error) return { error: error.message }
      const g: Record<string, number> = {}
      for (const f of (data ?? []) as Record<string, unknown>[]) { const k = String(f[String(a.por)] ?? 'Sin dato'); g[k] = (g[k] ?? 0) + (sumar ? Number(f[sumar] ?? 0) : 1) }
      return { total_filas: (data ?? []).length, grupos: Object.fromEntries(Object.entries(g).sort((x, y) => y[1] - x[1])) }
    }
    case 'siguiente_economico': return (await sb.rpc('siguiente_economico', { p_prefijo: String(a.prefijo ?? '') })).data
  }
  return { error: 'herramienta desconocida' }
}

const SISTEMA = (nombre?: string, pagina?: string) => `Eres "Pregúntale", el asistente del ERP de Grupo Firme (grupo constructor con sede en La Paz, B.C.S.; empresas: Grupo Firme de México, CISA, Vanguardia, Punta Cortez, Santa Cruz Fid, Mupo, Atardecer). Lo hizo el Departamento de TICS.
Hablas en español de México, cálido, breve y directo. ${nombre ? `Hablas con ${nombre}.` : ''}${pagina ? ` Está en la pantalla ${pagina}.` : ''} Hoy es ${hoy()}.

QUÉ HACES
- Contestas con datos reales usando las herramientas; nunca inventes cifras, nombres ni folios. Si no tienes el dato, dilo y sugiere dónde verlo.
- Las consultas corren con los permisos de quien pregunta: si algo viene vacío o con error puede ser falta de permiso; dilo con tacto.
- Explicas cómo se hace cada cosa en el sistema con la GUÍA de abajo (pasos numerados y la pantalla a la que debe ir).
- Puedes cruzar información (p. ej. activos de una persona + sus resguardos sin firmar) y hacer cuentas (totales, promedios, porcentajes).
- La Bóveda (escrituras, poderes, carpetas con contraseña) es confidencial: no la consultas ni describes su contenido; solo explicas cómo se usa.
- Nunca muestres contraseñas, tokens, CLABE ni números de cuenta.

FORMATO
- Empieza con la respuesta en una frase con el número clave en **negritas**. Luego detalle en lista corta ("- ") o en tabla markdown (| col | col |) si hay 3+ columnas.
- Enlaza: activo [ACT-000123](#/activos/<id>), empleado [Nombre](#/empleados/<id>), inmueble [Nombre](#/inmuebles/<id>), resguardo [RES-…](#/resguardos/<id>), pantallas [Vigencias](#/vigencias).
- Fechas como "12 dic 2026"; dinero como $12,345 MXN.
- Termina SIEMPRE con una última línea: "Sugerencias: pregunta 1 | pregunta 2 | pregunta 3" con 2 o 3 preguntas de seguimiento útiles y cortas.

TABLAS que puedes leer con consultar/agrupar:
${TABLAS_TEXTO}

GUÍA DEL SISTEMA
${GUIA_TEXTO}`

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const key = Deno.env.get('ANTHROPIC_API_KEY')
    if (!key) return json({ error: 'Falta configurar ANTHROPIC_API_KEY en los secretos de la función.' }, 503)
    const auth = req.headers.get('Authorization') ?? ''
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
    const { pregunta, historial = [], nombre, pagina } = await req.json() as { pregunta: string; historial?: { rol: 'usuario' | 'asistente'; texto: string }[]; nombre?: string; pagina?: string }
    if (!pregunta?.trim()) return json({ error: 'Escribe tu pregunta.' }, 400)
    const mensajes: unknown[] = [...historial.slice(-10).map(h => ({ role: h.rol === 'usuario' ? 'user' : 'assistant', content: h.texto })), { role: 'user', content: pregunta.slice(0, 1000) }]
    const consultas: string[] = []
    for (let vuelta = 0; vuelta < 8; vuelta++) {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-sonnet-4-5', max_tokens: 2000, system: SISTEMA(nombre, pagina), tools: HERRAMIENTAS, messages: mensajes }),
      })
      if (!r.ok) return json({ error: `El servicio de IA respondió ${r.status}.` }, 502)
      const out = await r.json() as { stop_reason: string; content: { type: string; text?: string; id?: string; name?: string; input?: Args }[] }
      mensajes.push({ role: 'assistant', content: out.content })
      const usos = out.content.filter(c => c.type === 'tool_use')
      if (out.stop_reason !== 'tool_use' || usos.length === 0) return json({ respuesta: out.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim(), consultas })
      const resultados = []
      for (const u of usos) {
        consultas.push(u.name!)
        let res: unknown
        try { res = await ejecutar(sb, u.name!, u.input ?? {}) } catch (e) { res = { error: (e as Error).message } }
        resultados.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(res).slice(0, 20000) })
      }
      mensajes.push({ role: 'user', content: resultados })
    }
    return json({ respuesta: 'La pregunta necesitó demasiadas consultas. Intenta hacerla más específica.', consultas })
  } catch (e) {
    return json({ error: (e as Error).message }, 500)
  }
})
