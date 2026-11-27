import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const prefix = `scrypt$${options.N}$${options.r}$${options.p}$`;

function deriveKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, options, (error, key) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = await deriveKey(password, salt);

  return `${prefix}${salt}$${key.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  if (!storedHash.startsWith(prefix)) {
    return false;
  }

  const [salt, hash, extra] = storedHash.slice(prefix.length).split("$");

  if (
    !salt || !/^[0-9a-f]{32}$/.test(salt) ||
    !hash || !/^[0-9a-f]{128}$/.test(hash) ||
    extra !== undefined
  ) {
    return false;
  }

  const candidate = await deriveKey(password, salt);
  return timingSafeEqual(candidate, Buffer.from(hash, "hex"));
}