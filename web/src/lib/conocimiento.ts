import { supabase } from './supabase'
import { puntuar } from './guia'

/** Respuestas que un administrador le enseñó al asistente (sin IA). */
export type Aprendida = { id: string; titulo: string; frases: string[]; respuesta: string; ruta: string | null; boton: string | null; sugerencias: string[]; activo: boolean; usos: number; updated_at?: string }

let cache: { t: number; xs: Aprendida[] } | null = null
export async function aprendidas(forzar = false): Promise<Aprendida[]> {
  if (!forzar && cache && Date.now() - cache.t < 120_000) return cache.xs
  const { data } = await supabase.from('asistente_conocimiento').select('id,titulo,frases,respuesta,ruta,boton,sugerencias,activo,usos,updated_at').order('titulo')
  cache = { t: Date.now(), xs: (data ?? []) as Aprendida[] }
  return cache.xs
}
export const olvidarCache = () => { cache = null }

/** La respuesta enseñada que mejor contesta la pregunta. */
export async function buscarAprendida(pregunta: string): Promise<{ a: Aprendida; puntos: number } | null> {
  let mejor: { a: Aprendida; puntos: number } | null = null
  for (const a of await aprendidas()) {
    if (!a.activo) continue
    const pts = puntuar(pregunta, [...a.frases, a.titulo])
    if (pts && (!mejor || pts > mejor.puntos)) mejor = { a, puntos: pts }
  }
  return mejor
}

/** Guarda la pregunta para que el administrador vea qué no supo contestar. Regresa su id (para calificarla). */
export async function registrarPregunta(pregunta: string, tema: string | undefined, perfil: string | undefined): Promise<number | null> {
  if (!perfil) return null
  const { data } = await supabase.from('asistente_preguntas').insert({ pregunta: pregunta.slice(0, 500), tema: tema ?? null, perfil_id: perfil }).select('id').single()
  return (data as { id: number } | null)?.id ?? null
}
export async function calificar(id: number, util: boolean) { await supabase.from('asistente_preguntas').update({ util }).eq('id', id) }
