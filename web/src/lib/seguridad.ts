import { supabase } from './supabase'

/** Quién está usando el sistema (lo pone AuthProvider). Sirve para marcar y registrar lo que se descarga. */
let usuario: { id: string; nombre: string; rol: string } | null = null
export function ponerUsuario(u: typeof usuario) { usuario = u }

/** Solo supervisores, almacén y administradores pueden sacar información en Excel o PDF. */
export function puedeExportar() { return !!usuario && usuario.rol !== 'consulta' && usuario.rol !== 'captura' }

/** Leyenda que va dentro de cada archivo descargado: quién, cuándo y que es confidencial. */
export function marcaExportacion() {
  const f = new Date().toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })
  return `CONFIDENCIAL · Uso interno de Grupo Empresarial Firme · Descargado por ${usuario?.nombre ?? 'usuario'} el ${f}. Prohibida su distribución.`
}

/** Deja constancia en la bitácora de cada descarga (archivo y cuántos renglones). No detiene la descarga si falla. */
export function registrarExportacion(archivo: string, filas: number) {
  void supabase.rpc('registrar_exportacion', { p_archivo: archivo, p_filas: filas }).then(() => {}, () => {})
}

export class SinPermisoExportar extends Error {
  constructor() { super('Tu usuario no tiene permiso para descargar información. Pídelo al administrador.') }
}
