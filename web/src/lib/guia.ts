/** Guía del sistema: cómo se hace cada cosa. La usa el asistente "Pregúntale" para contestar "¿cómo…?".
 *  También va dentro de la IA (función preguntar) para que conozca el sistema. */

export type Tema = { id: string; titulo: string; claves: string[]; pasos: string[]; ruta: string; boton: string; relacionadas?: string[] }

export const GUIA: Tema[] = [
  { id: 'asignar', titulo: 'Asignar un activo a un empleado', claves: ['asignar', 'asigno', 'entregar equipo', 'dar equipo', 'resguardo nuevo', 'cargar a', 'cargarle'],
    pasos: ['Entra a **Resguardos** › **Nuevo resguardo** (o desde la ficha del empleado toca **Asignar activos**).', 'Elige la empresa, el tipo **Asignación**, el empleado que recibe y la ubicación física (puede ser una oficina general aunque sea de otra empresa).', 'Agrega los activos por código, escaneando el QR o buscándolos.', 'Guarda: se genera el folio RES-… y queda pendiente de firma.', 'Firma en pantalla quien entrega y quien recibe, o manda la liga para que firme desde su celular.'],
    ruta: '/resguardos/nuevo', boton: 'Nuevo resguardo', relacionadas: ['¿Cómo transfiero un activo a otra persona?', '¿Cómo hago un resguardo general?'] },
  { id: 'transferir', titulo: 'Transferir un activo de un empleado a otro', claves: ['transferir', 'traspasar', 'cambiar de empleado', 'pasar a otro', 'cambio de responsable', 'reasignar'],
    pasos: ['Entra a **Resguardos** › **Nuevo resguardo** y elige el tipo **Traspaso**.', 'Elige al nuevo responsable y agrega los activos: el sistema sabe quién los tenía.', 'Guarda y recaben las firmas. El sticker NFC/QR no se vuelve a grabar: siempre muestra lo que dice el sistema.'],
    ruta: '/resguardos/nuevo', boton: 'Hacer traspaso', relacionadas: ['¿Cómo devuelvo un activo al almacén?'] },
  { id: 'devolver', titulo: 'Devolver un activo (que regrese al almacén)', claves: ['devolver', 'devolucion', 'regresar al almacen', 'quitarle', 'recibir equipo'],
    pasos: ['En **Resguardos** › **Nuevo resguardo** elige **Devolución**.', 'Agrega los activos que regresan y la ubicación a la que llegan (almacén, oficina…).', 'Guarda: el activo queda **disponible**.'],
    ruta: '/resguardos/nuevo', boton: 'Registrar devolución' },
  { id: 'resguardo_general', titulo: 'Resguardo general (todo lo que tiene un empleado en un solo PDF)', claves: ['resguardo general', 'kit', 'todo junto', 'firmar todo', 'pdf general', 'lista de activos del empleado'],
    pasos: ['Abre la ficha del empleado en **Empleados**.', 'Toca **Resguardo general (PDF)**: aparece la lista de todo lo que tiene a su cargo.', 'Genera el folio RG-…, firmen ambos y descarga o imprime el PDF.'],
    ruta: '/empleados', boton: 'Ir a Empleados' },
  { id: 'firmar', titulo: 'Firmar un resguardo pendiente', claves: ['firmar', 'firma', 'pendiente de firma', 'por firmar', 'liga de firma'],
    pasos: ['Entra a **Últimos movimientos** y filtra **Por firmar**.', 'Abre el movimiento y firma en pantalla, o copia la liga y mándala por WhatsApp para que la persona firme desde su celular.'],
    ruta: '/movimientos', boton: 'Ver por firmar' },
  { id: 'alta', titulo: 'Dar de alta activos nuevos', claves: ['alta', 'dar de alta', 'registrar activo', 'nuevo activo', 'agregar activo', 'capturar equipo', 'compre'],
    pasos: ['Entra a **Alta de activos**.', 'Elige el producto del catálogo (marca y modelo) o créalo si no existe.', 'Elige la empresa y captura el número de serie de cada unidad (puedes pegar una columna de Excel).', 'Usa **Numerar desde…** para poner números económicos consecutivos.', 'Opcional: asígnalos de una vez a un empleado.'],
    ruta: '/alta', boton: 'Ir a Alta', relacionadas: ['¿Qué número económico sigue para vehículos?'] },
  { id: 'economico', titulo: 'Número económico (V-, EC-, MP-…)', claves: ['numero economico', 'economico', 'prefijo', 'consecutivo'],
    pasos: ['Al editar un activo con el número económico vacío aparece el botón **Usar V-076** (el siguiente libre de su tipo).', 'En **Alta** usa **Numerar desde…** para numerar varias unidades.', 'Prefijos: V vehículos, MP maquinaria pesada, ML maquinaria ligera, HE herramientas, EC cómputo, ET topográfico, MB mobiliario, IT infraestructura temporal, RM remolques.'],
    ruta: '/activos', boton: 'Ir a Activos' },
  { id: 'baja', titulo: 'Dar de baja un activo', claves: ['baja', 'dar de baja', 'desechar', 'chatarra', 'se perdio', 'robo'],
    pasos: ['Abre la ficha del activo y toca el botón de baja, o entra a **Bajas de activos**.', 'Indica el motivo, destino y evidencia (fotos).', 'Un administrador la autoriza; el activo pasa a estatus **baja**.'],
    ruta: '/bajas', boton: 'Ir a Bajas', relacionadas: ['¿Cómo reactivo un activo dado de baja?'] },
  { id: 'reactivar', titulo: 'Reactivar un activo dado de baja por error', claves: ['reactivar', 'recuperar activo', 'baja por error', 'regresar de baja'],
    pasos: ['Entra a **Bajas de activos** › pestaña de autorizadas, o abre la ficha del activo.', 'Toca **Reactivar**, escribe el motivo y confirma: vuelve a estar disponible y la baja queda como **revertida**.'],
    ruta: '/bajas', boton: 'Ir a Bajas' },
  { id: 'etiquetas', titulo: 'Imprimir etiquetas QR', claves: ['etiqueta', 'imprimir qr', 'sticker qr', 'codigo qr', 'imprimir etiquetas'],
    pasos: ['Entra a **Etiquetas**.', 'Filtra o selecciona los activos.', 'Elige el tamaño e imprime.'],
    ruta: '/etiquetas', boton: 'Ir a Etiquetas' },
  { id: 'nfc', titulo: 'Grabar stickers NFC (Estación NFC)', claves: ['nfc', 'rfid', 'sticker nfc', 'ligar nfc', 'estacion nfc', 'lector', 'acr122'],
    pasos: ['En la ficha del activo toca **Ligar NFC**: copia la liga del activo.', 'En la PC con el lector ACR122U abre la app **Estación NFC** › pestaña **Escribir**, filtra por empresa o empleado y elige el activo.', 'Acerca el sticker al lector hasta que diga que se grabó. Con la pestaña **Leer** compruebas qué tiene.', 'Si cambias de responsable no hay que volver a grabarlo: el sticker abre la ficha con los datos al día.'],
    ruta: '/etiquetas-nfc', boton: 'Ir a Etiquetas NFC' },
  { id: 'escanear', titulo: 'Escanear un QR o NFC', claves: ['escanear', 'leer qr', 'camara', 'scan'],
    pasos: ['Toca **Escanear QR** y apunta la cámara al código, o acerca el celular al sticker NFC.', 'Se abre la ficha del activo; desde ahí puedes reportar una falla o ver a quién está asignado.'],
    ruta: '/escanear', boton: 'Escanear' },
  { id: 'falla', titulo: 'Reportar la falla de un equipo', claves: ['reportar falla', 'falla', 'descompuesto', 'no funciona', 'se daño', 'averia'],
    pasos: ['Escanea el QR/NFC del equipo y toca **Reportar falla**, o abre su ficha y toca **Reportar problema**.', 'Describe el problema y agrega una foto.', 'Se crea el reporte FAL-… y además un ticket automático en la **Mesa de ayuda**.'],
    ruta: '/reportes', boton: 'Ver reportes' },
  { id: 'prestamo', titulo: 'Prestar un equipo con fecha de regreso', claves: ['prestamo', 'prestar', 'fecha de regreso', 'temporal'],
    pasos: ['Haz una asignación normal en **Nuevo resguardo** y en **Préstamo** pon la fecha en que debe regresar.', 'En **Préstamos** ves cuáles ya se pasaron de fecha.'],
    ruta: '/prestamos', boton: 'Ver préstamos' },
  { id: 'reservas', titulo: 'Reservar un equipo', claves: ['reservar', 'reserva', 'apartar equipo'],
    pasos: ['Entra a **Reservas de equipo**, elige el equipo reservable y las fechas.', 'Queda apartado a tu nombre para esas fechas.'],
    ruta: '/reservas', boton: 'Ir a Reservas' },
  { id: 'inventario', titulo: 'Hacer un inventario físico', claves: ['inventario fisico', 'levantar inventario', 'conteo', 'auditoria', 'inventario'],
    pasos: ['Entra a **Inventario físico** y crea uno para la ubicación o empresa.', 'Escanea cada activo que encuentres.', 'Al cerrar, el sistema te dice qué faltó y qué apareció de más.'],
    ruta: '/inventarios', boton: 'Ir a Inventario' },
  { id: 'oficinas_generales', titulo: 'Oficinas generales como ubicación', claves: ['oficina general', 'oficinas generales', 'ubicacion fisica', 'durango', 'marquez', 'oficina tecnica'],
    pasos: ['Las oficinas generales (Durango, Márquez A, B y C, Oficina Técnica) son ubicación para activos de **cualquier** empresa.', 'Se marcan en **Inmuebles** › pestaña **Oficinas generales**.', 'Al asignar un activo aparecen primero en la lista de ubicaciones.'],
    ruta: '/inmuebles?grupo=generales', boton: 'Ver oficinas generales' },
  { id: 'inmuebles', titulo: 'Inmuebles: oficinas, campamentos, rentas y contratos', claves: ['inmueble', 'campamento', 'renta', 'arrendador', 'contrato de renta', 'tenencia', 'predio'],
    pasos: ['En **Inmuebles** están oficinas, campamentos, hospedaje, talleres y terrenos.', 'Cada ficha tiene tenencia (propio/rentado), arrendador, renta mensual, día de pago y cuándo vence el contrato (sale en rojo si ya venció).', 'Desde la ficha ves sus servicios, fallas, documentos y los activos que están ahí.'],
    ruta: '/inmuebles', boton: 'Ir a Inmuebles' },
  { id: 'servicios', titulo: 'Servicios por pagar (luz, agua, internet, renta)', claves: ['servicio', 'pagar luz', 'cfe', 'agua', 'internet', 'telmex', 'recibo', 'registrar pago', 'fiscal'],
    pasos: ['Entra a **Servicios por pagar**: ves lo vencido y lo próximo.', 'Toca **Pagar**, captura la referencia y sube el comprobante: se crea solo el siguiente periodo.', 'Cada servicio indica si es **Fiscal** o **No fiscal**.'],
    ruta: '/servicios', boton: 'Ir a Servicios' },
  { id: 'fallas_inmuebles', titulo: 'Fallas en inmuebles', claves: ['falla inmueble', 'fallas en inmuebles', 'gotera', 'fuga', 'plomeria', 'electrica', 'aire acondicionado'],
    pasos: ['Se reportan desde el formulario de inmuebles y aparecen en **Fallas en inmuebles**.', 'Ahí das seguimiento: responsable, compromiso, solución y costo.'],
    ruta: '/fallas-inmuebles', boton: 'Ver fallas' },
  { id: 'vigencias', titulo: 'Documentos con vencimiento (pólizas, tarjetas, verificaciones)', claves: ['vigencia', 'poliza', 'tarjeta de circulacion', 'verificacion', 'documento', 'vence', 'licencia de manejo'],
    pasos: ['Sube el documento desde la ficha del activo, empleado o inmueble, con su fecha de vencimiento.', 'En **Vigencias** ves lo vencido y lo que está por vencer; también llega aviso por correo.'],
    ruta: '/vigencias', boton: 'Ir a Vigencias' },
  { id: 'mantenimiento', titulo: 'Mantenimiento y órdenes de trabajo', claves: ['mantenimiento', 'orden de trabajo', 'ot', 'preventivo', 'servicio de motor', 'afinacion'],
    pasos: ['En **Mantenimiento** defines planes por horas, km o días.', 'Cuando toca, abre una **orden de trabajo**, registra refacciones y ciérrala con fotos.'],
    ruta: '/mantenimiento', boton: 'Ir a Mantenimiento' },
  { id: 'combustible', titulo: 'Registrar carga de combustible', claves: ['combustible', 'gasolina', 'diesel', 'carga', 'litros', 'rendimiento'],
    pasos: ['Entra a **Combustible** › nueva carga.', 'Elige la unidad, litros, km u horas y la foto del ticket.', 'El sistema calcula el rendimiento.'],
    ruta: '/combustible', boton: 'Ir a Combustible' },
  { id: 'checklist', titulo: 'Checklist vehicular', claves: ['checklist', 'revision del vehiculo', 'inspeccion'],
    pasos: ['Entra a **Checklist vehicular**, elige la unidad y marca cada punto.', 'Lo que salga mal puede generar un reporte.'],
    ruta: '/checklist-vehicular', boton: 'Ir a Checklist' },
  { id: 'viajes', titulo: 'Bitácora de viajes con GPS', claves: ['viaje', 'gps', 'bitacora de viaje', 'ruta', 'kilometros recorridos'],
    pasos: ['En **Bitácora de viajes** inicia el viaje con la unidad; el GPS registra la ruta.', 'Al terminar captura el km final; alimenta la huella de carbono.'],
    ruta: '/viajes', boton: 'Ir a Viajes' },
  { id: 'tickets', titulo: 'Mesa de ayuda (tickets de TI)', claves: ['ticket', 'mesa de ayuda', 'soporte', 'sistemas', 'computadora no prende', 'impresora'],
    pasos: ['Los tickets llegan del formulario de Mesa de ayuda y de los reportes de falla.', 'En **Mesa de ayuda** ves pendientes, en proceso y resueltos, y los ligas a un equipo.'],
    ruta: '/tickets', boton: 'Ir a Mesa de ayuda' },
  { id: 'usuarios', titulo: 'Usuarios, roles y permisos', claves: ['usuario', 'permiso', 'rol', 'acceso', 'crear cuenta', 'segun su area', 'contraseña de alguien'],
    pasos: ['En **Usuarios** creas la cuenta con usuario y contraseña.', 'Eliges rol (administrador, supervisor, captura, consulta) o **Según su área**, y las empresas que puede ver.', 'Ahí mismo das el acceso a la **Bóveda** (Sí/No) y los avisos por correo.'],
    ruta: '/usuarios', boton: 'Ir a Usuarios' },
  { id: 'boveda', titulo: 'Bóveda de documentos confidenciales', claves: ['boveda', 'escritura', 'poder', 'acta constitutiva', 'confidencial', 'carpeta con contraseña'],
    pasos: ['Entra a **Bóveda** y escribe la contraseña de tu cuenta; queda abierta 15 minutos.', 'Sube escrituras, poderes y actas con sus datos.', 'Puedes crear **carpetas con contraseña** propia; todo queda en la bitácora.', 'Solo entra quien tiene **Bóveda: Sí** en Usuarios.'],
    ruta: '/boveda', boton: 'Ir a la Bóveda' },
  { id: 'importar', titulo: 'Importar desde Excel', claves: ['importar', 'excel', 'carga masiva', 'plantilla'],
    pasos: ['En la pantalla del catálogo que quieras (activos, empleados, inmuebles, servicios…) toca **Importar Excel**.', 'Descarga la plantilla, llénala y súbela: el sistema revisa cada renglón antes de guardar.'],
    ruta: '/activos', boton: 'Ir a Activos' },
  { id: 'salida', titulo: 'Baja de un empleado con equipo', claves: ['salida', 'renuncia', 'baja de empleado', 'se va', 'finiquito', 'no adeudo'],
    pasos: ['Abre la ficha del empleado › **Salida**.', 'El sistema lista lo que tiene; recibe cada activo y genera la carta de no adeudo.'],
    ruta: '/empleados', boton: 'Ir a Empleados' },
  { id: 'solicitudes', titulo: 'Pedir equipo o material', claves: ['solicitar', 'pedir', 'solicitud', 'necesito un', 'requiero'],
    pasos: ['Entra a **Solicitudes** › nueva, describe lo que necesitas y para cuándo.', 'Almacén la aprueba y te la entrega.'],
    ruta: '/solicitudes', boton: 'Ir a Solicitudes' },
  { id: 'almacen', titulo: 'Almacén de consumibles (EPP, brocas, discos)', claves: ['almacen', 'consumible', 'epp', 'existencia', 'minimo', 'surtir'],
    pasos: ['En **Almacén** ves existencias por lugar y lo que está bajo mínimo.', 'Registra entradas y salidas para que cuadre.'],
    ruta: '/almacen', boton: 'Ir a Almacén' },
  { id: 'contrasena', titulo: 'Cambiar mi contraseña', claves: ['cambiar contraseña', 'olvide mi contraseña', 'mi contraseña', 'password'],
    pasos: ['Abre el menú de tu cuenta (tu foto) › **Cambiar contraseña**.', 'Si la olvidaste, en la pantalla de entrada usa **¿Olvidaste tu contraseña?** o pide a un administrador que te ponga una nueva.'],
    ruta: '/cambiar-contrasena', boton: 'Cambiar contraseña' },
]

