import { mkdir, realpath, lstat, open, link, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { assert, requireValue, boundedBytes, readBody } from './common.mjs';
export function validateKey(key) {
  assert(typeof key === 'string' && key.length <= 512 && key.split('/').every(part => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part) && !part.endsWith('.') && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)), 'Unsafe artifact key');
  return key;
}
export class LocalArtifactStore {
  constructor({ root, maxBytes = 25 * 1024 * 1024 }) { this.root = resolve(requireValue(root, 'Artifact root')); this.maxBytes = maxBytes; }
  async path(key, create = false) {
    validateKey(key); if (create) await mkdir(this.root, { recursive: true, mode: 0o700 });
    const root = await realpath(this.root); let path = root;
    const parts = key.split('/');
    for (let i = 0; i < parts.length; i++) {
      path = join(path, parts[i]);
      if (create && i < parts.length - 1) await mkdir(path, { recursive: true, mode: 0o700 });
      try { assert(!(await lstat(path)).isSymbolicLink(), 'Symlink artifact paths are forbidden'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return path;
  }
  async put({ key, body, contentType }) {
    requireValue(contentType, 'Content type'); const bytes = boundedBytes(body, this.maxBytes); const path = await this.path(key, true);
    // Publish only a complete file; concurrent readers must never see partial bytes.
    const staged = `${path}.${process.pid}.${randomUUID()}.staging`;
    try {
      const file = await open(staged, 'wx', 0o600);
      try { await file.writeFile(bytes); } finally { await file.close(); }
      await link(staged, path);
    } finally { await rm(staged, { force: true }); }
    return { key, size: bytes.length, contentType };
  }
  async get(key) {
    const path = await this.path(key); const file = await open(path, 'r');
    try { assert((await file.stat()).size <= this.maxBytes, 'Artifact exceeds size limit'); return await file.readFile(); } finally { await file.close(); }
  }
  async url(key) { return pathToFileURL(await this.path(key)).href; }
}
export class S3ArtifactStore {
  constructor({ bucket, region, credentials, endpoint, client, presigner = getSignedUrl, maxBytes = 25 * 1024 * 1024, timeoutMs = 15000, expiresIn = 300 }) {
    requireValue(bucket, 'S3 bucket'); assert(expiresIn > 0 && expiresIn <= 3600, 'Invalid signed URL expiry');
    if (!client) {
      requireValue(region, 'S3 region'); requireValue(credentials?.accessKeyId, 'S3 access key'); requireValue(credentials?.secretAccessKey, 'S3 secret key');
      if (endpoint) assert(new URL(endpoint).protocol === 'https:', 'S3 endpoint must use HTTPS');
    }
    Object.assign(this, { bucket, client: client ?? new S3Client({ region, credentials, endpoint, maxAttempts: 1 }), presigner, maxBytes, timeoutMs, expiresIn });
  }
  async put({ key, body, contentType }) {
    validateKey(key); requireValue(contentType, 'Content type'); const bytes = boundedBytes(body, this.maxBytes);
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: contentType, IfNoneMatch: '*' }), { abortSignal: AbortSignal.timeout(this.timeoutMs) });
    return { key, size: bytes.length, contentType };
  }
  async get(key) {
    validateKey(key); const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }), { abortSignal: AbortSignal.timeout(this.timeoutMs) });
    assert(response.ContentLength === undefined || response.ContentLength <= this.maxBytes, 'Artifact exceeds size limit');
    return readBody(response.Body, this.maxBytes);
  }
  async url(key) { validateKey(key); return this.presigner(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: this.expiresIn }); }
}
