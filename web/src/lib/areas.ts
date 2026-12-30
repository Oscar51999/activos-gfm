/**
 * Perfiles por área: el ÁREA decide qué módulos ve cada usuario; el ROL sigue decidiendo si solo consulta o puede editar,
 * y sus empresas/obras qué datos. Sin área (o TICS / administrador) se ve todo, como antes.
 * La misma tabla vive en la base (privado.modulos_area) para los candados.
 */
export type Modulo = { id: string; t: string; d: string; rutas: string[] }

export const MODULOS_APP: Modulo[] = [
  { id: 'activos', t: 'Activos', d: 'Activos, bienes patrimoniales, catálogo, empresas, mapa y bitácoras', rutas: ['/activos', '/bienes', '/almacen-activos', '/catalogo', '/empresas', '/mapa', '/bitacoras', '/ubicaciones', '/alta', '/etiquetas', '/etiquetas-nfc'] },
  { id: 'resguardos', t: 'Resguardos', d: 'Resguardos y firmas, préstamos, confirmaciones, traspasos y kits', rutas: ['/resguardos', '/movimientos', '/prestamos', '/confirmaciones', '/traspasos', '/kits'] },
  { id: 'empleados', t: 'Empleados', d: 'Empleados y expedientes, departamentos, puestos, salidas y bajas con equipo', rutas: ['/empleados', '/departamentos', '/puestos', '/sucursales', '/bajas-con-equipo'] },
  { id: 'incidencias', t: 'Incidencias de RH', d: 'Permisos, vacaciones y faltas', rutas: ['/incidencias'] },
  { id: 'compras', t: 'Compras y gastos', d: 'Órdenes de compra, comprobaciones y solicitudes de recurso', rutas: ['/compras'] },
  { id: 'requisiciones', t: 'Requisiciones', d: 'Requisiciones de compra', rutas: ['/requisiciones'] },
  { id: 'costos', t: 'Costos y reportes', d: 'Costo por vehículo, multas y siniestros, reporte mensual e indicadores', rutas: ['/costo-vehiculos', '/multas', '/reporte-mensual', '/indicadores'] },
  { id: 'flotilla', t: 'Flotilla', d: 'Checklist, combustible, documentos de vehículos, viajes y huella de carbono', rutas: ['/vehiculos', '/checklist-vehicular', '/combustible', '/documentos-vehiculos', '/carga-documentos', '/viajes', '/huella-carbono'] },
  { id: 'mantenimiento', t: 'Mantenimiento', d: 'Órdenes de trabajo, reportes de falla, vales, confiabilidad', rutas: ['/mantenimiento', '/vehiculos', '/reportes', '/vales', '/confiabilidad', '/codigos-falla', '/requisitos'] },
  { id: 'vigencias', t: 'Vigencias y contratos', d: 'Vigencias, contratos y pólizas, licencias y cuentas', rutas: ['/vigencias', '/contratos', '/licencias'] },
  { id: 'inventario', t: 'Inventario y almacén', d: 'Almacén de material, inventario físico, conteo cíclico, posiciones, bajas y renovación', rutas: ['/almacen', '/inventarios', '/conteo-ciclico', '/posiciones', '/bajas', '/renovacion'] },
  { id: 'inmuebles', t: 'Inmuebles', d: 'Inmuebles y servicios por pagar', rutas: ['/inmuebles', '/servicios'] },
  { id: 'ti', t: 'Mesa de ayuda y equipos de TI', d: 'Tickets, equipos de trabajo y actividades', rutas: ['/tickets', '/equipos', '/actividades'] },
  { id: 'catalogos', t: 'Catálogos', d: 'Categorías, marcas, proveedores y centros de costo', rutas: ['/categorias', '/marcas', '/modelos', '/proveedores', '/centros-costo'] },
]
/** Lo que todos ven siempre. */
export const RUTAS_BASE = ['/', '/perfil', '/cambiar-contrasena', '/mis-equipos', '/legal', '/preguntar', '/escanear', '/q', '/solicitudes', '/reservas', '/firmar', '/confirmar', '/vale', '/boveda']

