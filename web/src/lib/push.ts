/** Avisos al celular (Web Push): el celular se suscribe y la base manda lo nuevo (autorizaciones, km, bajas…). */
import { supabase } from './supabase'

const b64 = (s: string) => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))) }
export const soportaPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
export const instalada = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
export const permisoPush = () => (soportaPush() ? Notification.permission : 'denied') as NotificationPermission

/** Pide permiso (si hace falta) y guarda la suscripción de este celular. */
export async function activarPush(): Promise<boolean> {
  if (!soportaPush()) throw new Error('Este navegador no permite avisos.')
  const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission
  if (perm !== 'granted') return false
  const { data: clave } = await supabase.rpc('push_clave_publica')
  if (!clave) throw new Error('Los avisos se están configurando; inténtalo en unos minutos.')
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(String(clave)) })
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
  const { error } = await supabase.rpc('push_guardar', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_dispositivo: navigator.userAgent.slice(0, 200) })
  if (error) throw error
  return true
}
/** Si ya dio permiso antes, vuelve a registrar la suscripción en silencio (por si cambió de usuario o se renovó). */
export async function refrescarPush() {
  try { if (soportaPush() && Notification.permission === 'granted') await activarPush() } catch { /* sin avisos */ }
}
