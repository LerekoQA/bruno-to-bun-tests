import { hmacSha512 } from "../util/sha512Crypt";

export function makeSign(secretKey: string, ...parts: string[]): string {
  return hmacSha512(secretKey, parts.join("")).toUpperCase();
}

// Two-step password encryption: HMAC_SHA512(password, salt) → HMAC_SHA512(firstPass, random)
export function encryptDolynkPassword(plaintext: string, salt: string, random: string): string {
  const firstPass = hmacSha512(salt, plaintext.trim());
  return hmacSha512(random, firstPass);
}
