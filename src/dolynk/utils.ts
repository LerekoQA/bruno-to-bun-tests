import { constants, publicEncrypt } from "node:crypto";

import { hmacSha512 } from "../util/sha512Crypt";

export function makeSign(secretKey: string, ...parts: string[]): string {
  return hmacSha512(secretKey, parts.join("")).toUpperCase();
}

// Two-step password encryption: HMAC_SHA512(password, salt) → HMAC_SHA512(firstPass, random)
export function encryptDolynkPassword(plaintext: string, salt: string, random: string): string {
  const firstPass = hmacSha512(salt, plaintext.trim());
  return hmacSha512(random, firstPass);
}

// RSA/PKCS1 over the raw password, base64 encoded — what register expects.
// publicKey is the bare base64 body from getPublicKey (newlines and all).
export function rsaEncryptDolynkPassword(publicKey: string, plaintext: string): string {
  const key = `-----BEGIN PUBLIC KEY-----\n${publicKey.trim()}\n-----END PUBLIC KEY-----\n`;
  return publicEncrypt({ key, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(plaintext)).toString("base64");
}