export type Area = 'tics' | 'rh' | 'finanzas' | 'flotilla' | 'direccion' | 'obra' | 'empleado'
export const AREAS: Record<Area, { t: string; d: string; modulos: string[] | '*'; rol?: string }> = {
  tics: { t: 'TICS / Almacén', d: 'Todo el sistema (como hoy).', modulos: '*' },
  rh: { t: 'Recursos Humanos', d: 'Empleados y expedientes, incidencias, y qué activos y resguardos tiene cada empleado.', modulos: ['empleados', 'incidencias', 'activos', 'resguardos', 'vigencias'], rol: 'consulta' },
  finanzas: { t: 'Finanzas', d: 'OC, comprobaciones y solicitudes; empleados (consulta); costos, valores, multas y reporte mensual.', modulos: ['compras', 'empleados', 'costos', 'activos', 'inmuebles'], rol: 'consulta' },
  flotilla: { t: 'Flotilla', d: 'Vehículos: activos, resguardos, combustible, documentos, mantenimiento, multas y costos.', modulos: ['activos', 'resguardos', 'flotilla', 'mantenimiento', 'vigencias', 'costos'] },
  direccion: { t: 'Dirección', d: 'Ve todo para consultar y los reportes; no administra usuarios ni catálogos.', modulos: ['activos', 'resguardos', 'empleados', 'incidencias', 'compras', 'requisiciones', 'costos', 'flotilla', 'mantenimiento', 'vigencias', 'inventario', 'inmuebles', 'ti'], rol: 'consulta' },
  obra: { t: 'Jefe de obra / residente', d: 'El equipo de sus obras: activos, resguardos, fallas, checklist y combustible.', modulos: ['activos', 'resguardos', 'mantenimiento', 'flotilla'] },
  empleado: { t: 'Empleado', d: 'Solo sus activos, firmar, pedir equipo y reportar fallas.', modulos: [], rol: 'consulta' },
}

/** Rol que toma un usuario "Según su área" (si puede o no modificar). */
export const ROL_AREA: Record<Area, 'supervisor' | 'almacen' | 'captura' | 'consulta'> = {
  tics: 'supervisor', rh: 'consulta', finanzas: 'consulta', flotilla: 'almacen', direccion: 'consulta', obra: 'almacen', empleado: 'consulta',
}
/** Avisos por correo que le llegan a cada área. */
export const AVISOS_AREA: Record<Area, string[]> = {
  tics: ['reportes', 'resguardos', 'mantenimiento', 'solicitudes', 'almacen', 'licencias', 'garantias', 'escaneos'],
  rh: ['incidencias', 'documentos', 'resguardos'],
  finanzas: ['compras', 'contratos', 'inmuebles'],
  flotilla: ['vehiculos', 'reportes', 'resguardos', 'prestamos'],
  direccion: ['gerencia', 'compras', 'incidencias'],
  obra: ['reportes', 'resguardos', 'prestamos'],
  empleado: [],
}

/** Módulos que puede ver: null = todos. */
export function modulosDe(area: string | null | undefined, propios: string[] | null | undefined, esAdmin: boolean): Set<string> | null {
  if (esAdmin || !area) return null
  if (propios && propios.length) return new Set(propios)
  const a = AREAS[area as Area]
  if (!a || a.modulos === '*') return null
  return new Set(a.modulos)
}

/** ¿Puede abrir esta ruta? */
export function rutaPermitida(path: string, mods: Set<string> | null): boolean {
  if (!mods) return true
  const p = '/' + (path.split('?')[0].split('/')[1] ?? '')
  if (RUTAS_BASE.includes(p)) return true
  // la salida y el resguardo de un empleado son parte de "empleados"
  if (/^\/empleados\/[^/]+\/(salida|resguardo)/.test(path)) return mods.has('empleados') || mods.has('resguardos')
  return MODULOS_APP.some(m => mods.has(m.id) && m.rutas.includes(p))
}
