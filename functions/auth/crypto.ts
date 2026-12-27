import { createHash, randomBytes, randomUUID } from "node:crypto"

const TOKEN_BYTES = 32
// RFC 7636 allows 43-128 unreserved characters. 48 bytes -> 64 base64url chars.
const PKCE_VERIFIER_BYTES = 48

export function randomToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url")
}

export function randomUuid(): string {
  return randomUUID()
}

export function sha256(input: string | Uint8Array): Buffer {
  return createHash("sha256").update(input).digest()
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(PKCE_VERIFIER_BYTES).toString("base64url")
  const challenge = sha256(verifier).toString("base64url")
  return { verifier, challenge }
}
