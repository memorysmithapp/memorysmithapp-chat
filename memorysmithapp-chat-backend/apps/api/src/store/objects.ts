/**
 * The bytes of attachments, in the attachments bucket, under the subscription
 * (INV-09). The browser sends them straight to S3 with a presigned POST whose
 * policy fixes their exact size, after the room is taken, so no upload past
 * the storage quota is ever stored (RN-STO-002).
 */

import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface Upload {
  readonly url: string;
  readonly fields: Readonly<Record<string, string>>;
}

export interface Objects {
  presignUpload(key: string, size: number, mediaType: string): Promise<Upload>;
  sizeOf(key: string): Promise<number | undefined>;
  read(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
  downloadUrl(key: string, name: string): Promise<string>;
}

export function s3ObjectsOf(bucket: string, client = new S3Client({})): Objects {
  return {
    async presignUpload(key, size, mediaType) {
      const { url, fields } = await createPresignedPost(client, {
        Bucket: bucket,
        Key: key,
        Conditions: [
          ['content-length-range', size, size],
          ['eq', '$Content-Type', mediaType],
        ],
        Fields: { 'Content-Type': mediaType },
        Expires: 600,
      });
      return { url, fields };
    },
    async sizeOf(key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return head.ContentLength;
      } catch {
        return undefined;
      }
    },
    async read(key) {
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return object.Body!.transformToByteArray();
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async downloadUrl(key, name) {
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentDisposition: `attachment; filename="${name.replace(/["\\\r\n]/g, '_')}"`,
        }),
        { expiresIn: 300 },
      );
    },
  };
}

export class MemoryObjects implements Objects {
  readonly stored = new Map<string, Uint8Array>();
  async presignUpload(key: string, size: number) {
    return { url: 'https://bucket.example', fields: { key, size: String(size) } };
  }
  async sizeOf(key: string) {
    return this.stored.get(key)?.byteLength;
  }
  async read(key: string) {
    return this.stored.get(key) ?? new Uint8Array();
  }
  async delete(key: string) {
    this.stored.delete(key);
  }
  async downloadUrl(key: string) {
    return `https://bucket.example/${key}`;
  }
}
