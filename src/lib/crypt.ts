/**
 * Archivos protegidos con contraseña: AES-GCM de 256 bits con la clave derivada por PBKDF2.
 * Formato: marca (10 bytes) + sal (16) + vector (12) + contenido cifrado. Sin la contraseña no se pueden leer.
 */
const MARK = new TextEncoder().encode('TATHAGATA1'), ROUNDS = 600_000
export class WrongKey extends Error {}

export const keyFrom = (password: string) => crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])

const known = new WeakMap<CryptoKey, Map<string, Promise<CryptoKey>>>()
function derive(base: CryptoKey, salt: Uint8Array) {
  const id = [...salt].join(), mine = known.get(base) ?? new Map<string, Promise<CryptoKey>>()
  known.set(base, mine)
  if (!mine.has(id)) mine.set(id, crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']))
  return mine.get(id)!
}

export async function seal(blob: Blob, base: CryptoKey, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MARK }, await derive(base, salt), await blob.arrayBuffer())
  return new Blob([MARK, salt as BlobPart, iv, body], { type: 'application/octet-stream' })
}
export async function isSealed(blob: Blob) {
  const head = new Uint8Array(await blob.slice(0, MARK.length).arrayBuffer())
  return head.length === MARK.length && MARK.every((b, i) => head[i] === b)
}
export async function unseal(blob: Blob, base: CryptoKey) {
  const raw = new Uint8Array(await blob.arrayBuffer()), n = MARK.length
  try {
    return new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(n + 16, n + 28), additionalData: MARK }, await derive(base, raw.slice(n, n + 16)), raw.slice(n + 28))])
  } catch { throw new WrongKey('La contraseña no es correcta, o el archivo está dañado.') }
}
