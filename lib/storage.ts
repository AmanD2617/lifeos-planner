import { readBackup, serializeBackup } from './client';
import type { Plan } from './contract';
import { maxBodyBytes } from './server/validation';

const utf8 = new TextEncoder();

export function usage(plan: Plan) {
  const bytes = utf8.encode(JSON.stringify({ revision: 2147483646, data: plan })).length;
  return {
    bytes,
    percent: (100 * bytes) / maxBodyBytes,
    days: Object.keys(plan.days).length,
    jobs: plan.jobs.length,
    tasks: Object.values(plan.days).reduce((n, d) => n + (d.custom?.length ?? 0), 0),
    trash: plan.trash?.length ?? 0,
    readings: plan.readings?.length ?? 0,
  };
}

export type PlanUsage = ReturnType<typeof usage>;

export type PlanComparison = {
  current: PlanUsage;
  incoming: PlanUsage;
  cleanupDowngraded: boolean;
};

export function comparePlans(
  current: Plan,
  incoming: Plan,
  rawHadAuto?: boolean,
): PlanComparison {
  return {
    current: usage(current),
    incoming: usage(incoming),
    cleanupDowngraded: rawHadAuto ?? incoming.cleanup === 'auto',
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

const magic = utf8.encode('LifeOS1:');

async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (password.length < 12) throw Error('Use a longer passphrase');
  const base = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(plan: Plan, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: magic },
    await key(password, salt),
    utf8.encode(serializeBackup(plan)),
  );
  return new Blob([magic, salt, iv, payload], { type: 'application/octet-stream' });
}

export async function inspectBackupWithMeta(
  file: File,
  password: string,
): Promise<{ plan: Plan; cleanupDowngraded: boolean }> {
  if (file.size > 2 * maxBodyBytes) throw Error('Oversize');
  let text: string;
  if (file.name.toLowerCase().endsWith('.lifeos')) {
    const b = new Uint8Array(await file.arrayBuffer());
    if (b.length < 52 || !magic.every((v, i) => v === b[i])) throw Error('Invalid header');
    const clear = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b.slice(24, 36), additionalData: magic },
      await key(password, b.slice(8, 24)),
      b.slice(36),
    );
    text = new TextDecoder('utf-8', { fatal: true }).decode(clear);
  } else {
    text = await file.text();
  }
  let cleanupDowngraded = false;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && (parsed as Record<string, unknown>).cleanup === 'auto') {
      cleanupDowngraded = true;
    }
  } catch {
    // readBackup will throw the parse error
  }
  const plan = readBackup(text);
  if (usage(plan).bytes > maxBodyBytes) throw Error('Too large');
  return { plan, cleanupDowngraded };
}

export async function inspectBackup(file: File, password: string) {
  return (await inspectBackupWithMeta(file, password)).plan;
}