const VACIAS = new Set('que como cual cuales donde cuando quien quienes los las del una uno unos unas para por con sin hay esta estan son mis tus sus esto eso ese esa nos les muy mas tiene tengo puedo puede hace hacer'.split(' '))
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¿?¡!.,;:]/g, ' ').replace(/\s+/g, ' ').trim()

/** Puntos de parecido entre una pregunta y una lista de frases o palabras clave ("transfiero" encuentra "transferir"). */
export function puntuar(pregunta: string, claves: string[]): number {
  const p = ' ' + norm(pregunta) + ' '
  const palabras = p.split(/\s+/).filter(w => w.length > 2)
  const raiz = (w: string) => w.length <= 4 ? w : w.length >= 7 ? w.slice(0, Math.min(6, w.length - 2)) : w.slice(0, 4)
  const tiene = (w: string) => w.length <= 3 ? palabras.includes(w) : palabras.some(q => q.startsWith(raiz(w)) || (w.startsWith(raiz(q)) && q.length > 4))
  let pts = 0
  for (const c of claves) {
    const n = norm(c); if (!n) continue
    const ws = n.split(/\s+/).filter(w => w.length > 2 && !VACIAS.has(w))
    if (p.trim() === n) { pts += 10; continue }                       // la misma pregunta
    if (p.includes(' ' + n + ' ')) { pts += ws.length > 1 ? 3 : 2; continue }
    if (!ws.length) continue
    const ok = ws.filter(tiene).length, prop = ok / ws.length
    if (prop === 1) pts += ws.length > 2 ? 3 : ws.length > 1 ? 2 : 1
    else if (ok >= 2 && prop >= 0.6) pts += prop >= 0.8 ? 2 : 1          // casi todas las palabras
  }
  return pts
}

/** El tema de la guía que mejor contesta la pregunta (o null). */
export function buscarTema(pregunta: string, puede: (ruta: string) => boolean = () => true): { tema: Tema; puntos: number } | null {
  let mejor: { tema: Tema; puntos: number } | null = null
  for (const t of GUIA) {
    if (!puede(t.ruta)) continue
    const pts = puntuar(pregunta, [...t.claves, t.titulo])
    if (pts && (!mejor || pts > mejor.puntos)) mejor = { tema: t, puntos: pts }
  }
  return mejor
}

/** Texto plano de toda la guía, para la IA. */
export const GUIA_TEXTO = GUIA.map(t => `## ${t.titulo} (pantalla ${t.ruta})\n${t.pasos.map((p, i) => `${i + 1}. ${p.replace(/\*\*/g, '')}`).join('\n')}`).join('\n\n')
