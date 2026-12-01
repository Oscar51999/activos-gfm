import { useEffect, useRef, useState } from 'react'

/** Nombre del archivo principal que está corriendo (cambia con cada publicación). */
const actual = () => [...document.scripts].map(s => s.src).find(s => /\/assets\/index-[^/]+\.js/.test(s))?.match(/index-[^/]+\.js/)?.[0] ?? null

/** Revisa cada 3 minutos (y al volver a la pestaña) si hay una versión nueva publicada. */
export function useVersionNueva() {
  const [nueva, setNueva] = useState(false)
  useEffect(() => {
    if (!import.meta.env.PROD) return
    const yo = actual()
    if (!yo) return
    let vivo = true
    const revisar = async () => {
      try {
        const h = await fetch(`./index.html?v=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.text() : '')
        const remoto = h.match(/index-[^"/]+\.js/)?.[0]
        if (vivo && remoto && remoto !== yo) setNueva(true)
      } catch { /* sin señal */ }
    }
    const t = window.setInterval(revisar, 3 * 60_000)
    const vis = () => { if (document.visibilityState === 'visible') void revisar() }
    document.addEventListener('visibilitychange', vis)
    void revisar()
    return () => { vivo = false; window.clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [])
  return nueva
}

/** ¿Hay algo a medio capturar? (una ventana abierta o el cursor en un campo) */
const ocupado = () => !!document.querySelector('[role="dialog"]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '')

/**
 * Contador que sube para volver a cargar la pantalla con datos frescos:
 * al regresar a la pestaña después de 1 minuto fuera, y cada 2 minutos si la persona no está capturando nada.
 */
export function useRefresco() {
  const [n, setN] = useState(0)
  const ultimo = useRef(Date.now()), fuera = useRef<number | null>(null), toque = useRef(Date.now())
  useEffect(() => {
    const subir = () => { if (!ocupado()) { ultimo.current = Date.now(); setN(x => x + 1) } }
    const vis = () => {
      if (document.visibilityState === 'hidden') { fuera.current = Date.now(); return }
      if (fuera.current && Date.now() - fuera.current > 60_000) subir()
      fuera.current = null
    }
    const actividad = () => { toque.current = Date.now() }
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - toque.current > 45_000 && Date.now() - ultimo.current > 120_000) subir()
    }, 30_000)
    document.addEventListener('visibilitychange', vis)
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, actividad, { passive: true })
    return () => {
      window.clearInterval(t); document.removeEventListener('visibilitychange', vis)
      for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.removeEventListener(ev, actividad)
    }
  }, [])
  return { n, refrescar: () => { ultimo.current = Date.now(); setN(x => x + 1) } }
}
