import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const TAG_BYTES = 16;
const KEY_ID_RE = /^[A-Za-z0-9]{1,16}$/;

export type KeyRing = ReadonlyMap<string, Buffer>;

export function parseKeyRing(spec: string): KeyRing {
  const ring = new Map<string, Buffer>();
  const entries = spec.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  for (const entry of entries) {
    const sep = entry.indexOf(':');
    if (sep <= 0) throw new Error('ENCRYPTION_KEYS: formato atteso "id:chiaveBase64[,id:chiaveBase64]"');
    const id = entry.slice(0, sep);
    const key = Buffer.from(entry.slice(sep + 1), 'base64');
    if (!KEY_ID_RE.test(id)) throw new Error(`ENCRYPTION_KEYS: id chiave non valido "${id}"`);
    if (key.length !== KEY_BYTES) throw new Error(`ENCRYPTION_KEYS: la chiave "${id}" deve essere di 32 byte`);
    if (ring.has(id)) throw new Error(`ENCRYPTION_KEYS: id chiave duplicato "${id}"`);
    ring.set(id, key);
  }
  if (ring.size === 0) throw new Error('ENCRYPTION_KEYS: nessuna chiave configurata');
  return ring;
}

export interface FieldCipher {
  encrypt(plain: string, context: string): string;
  decrypt(payload: string, context: string): string;
  /** true se il dato è cifrato con la chiave attiva (serve alla rotazione). */
  isCurrent(payload: string): boolean;
}

export function createFieldCipher(ring: KeyRing, activeKeyId: string): FieldCipher {
  const activeKey = ring.get(activeKeyId);
  if (!activeKey) throw new Error(`ENCRYPTION_ACTIVE_KEY_ID "${activeKeyId}" non presente in ENCRYPTION_KEYS`);

  return {
    encrypt(plain, context) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, activeKey, iv, { authTagLength: TAG_BYTES });
      cipher.setAAD(Buffer.from(context, 'utf8'));
      const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return [`v${activeKeyId}`, iv.toString('base64'), ciphertext.toString('base64'), cipher.getAuthTag().toString('base64')].join(':');
    },

    decrypt(payload, context) {
      const parts = payload.split(':');
      const [version, ivB64, ctB64, tagB64] = parts;
      if (parts.length !== 4 || !version?.startsWith('v') || ivB64 === undefined || ctB64 === undefined || tagB64 === undefined) {
        throw new Error('Dato cifrato malformato');
      }
      const keyId = version.slice(1);
      const key = ring.get(keyId);
      if (!key) throw new Error(`Chiave di cifratura "${keyId}" non disponibile`);
      const tag = Buffer.from(tagB64, 'base64');
      if (tag.length !== TAG_BYTES) throw new Error('Tag di autenticazione non valido');
      const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64'), { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(context, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
    },

    isCurrent(payload) {
      return payload.startsWith(`v${activeKeyId}:`);
    },
  };
}
