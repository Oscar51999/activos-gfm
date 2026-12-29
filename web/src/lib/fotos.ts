import { supabase, BUCKET } from './supabase'

/** ¿Es una foto? (algunas compus no dicen el tipo de las fotos HEIC del iPhone, por eso también se revisa la extensión) */
export const esImagen = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(f.name)
const esHeic = (f: File) => /heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name)

async function decodificar(b: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try { return await createImageBitmap(b) } catch { /* algunos navegadores no la abren así; se intenta como imagen */ }
  const url = URL.createObjectURL(b)
  try {
    const img = new Image(); img.src = url
    await img.decode()
    return img
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}

/** Reduce la foto a máx. 1600 px y la convierte a JPEG para ahorrar espacio y datos móviles. Las HEIC del iPhone se convierten primero. */
export async function comprimir(archivo: File, max = 1600, calidad = 0.82): Promise<Blob> {
  if (!esImagen(archivo)) return archivo
  let fuente: Blob = archivo
  let img: ImageBitmap | HTMLImageElement
  try { img = await decodificar(fuente) }
  catch (e) {
    if (!esHeic(archivo)) throw new Error(`No se pudo abrir la foto "${archivo.name}". Prueba guardarla como JPG.`)
    // Foto HEIC (iPhone): se convierte a JPEG con un convertidor que solo se descarga cuando hace falta
    try {
      const heic2any = (await import('heic2any')).default
      const r = await heic2any({ blob: archivo, toType: 'image/jpeg', quality: calidad })
      fuente = Array.isArray(r) ? r[0] : r
      img = await decodificar(fuente)
    } catch { throw new Error(`No se pudo convertir la foto HEIC "${archivo.name}". En el iPhone ve a Ajustes › Cámara › Formatos › Más compatible, o compártela como JPG.`, { cause: e }) }
  }
  const w = 'naturalWidth' in img ? img.naturalWidth : img.width, h = 'naturalHeight' in img ? img.naturalHeight : img.height
  const escala = Math.min(1, max / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * escala)); c.height = Math.max(1, Math.round(h * escala))
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  if ('close' in img) img.close()
  return await new Promise(r => c.toBlob(b => r(b ?? fuente), 'image/jpeg', calidad))
}

export async function subirFoto(empresaId: string, activoId: string, archivo: File) {
  const blob = await comprimir(archivo)
  const path = `${empresaId}/${activoId}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw error
  const { error: e2 } = await supabase.from('activo_fotos').insert({ activo_id: activoId, path })
  if (e2) throw e2
  return path
}

const cache = new Map<string, { url: string; vence: number }>()
export async function urlFirmada(path: string) {
  if (!path) return ''
  if (path.startsWith('data:') || path.startsWith('blob:') || path.startsWith('http')) return path
  const demo = (window as unknown as { __demoUrls?: Record<string, string> }).__demoUrls
  if (demo) return demo[path] ?? ''
  const c = cache.get(path)
  if (c && c.vence > Date.now()) return c.url
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600)
  if (data?.signedUrl) cache.set(path, { url: data.signedUrl, vence: Date.now() + 3300_000 })
  return data?.signedUrl ?? ''
}
