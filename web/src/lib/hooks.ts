import { useCallback, useEffect, useState } from 'react'

/** Estado que se recuerda mientras la pestaña siga abierta: al regresar a la pantalla, la búsqueda y filtros siguen igual. */
export function useRecordado<T>(clave: string, inicial: T) {
  const k = 'rec:' + clave
  const [v, setV] = useState<T>(() => { try { const s = sessionStorage.getItem(k); return s != null ? JSON.parse(s) as T : inicial } catch { return inicial } })
  useEffect(() => { try { sessionStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento */ } }, [k, v])
  return [v, setV] as const
}
import { supabase } from './supabase'

export type Opcion = { id: string; nombre: string; [k: string]: unknown }

/** Lista simple para selects (id + nombre + extras). */
export function useLista(tabla: string, select = 'id,nombre', orden = 'nombre', soloActivos = true) {
  const [items, setItems] = useState<Opcion[]>([])
  const cargar = useCallback(async () => {
    let q = supabase.from(tabla).select(select).order(orden)
    if (soloActivos) q = q.eq('activo', true)
    const { data } = await q
    setItems((data as unknown as Opcion[]) ?? [])
  }, [tabla, select, orden, soloActivos])
  useEffect(() => { cargar() }, [cargar])
  return { items, recargar: cargar }
}

export function nombreEmpleado(e: { nombres?: string | null; apellidos?: string | null } | null | undefined) {
  if (!e) return ''
  return [e.nombres, e.apellidos].filter(Boolean).join(' ')
}

export const MONEDAS = { MXN: 'Pesos (MXN)', USD: 'Dólar americano (USD)' } as const
export function moneda(v: number | null | undefined, divisa: string = 'MXN') {
  if (v == null) return '—'
  return v.toLocaleString('es-MX', { style: 'currency', currency: divisa === 'USD' ? 'USD' : 'MXN' }) + (divisa === 'USD' ? ' USD' : '')
}

export function fecha(v: string | null | undefined) {
  if (!v) return '—'
  const d = v.length === 10 ? new Date(v + 'T12:00:00') : new Date(v)
  return d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })
}
