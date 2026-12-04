// Avisos al celular (Web Push). La llama pg_cron cada 10 minutos con la clave interna (x-clave) que vive en Vault.
// La primera vez genera las llaves VAPID y las guarda en la base (la privada en Vault). Nadie las escribe a mano.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'jsr:@supabase/supabase-js@2'

Deno.serve(async (req) => {
  const clave = req.headers.get('x-clave') ?? ''
  if (clave.length < 20) return new Response('No autorizado', { status: 401 })
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  let { data: v, error } = await sb.rpc('push_vapid', { p_clave: clave })
  if (error) return new Response('No autorizado', { status: 403 })
  if (!v?.publica || !v?.privada) {
    const k = webpush.generateVAPIDKeys()
    const r = await sb.rpc('push_vapid', { p_clave: clave, p_publica: k.publicKey, p_privada: k.privateKey })
    if (r.error) return Response.json({ error: r.error.message }, { status: 500 })
    v = r.data
  }
  webpush.setVapidDetails('https://activos.gfmexico.mx', v.publica, v.privada)
  const { data: lista, error: e2 } = await sb.rpc('push_pendientes', { p_clave: clave })
  if (e2) return Response.json({ error: e2.message }, { status: 500 })
  let enviados = 0, quitados = 0, fallas = 0
  for (const p of (lista ?? []) as { endpoint: string; p256dh: string; auth: string; titulo: string; cuerpo: string; url: string }[]) {
    try {
      await webpush.sendNotification({ endpoint: p.endpoint, keys: { p256dh: p.p256dh, auth: p.auth } },
        JSON.stringify({ titulo: p.titulo, cuerpo: p.cuerpo, url: p.url }), { TTL: 6 * 3600, urgency: 'normal' })
      enviados++
    } catch (e) {
      const s = (e as { statusCode?: number }).statusCode
      if (s === 404 || s === 410) { await sb.rpc('push_quitar_endpoint', { p_clave: clave, p_endpoint: p.endpoint }); quitados++ } else fallas++
    }
  }
  return Response.json({ enviados, quitados, fallas })
})
