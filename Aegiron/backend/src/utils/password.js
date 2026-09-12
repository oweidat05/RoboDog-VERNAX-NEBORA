import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";

import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 128;
const HASH_ALGORITHM = "scrypt";
const HASH_VERSION = "v1";

const SCRYPT_OPTIONS = {
  N: 2 ** 17,
  r: 8,
  p: 1,
  maxmem: 256 * 1024 * 1024,
};
export async function hashPassword(password) {
  if (typeof password !== "string") {
    throw new TypeError("Password must be a string.");
  }

  if (
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    throw new Error("Password length must be between 10 and 128 characters.");
  }
  const salt = randomBytes(SALT_LENGTH);

  const derivedKey = await scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return [
    HASH_ALGORITHM,
    HASH_VERSION,
    SCRYPT_OPTIONS.N,
    SCRYPT_OPTIONS.r,
    SCRYPT_OPTIONS.p,
    salt.toString("base64url"),
    derivedKey.toString("base64url"),
  ].join("$");
}
export async function verifyPassword(password, storedHash) {
  if (typeof password !== "string" || typeof storedHash !== "string") {
    return false;
  }
  if (
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return false;
  }
  const parts = storedHash.split("$");

  if (parts.length !== 7) {
    return false;
  }

  const [algorithm, version, nText, rText, pText, saltText, hashText] = parts;
  if (
    algorithm !== HASH_ALGORITHM ||
    version !== HASH_VERSION ||
    Number(nText) !== SCRYPT_OPTIONS.N ||
    Number(rText) !== SCRYPT_OPTIONS.r ||
    Number(pText) !== SCRYPT_OPTIONS.p
  ) {
    return false;
  }
  const salt = Buffer.from(saltText, "base64url");
  const expectedKey = Buffer.from(hashText, "base64url");

  if (salt.length !== SALT_LENGTH || expectedKey.length !== KEY_LENGTH) {
    return false;
  }
  const candidateKey = await scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);

  return timingSafeEqual(expectedKey, candidateKey);
}

export function generateTemporaryPassword() {
  const bytes = randomBytes(12).toString("base64url");
  return `Tmp#${bytes}1!`;
}

