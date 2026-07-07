import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const CRYPT_ALPHABET = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const DEFAULT_ROUNDS = 5000;
const MIN_ROUNDS = 1000;
const MAX_ROUNDS = 999_999_999;
const MAX_SALT_LENGTH = 16;

/** SHA-512-specific byte shuffle map for the final base64 encoding. */
const SHUFFLE_MAP: [number, number, number][] = [
  [0, 21, 42],
  [22, 43, 1],
  [44, 2, 23],
  [3, 24, 45],
  [25, 46, 4],
  [47, 5, 26],
  [6, 27, 48],
  [28, 49, 7],
  [50, 8, 29],
  [9, 30, 51],
  [31, 52, 10],
  [53, 11, 32],
  [12, 33, 54],
  [34, 55, 13],
  [56, 14, 35],
  [15, 36, 57],
  [37, 58, 16],
  [59, 17, 38],
  [18, 39, 60],
  [40, 61, 19],
  [62, 20, 41],
];

/** Encode 3 bytes into 4 base64 characters using the crypt alphabet. */
function encodeTriple(b2: number, b1: number, b0: number): string {
  let v = (b2 << 16) | (b1 << 8) | b0;
  let out = "";
  for (let i = 0; i < 4; i++) {
    out += CRYPT_ALPHABET[v & 0x3f];
    v >>>= 6;
  }
  return out;
}

/** Encode the final byte (byte 63) into 2 base64 characters. */
function encodeFinal(b: number): string {
  let v = b;
  let out = "";
  for (let i = 0; i < 2; i++) {
    out += CRYPT_ALPHABET[v & 0x3f];
    v >>>= 6;
  }
  return out;
}

/** Fill a buffer by repeating a 64-byte digest, used for P-string and S-string construction. */
function fillFromDigest(digest: Buffer, length: number): Buffer {
  const buf = Buffer.alloc(length);
  let remaining = length;
  let offset = 0;
  while (remaining > 64) {
    digest.copy(buf, offset, 0, 64);
    offset += 64;
    remaining -= 64;
  }
  digest.copy(buf, offset, 0, remaining);
  return buf;
}

/**
 * Compute a sha512_crypt encoded hash following the Drepper SHA-crypt specification.
 * Returns only the encoded hash portion (not the full $6$... string).
 * https://www.akkadia.org/drepper/SHA-crypt.txt
 */
function sha512CryptEncode(password: string, salt: string, rounds: number = DEFAULT_ROUNDS): string {
  const passwordBuf = Buffer.from(password, "utf8");
  const saltBuf = Buffer.from(salt, "utf8");
  const passwordLen = passwordBuf.length;

  // Step 1-3: Compute digest B
  const digestBCtx = createHash("sha512");
  digestBCtx.update(passwordBuf);
  digestBCtx.update(saltBuf);
  digestBCtx.update(passwordBuf);
  const digestB = digestBCtx.digest();

  // Step 5-8: Compute digest A
  const digestACtx = createHash("sha512");
  digestACtx.update(passwordBuf);
  digestACtx.update(saltBuf);

  // Step 7: Add bytes from digest B based on password length
  let remaining = passwordLen;
  while (remaining > 64) {
    digestACtx.update(digestB);
    remaining -= 64;
  }
  digestACtx.update(digestB.subarray(0, remaining));

  // Step 8: Process password length bits
  let length = passwordLen;
  while (length > 0) {
    if (length & 1) {
      digestACtx.update(digestB);
    } else {
      digestACtx.update(passwordBuf);
    }
    length >>>= 1;
  }

  let digestA = digestACtx.digest();

  // Step 10-11: Compute digest DP (password hash for P-string)
  const digestDPCtx = createHash("sha512");
  for (let i = 0; i < passwordLen; i++) {
    digestDPCtx.update(passwordBuf);
  }
  const P = fillFromDigest(digestDPCtx.digest(), passwordLen);

  // Step 13-14: Compute digest DS (salt hash for S-string)
  const digestDSCtx = createHash("sha512");
  for (let i = 0; i < 16 + digestA.readUInt8(0); i++) {
    digestDSCtx.update(saltBuf);
  }
  const S = fillFromDigest(digestDSCtx.digest(), saltBuf.length);

  // Step 16: Rounds
  for (let round = 0; round < rounds; round++) {
    const ctx = createHash("sha512");

    if (round & 1) {
      ctx.update(P);
    } else {
      ctx.update(digestA);
    }

    if (round % 3 !== 0) {
      ctx.update(S);
    }

    if (round % 7 !== 0) {
      ctx.update(P);
    }

    if (round & 1) {
      ctx.update(digestA);
    } else {
      ctx.update(P);
    }

    digestA = ctx.digest();
  }

  // Step 17: Encode the final digest
  let encoded = "";
  for (const [a, b, c] of SHUFFLE_MAP) {
    encoded += encodeTriple(digestA.readUInt8(a), digestA.readUInt8(b), digestA.readUInt8(c));
  }
  encoded += encodeFinal(digestA.readUInt8(63));

  return encoded;
}

/** Parse a $6$ hash string into its components. */
function parseSha512Hash(hash: string): { rounds: number; salt: string; encoded: string } | null {
  if (!hash.startsWith("$6$")) {
    return null;
  }

  const rest = hash.slice(3);
  let rounds = DEFAULT_ROUNDS;
  let remainder = rest;

  if (remainder.startsWith("rounds=")) {
    const dollarIdx = remainder.indexOf("$");
    if (dollarIdx === -1) {
      return null;
    }
    const roundsStr = remainder.slice(7, dollarIdx);
    const parsed = Number.parseInt(roundsStr, 10);
    if (Number.isNaN(parsed)) {
      return null;
    }
    rounds = Math.max(MIN_ROUNDS, Math.min(MAX_ROUNDS, parsed));
    remainder = remainder.slice(dollarIdx + 1);
  }

  const dollarIdx = remainder.indexOf("$");
  if (dollarIdx === -1) {
    return null;
  }

  const salt = remainder.slice(0, dollarIdx);
  const encoded = remainder.slice(dollarIdx + 1);

  if (salt.length === 0 || salt.length > MAX_SALT_LENGTH || encoded.length === 0) {
    return null;
  }

  return { rounds, salt, encoded };
}

/** Verify a password against a stored sha512_crypt hash. Uses constant-time comparison. */
export function verifySha512Crypt(password: string, hash: string): boolean {
  const parsed = parseSha512Hash(hash);
  if (!parsed) {
    return false;
  }

  const computed = sha512CryptEncode(password, parsed.salt, parsed.rounds);

  const storedBuf = Buffer.from(parsed.encoded, "utf8");
  const computedBuf = Buffer.from(computed, "utf8");

  if (storedBuf.length !== computedBuf.length) {
    return false;
  }
  return timingSafeEqual(storedBuf, computedBuf);
}

export function hmacSha512(key: string, data: string): string {
  return createHmac("sha512", key).update(data).digest("hex");
}
