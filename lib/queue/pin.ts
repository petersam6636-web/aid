const PIN_HASH_ITERATIONS = 120_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function decodeHex(value: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function copyArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

export function normalizeQueueName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export async function hashQueuePin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: PIN_HASH_ITERATIONS,
    },
    key,
    256,
  );

  return `pbkdf2_sha256$${PIN_HASH_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(
    new Uint8Array(bits),
  )}`;
}

export async function verifyQueuePin(
  pin: string,
  storedHash: string,
): Promise<boolean> {
  const [algorithm, iterationValue, saltHex, digestHex] = storedHash.split("$");
  if (algorithm !== "pbkdf2_sha256") return false;

  const iterations = Number(iterationValue);
  const salt = saltHex ? decodeHex(saltHex) : null;
  const expected = digestHex ? decodeHex(digestHex) : null;
  if (
    !Number.isInteger(iterations) ||
    iterations < 10_000 ||
    iterations > 500_000 ||
    !salt ||
    !expected ||
    expected.length !== 32
  ) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: copyArrayBuffer(salt),
        iterations,
      },
      key,
      expected.length * 8,
    ),
  );

  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= (expected[index] ?? 0) ^ (derived[index] ?? 0);
  }
  return mismatch === 0;
}
