import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { LogoMime } from '@stackpos/core';
import type { Env } from '../config/env.js';

/** Every storage call gives up after this long in total (spec 0005, Configuration required). */
export const STORAGE_TIMEOUT_MS = 5_000;

/** The bucket is not configured, did not answer in time, or refused the call. */
export class StorageUnavailableError extends Error {
  override readonly name = 'StorageUnavailableError';
}

/** Where logos live: S3 compatible object storage, or nothing when the deployment has none. */
export interface LogoStore {
  /** False when no storage is configured; uploads then answer 503. */
  readonly available: boolean;
  /** Stores the bytes under a new, never reused key. Throws `StorageUnavailableError`. */
  put(key: string, bytes: Uint8Array, mime: LogoMime): Promise<void>;
  /** Deletes an object. Throws `StorageUnavailableError`; callers treat it as best effort. */
  delete(key: string): Promise<void>;
  /** The public URL the dashboard shows the logo from. */
  publicUrl(key: string): string;
}

export const LOGO_STORE = Symbol('LOGO_STORE');

/** The store for a deployment with no `S3_*` variables: the accent and locale keep working. */
export const unconfiguredLogoStore: LogoStore = {
  available: false,
  put: () => Promise.reject(new StorageUnavailableError('Object storage is not configured')),
  delete: () => Promise.reject(new StorageUnavailableError('Object storage is not configured')),
  publicUrl: (key) => key,
};

interface S3Settings {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly publicBaseUrl: string;
}

/** Logos in an S3 compatible bucket (R2, MinIO). Nothing contacts the bucket until the first call. */
export class S3LogoStore implements LogoStore {
  readonly available = true;
  private readonly client: S3Client;

  constructor(private readonly settings: S3Settings) {
    this.client = new S3Client({
      endpoint: settings.endpoint,
      region: settings.region,
      credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
      // R2 and MinIO both take path style requests; virtual hosted buckets need DNS per bucket.
      forcePathStyle: true,
    });
  }

  async put(key: string, bytes: Uint8Array, mime: LogoMime): Promise<void> {
    const command = new PutObjectCommand({
      Bucket: this.settings.bucket,
      Key: key,
      Body: bytes,
      ContentType: mime,
      // Keys are never reused, so a browser may keep a logo for good.
      CacheControl: 'public, max-age=31536000, immutable',
    });
    await this.send(() => this.client.send(command, { abortSignal: AbortSignal.timeout(STORAGE_TIMEOUT_MS) }));
  }

  async delete(key: string): Promise<void> {
    const command = new DeleteObjectCommand({ Bucket: this.settings.bucket, Key: key });
    await this.send(() => this.client.send(command, { abortSignal: AbortSignal.timeout(STORAGE_TIMEOUT_MS) }));
  }

  publicUrl(key: string): string {
    return `${this.settings.publicBaseUrl}${key}`;
  }

  private async send(call: () => Promise<unknown>): Promise<void> {
    try {
      await call();
    } catch (error) {
      throw new StorageUnavailableError(error instanceof Error ? error.message : String(error), { cause: error });
    }
  }
}

/** The store the env describes: S3 when all five required variables are set, otherwise none. */
export function logoStoreFor(env: Env): LogoStore {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_BASE_URL } = env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY || !S3_PUBLIC_BASE_URL) {
    return unconfiguredLogoStore;
  }
  return new S3LogoStore({
    endpoint: S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: S3_BUCKET,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
    publicBaseUrl: S3_PUBLIC_BASE_URL,
  });
}
