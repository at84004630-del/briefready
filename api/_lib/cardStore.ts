import { get, head, put } from '@vercel/blob';
import type { SharedCardStoredRecord } from '../../src/shared/cardShareTypes';

export interface StoredRecordSnapshot {
  record: SharedCardStoredRecord;
  etag?: string;
}

export interface CardStoreAdapter {
  create(record: SharedCardStoredRecord, ttlDays: number): Promise<void>;
  get(token: string, options?: { forWrite?: boolean }): Promise<StoredRecordSnapshot | null>;
  save(record: SharedCardStoredRecord, ttlDays: number, expectedEtag?: string): Promise<void>;
}

export class CardStorePreconditionError extends Error {
  constructor(message = 'Concurrent update detected') {
    super(message);
    this.name = 'CardStorePreconditionError';
  }
}

export class CardStoreNotConfiguredError extends Error {
  constructor(message = 'Share storage is not configured in this environment.') {
    super(message);
    this.name = 'CardStoreNotConfiguredError';
  }
}

function blobPath(token: string): string {
  return `cards/${token}.json`;
}

export function createMemoryCardStore(
  backingMap = new Map<string, { json: string; version: number; expiresAtMs: number }>()
): CardStoreAdapter {
  return {
    async create(record, ttlDays) {
      if (backingMap.has(record.token)) {
        throw new CardStorePreconditionError('Card token already exists');
      }
      backingMap.set(record.token, {
        json: JSON.stringify(record),
        version: 1,
        expiresAtMs: Date.now() + ttlDays * 86_400_000,
      });
    },

    async get(token) {
      const entry = backingMap.get(token);
      if (!entry) return null;
      if (Date.now() > entry.expiresAtMs) {
        backingMap.delete(token);
        return null;
      }
      return {
        record: JSON.parse(entry.json) as SharedCardStoredRecord,
        etag: String(entry.version),
      };
    },

    async save(record, ttlDays, expectedEtag) {
      const existing = backingMap.get(record.token);
      if (expectedEtag && existing && String(existing.version) !== expectedEtag) {
        throw new CardStorePreconditionError();
      }
      const nextVersion = (existing?.version ?? 0) + 1;
      backingMap.set(record.token, {
        json: JSON.stringify(record),
        version: nextVersion,
        expiresAtMs: Math.max(existing?.expiresAtMs ?? 0, Date.now() + ttlDays * 86_400_000),
      });
    },
  };
}

export function createBlobCardStore(): CardStoreAdapter {
  return {
    async create(record, ttlDays) {
      await put(blobPath(record.token), JSON.stringify(record), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: 'application/json',
        cacheControlMaxAge: 60,
        ttlDays,
      });
    },

    async get(token, options) {
      const res = await get(blobPath(token), {
        access: 'private',
        useCache: false,
      });
      if (!res || res.statusCode !== 200) return null;

      if (options?.forWrite) {
        // Control-plane head() returns the canonical un-compressed storage ETag required by ifMatch on >1KB gzipped blobs
        const [text, meta] = await Promise.all([
          new Response(res.stream).text(),
          head(res.blob.url),
        ]);
        return {
          record: JSON.parse(text) as SharedCardStoredRecord,
          etag: meta.etag,
        };
      }

      const text = await new Response(res.stream).text();
      return {
        record: JSON.parse(text) as SharedCardStoredRecord,
        etag: res.blob.etag,
      };
    },

    async save(record, ttlDays, expectedEtag) {
      try {
        await put(blobPath(record.token), JSON.stringify(record), {
          access: 'private',
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/json',
          cacheControlMaxAge: 60,
          ifMatch: expectedEtag,
          ttlDays,
        });
      } catch (err) {
        if (err instanceof Error && /precondition/i.test(err.name + ' ' + err.message)) {
          throw new CardStorePreconditionError(err.message);
        }
        throw err;
      }
    },
  };
}

export function isBlobStoreConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL_OIDC_TOKEN);
}

export function resolveConfiguredCardStore(): CardStoreAdapter {
  if (!isBlobStoreConfigured()) {
    throw new CardStoreNotConfiguredError();
  }
  return createBlobCardStore();
}
