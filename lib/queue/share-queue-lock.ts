"use client";

export type ShareQueueLockRecord = {
  locked: boolean;
  salt: string | null;
  passwordHash: string | null;
  updatedAt: string;
};

const STORAGE_PREFIX = "buzaid:share-queue-lock:";

function getStorageKey(projectId: string): string {
  return `${STORAGE_PREFIX}${projectId}`;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

export function readShareQueueLock(projectId: string): ShareQueueLockRecord | null {
  if (typeof window === "undefined" || !projectId) return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ShareQueueLockRecord>;
    if (typeof parsed !== "object" || parsed === null) return null;
    if (typeof parsed.locked !== "boolean") return null;
    return {
      locked: parsed.locked,
      salt: typeof parsed.salt === "string" ? parsed.salt : null,
      passwordHash: typeof parsed.passwordHash === "string" ? parsed.passwordHash : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
}

export async function saveShareQueueLock(
  projectId: string,
  password: string,
): Promise<ShareQueueLockRecord> {
  if (typeof window === "undefined") {
    throw new Error("Lock settings can only be saved in the browser.");
  }
  const salt = generateSalt();
  const passwordHash = await hashPassword(password, salt);
  const record: ShareQueueLockRecord = {
    locked: true,
    salt,
    passwordHash,
    updatedAt: new Date().toISOString(),
  };
  window.localStorage.setItem(getStorageKey(projectId), JSON.stringify(record));
  return record;
}

export function clearShareQueueLock(projectId: string): void {
  if (typeof window === "undefined" || !projectId) return;
  try {
    window.localStorage.removeItem(getStorageKey(projectId));
  } catch {
    // Ignore storage errors
  }
}

export async function verifyShareQueuePassword(
  projectId: string,
  password: string,
): Promise<boolean> {
  const record = readShareQueueLock(projectId);
  if (!record || !record.locked || !record.salt || !record.passwordHash) {
    return false;
  }
  const candidateHash = await hashPassword(password, record.salt);
  return constantTimeEqual(candidateHash, record.passwordHash);
}
