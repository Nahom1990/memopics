import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export interface StorageConfig {
  /** Internal endpoint used by the API and worker. */
  endpoint: string;
  /**
   * Browser-reachable endpoint used only to sign URLs. Defaults to `endpoint`
   * for deployments where one endpoint serves both roles. Local Docker uses
   * the internal MinIO hostname for S3 calls and localhost for browser PUTs.
   */
  publicEndpoint?: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  originalsBucket: string;
  derivativesBucket: string;
  rendersBucket: string;
}

export interface MultipartInit {
  bucket: string;
  key: string;
  mimeType: string;
  metadata?: Record<string, string>;
}

export interface SignedPart {
  partNumber: number;
  url: string;
  sizeBytes: number;
}

export interface UploadedPart {
  partNumber: number;
  etag: string;
}

export interface ObjectStorage {
  createMultipartUpload(input: MultipartInit): Promise<{ uploadId: string }>;
  signPart(input: {
    bucket: string;
    key: string;
    uploadId: string;
    partNumber: number;
    sizeBytes: number;
    expiresInSeconds?: number;
  }): Promise<string>;
  completeMultipartUpload(input: {
    bucket: string;
    key: string;
    uploadId: string;
    parts: UploadedPart[];
  }): Promise<void>;
  abortMultipartUpload(input: { bucket: string; key: string; uploadId: string }): Promise<void>;
  listParts(input: { bucket: string; key: string; uploadId: string }): Promise<UploadedPart[]>;
  putObject(input: {
    bucket: string;
    key: string;
    body: Uint8Array | Buffer;
    mimeType: string;
    metadata?: Record<string, string>;
  }): Promise<void>;
  getObject(input: { bucket: string; key: string }): Promise<Uint8Array>;
  signedGetUrl(input: {
    bucket: string;
    key: string;
    expiresInSeconds?: number;
    responseContentDisposition?: string;
  }): Promise<string>;
  deleteObject(bucket: string, key: string): Promise<void>;
  deletePrefix(bucket: string, prefix: string): Promise<number>;
  headObject(input: {
    bucket: string;
    key: string;
  }): Promise<{ sizeBytes: number; mimeType: string | null }>;
}

function clientFor(config: StorageConfig): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    // Browser PUTs send the real body. SDK-managed CRC32 placeholders would
    // sign an empty checksum into the URL and fail on the client.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

export class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;
  private readonly presignClient: S3Client;

  constructor(config: StorageConfig) {
    this.client = clientFor(config);
    this.presignClient =
      config.publicEndpoint && config.publicEndpoint !== config.endpoint
        ? clientFor({ ...config, endpoint: config.publicEndpoint })
        : this.client;
  }

  async createMultipartUpload(input: MultipartInit): Promise<{ uploadId: string }> {
    const result = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.key,
        ContentType: input.mimeType,
        Metadata: input.metadata,
      }),
    );
    if (!result.UploadId) throw new Error("S3 did not return an upload id.");
    return { uploadId: result.UploadId };
  }

  signPart(input: {
    bucket: string;
    key: string;
    uploadId: string;
    partNumber: number;
    sizeBytes: number;
    expiresInSeconds?: number;
  }): Promise<string> {
    return getSignedUrl(
      this.presignClient,
      new UploadPartCommand({
        Bucket: input.bucket,
        Key: input.key,
        UploadId: input.uploadId,
        PartNumber: input.partNumber,
        ContentLength: input.sizeBytes,
      }),
      { expiresIn: input.expiresInSeconds ?? 3600 },
    );
  }

  async completeMultipartUpload(input: {
    bucket: string;
    key: string;
    uploadId: string;
    parts: UploadedPart[];
  }): Promise<void> {
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.key,
        UploadId: input.uploadId,
        MultipartUpload: {
          Parts: input.parts
            .sort((left, right) => left.partNumber - right.partNumber)
            .map((part) => ({ PartNumber: part.partNumber, ETag: part.etag })),
        },
      }),
    );
  }

  async abortMultipartUpload(input: {
    bucket: string;
    key: string;
    uploadId: string;
  }): Promise<void> {
    await this.client.send(
      new AbortMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.key,
        UploadId: input.uploadId,
      }),
    );
  }

  async listParts(input: {
    bucket: string;
    key: string;
    uploadId: string;
  }): Promise<UploadedPart[]> {
    const parts: UploadedPart[] = [];
    let marker: string | undefined;
    do {
      const result = await this.client.send(
        new ListPartsCommand({
          Bucket: input.bucket,
          Key: input.key,
          UploadId: input.uploadId,
          ...(marker ? { PartNumberMarker: marker } : {}),
        }),
      );
      for (const part of result.Parts ?? []) {
        if (part.PartNumber && part.ETag) {
          parts.push({ partNumber: part.PartNumber, etag: part.ETag });
        }
      }
      marker = result.IsTruncated ? result.NextPartNumberMarker : undefined;
    } while (marker);
    return parts;
  }

  async putObject(input: {
    bucket: string;
    key: string;
    body: Uint8Array | Buffer;
    mimeType: string;
    metadata?: Record<string, string>;
  }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: input.bucket,
        Key: input.key,
        Body: input.body,
        ContentType: input.mimeType,
        Metadata: input.metadata,
      }),
    );
  }

  async getObject(input: { bucket: string; key: string }): Promise<Uint8Array> {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: input.bucket, Key: input.key }),
    );
    if (!result.Body) throw new Error("S3 object has no body.");
    return result.Body.transformToByteArray();
  }

  signedGetUrl(input: {
    bucket: string;
    key: string;
    expiresInSeconds?: number;
    responseContentDisposition?: string;
  }): Promise<string> {
    return getSignedUrl(
      this.presignClient,
      new GetObjectCommand({
        Bucket: input.bucket,
        Key: input.key,
        ...(input.responseContentDisposition
          ? { ResponseContentDisposition: input.responseContentDisposition }
          : {}),
      }),
      { expiresIn: input.expiresInSeconds ?? 300 },
    );
  }

  async deleteObject(bucket: string, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  async deletePrefix(bucket: string, prefix: string): Promise<number> {
    let token: string | undefined;
    let deleted = 0;
    do {
      const list = await this.client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ...(token ? { ContinuationToken: token } : {}),
        }),
      );
      const keys = (list.Contents ?? [])
        .map((entry) => entry.Key)
        .filter((key): key is string => Boolean(key));
      if (keys.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
          }),
        );
        deleted += keys.length;
      }
      token = list.IsTruncated ? list.NextContinuationToken : undefined;
    } while (token);
    return deleted;
  }

  async headObject(input: {
    bucket: string;
    key: string;
  }): Promise<{ sizeBytes: number; mimeType: string | null }> {
    const result = await this.client.send(
      new HeadObjectCommand({ Bucket: input.bucket, Key: input.key }),
    );
    return { sizeBytes: result.ContentLength ?? 0, mimeType: result.ContentType ?? null };
  }
}

export function createStorage(config: StorageConfig): S3ObjectStorage {
  return new S3ObjectStorage(config);
}

export function originalKey(projectId: string, photoId: string, extension: string): string {
  return `originals/${projectId}/${photoId}.${extension}`;
}

export function derivativeKey(projectId: string, photoId: string, kind: string): string {
  return `derivatives/${projectId}/${photoId}/${kind}.webp`;
}

export function projectPrefix(projectId: string): string {
  return `originals/${projectId}/`;
}

export function projectDerivativePrefix(projectId: string): string {
  return `derivatives/${projectId}/`;
}
