const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s);
}

export function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken(bytes = 24): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function aesKey(secret: string): Promise<CryptoKey> {
  let k = keyCache.get(`aes:${secret}`);
  if (!k) {
    const raw = unb64(secret);
    if (raw.length !== 32) throw new Error("TOKEN_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32).");
    k = crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    keyCache.set(`aes:${secret}`, k);
  }
  return k;
}

function hmacKey(secret: string): Promise<CryptoKey> {
  let k = keyCache.get(`hmac:${secret}`);
  if (!k) {
    if (secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters.");
    k = crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    keyCache.set(`hmac:${secret}`, k);
  }
  return k;
}

/** Encrypts text with AES-GCM; `aad` binds the ciphertext to where it's stored. */
export async function seal(secret: string, plaintext: string, aad: string): Promise<{ iv: string; ciphertext: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, await aesKey(secret), enc.encode(plaintext));
  return { iv: b64(iv), ciphertext: b64(ct) };
}

export async function open(secret: string, sealed: { iv: string; ciphertext: string }, aad: string): Promise<string> {
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(sealed.iv), additionalData: enc.encode(aad) },
    await aesKey(secret),
    unb64(sealed.ciphertext),
  );
  return dec.decode(pt);
}

export async function sign(secret: string, value: string): Promise<string> {
  return b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(value)));
}

export async function verify(secret: string, value: string, signature: string): Promise<boolean> {
  const expected = await sign(secret, value);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

export async function sha256url(text: string): Promise<string> {
  return b64url(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}
