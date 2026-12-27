import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto"

const TOKEN_BYTES = 32
// RFC 7636 allows 43-128 unreserved characters. 32 bytes -> 43 base64url chars.
const PKCE_VERIFIER_BYTES = 32

export function randomToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url")
}

export function randomUuid(): string {
  return randomUUID()
}

export function sha256(input: string | Uint8Array): Buffer {
  return createHash("sha256").update(input).digest()
}

export function createPkceChallenge(verifier: string): string {
  return sha256(verifier).toString("base64url")
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(PKCE_VERIFIER_BYTES).toString("base64url")
  return { verifier, challenge: createPkceChallenge(verifier) }
}

/**
 * Constant-time string comparison. Both inputs are hashed to a fixed length
 * first so timing does not leak length or prefix information.
 */
export function timingSafeEqualString(left: string, right: string): boolean {
  const leftDigest = sha256(left)
  const rightDigest = sha256(right)
  return timingSafeEqual(leftDigest, rightDigest)
}
