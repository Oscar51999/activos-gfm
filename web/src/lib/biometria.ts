import { supabase } from './supabase'

/** Entrar con la cara o la huella (passkeys / WebAuthn): el teléfono verifica a la persona y Supabase valida la llave. */
const K = 'gfm.cara', K_NO = 'gfm.cara.no'
const leer = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const poner = (k: string, v: string | null) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* sin almacenamiento */ } }

/** ¿Este equipo tiene lector de cara o huella (Face ID, Touch ID, huella de Android, Windows Hello)? */
export async function hayBiometria() {
  try {
    const P = (window as unknown as { PublicKeyCredential?: { isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean> } }).PublicKeyCredential
    return !!P && window.isSecureContext && !!(await P.isUserVerifyingPlatformAuthenticatorAvailable?.())
  } catch { return false }
}
export const esMovil = () => window.matchMedia?.('(pointer: coarse)').matches ?? false
export const caraActivada = () => leer(K) === '1'
export const ofrecerCara = () => !caraActivada() && leer(K_NO) !== '1'
export const noOfrecerCara = () => poner(K_NO, '1')

function traducir(e: unknown) {
  const err = e as { code?: string; name?: string; message?: string }
  const t = `${err?.code ?? ''} ${err?.name ?? ''} ${err?.message ?? ''}`
  if (/ABORT|NotAllowed|cancel/i.test(t)) return 'Se canceló. Vuelve a intentarlo cuando quieras.'
  if (/credential_not_found/i.test(t)) return 'Este teléfono no tiene tu cara o huella registrada en el sistema. Entra con tu contraseña y actívala.'
  if (/credential_exists|InvalidState/i.test(t)) return 'Este teléfono ya está registrado para entrar con tu cara o huella.'
  if (/passkey_disabled/i.test(t)) return 'La entrada con cara o huella todavía no está habilitada en el sistema.'
  if (/challenge_expired/i.test(t)) return 'Tardó demasiado. Vuelve a intentarlo.'
  if (/too_many_passkeys/i.test(t)) return 'Ya tienes demasiados equipos registrados. Borra alguno en Mi perfil.'
  return err?.message || 'No se pudo usar la cara o la huella en este equipo.'
}

export async function entrarConCara() {
  try {
    const { error } = await supabase.auth.signInWithPasskey()
    if (error) throw error
    poner(K, '1')
  } catch (e) { throw new Error(traducir(e)) }
}

export async function activarCara() {
  try {
    const { error } = await supabase.auth.registerPasskey()
    if (error) throw error
    poner(K, '1'); poner(K_NO, null)
  } catch (e) { throw new Error(traducir(e)) }
}

export async function misLlaves() {
  const { data, error } = await supabase.auth.passkey.list()
  if (error) throw new Error(traducir(error))
  return data ?? []
}
export async function borrarLlave(id: string) {
  const { error } = await supabase.auth.passkey.delete({ passkeyId: id })
  if (error) throw new Error(traducir(error))
}
export const olvidarEnEsteEquipo = () => poner(K, null)
