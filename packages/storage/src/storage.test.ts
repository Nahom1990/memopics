import { S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  S3ObjectStorage,
  createStorage,
  derivativeKey,
  originalKey,
  projectDerivativePrefix,
  projectPrefix,
} from "./storage";

const mocks = vi.hoisted(() => ({ send: vi.fn() }));
let sendSpy: ReturnType<typeof vi.spyOn>;

function storage(publicEndpoint = "http://localhost:9000") {
  return new S3ObjectStorage({
    endpoint: "http://minio:9000",
    publicEndpoint,
    region: "us-east-1",
    accessKeyId: "test-access-key",
    secretAccessKey: "test-secret-key",
    forcePathStyle: true,
    originalsBucket: "luma-originals",
    derivativesBucket: "luma-derivatives",
    rendersBucket: "luma-renders",
  });
}

beforeEach(() => {
  mocks.send.mockReset();
  sendSpy = vi.spyOn(S3Client.prototype, "send").mockImplementation(mocks.send as never);
});

afterEach(() => {
  sendSpy.mockRestore();
});

describe("S3ObjectStorage signing", () => {
  it("signs upload parts for the exact key, part, size and expiry", async () => {
    const url = new URL(
      await storage().signPart({
        bucket: "luma-originals",
        key: "originals/project-id/photo-id.jpg",
        uploadId: "s3-upload-id",
        partNumber: 3,
        sizeBytes: 6 * 1024 * 1024,
        expiresInSeconds: 600,
      }),
    );

    expect(url.origin).toBe("http://localhost:9000");
    expect(url.pathname).toBe("/luma-originals/originals/project-id/photo-id.jpg");
    expect(url.searchParams.get("partNumber")).toBe("3");
    expect(url.searchParams.get("uploadId")).toBe("s3-upload-id");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-length");
    expect([...url.searchParams.keys()].some((key) => key.toLowerCase().includes("checksum"))).toBe(
      false,
    );
  });

  it("signs browser derivative reads against the public endpoint", async () => {
    const url = new URL(
      await storage().signedGetUrl({
        bucket: "luma-derivatives",
        key: "derivatives/project-id/photo-id/preview.webp",
        expiresInSeconds: 300,
        responseContentDisposition: "inline",
      }),
    );

    expect(url.origin).toBe("http://localhost:9000");
    expect(url.pathname).toBe("/luma-derivatives/derivatives/project-id/photo-id/preview.webp");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("response-content-disposition")).toBe("inline");
  });

  it("uses the internal endpoint for signed reads when no public endpoint is configured", async () => {
    const url = new URL(
      await storage("http://minio:9000").signedGetUrl({
        bucket: "luma-derivatives",
        key: "derivatives/project-id/photo-id/thumb.webp",
      }),
    );

    expect(url.origin).toBe("http://minio:9000");
  });
});

describe("S3ObjectStorage operations", () => {
  it("creates, completes and aborts multipart uploads", async () => {
    const store = storage();
    mocks.send.mockResolvedValueOnce({ UploadId: "s3-upload-id" });
    await expect(
      store.createMultipartUpload({
        bucket: "luma-originals",
        key: "originals/p/photo.jpg",
        mimeType: "image/jpeg",
        metadata: { projectId: "p" },
      }),
    ).resolves.toEqual({ uploadId: "s3-upload-id" });
    expect(mocks.send.mock.calls[0]?.[0]).toMatchObject({
      input: {
        Bucket: "luma-originals",
        Key: "originals/p/photo.jpg",
        ContentType: "image/jpeg",
        Metadata: { projectId: "p" },
      },
    });

    mocks.send.mockResolvedValueOnce({});
    await store.completeMultipartUpload({
      bucket: "luma-originals",
      key: "originals/p/photo.jpg",
      uploadId: "s3-upload-id",
      parts: [
        { partNumber: 2, etag: '"two"' },
        { partNumber: 1, etag: '"one"' },
      ],
    });
    expect(mocks.send.mock.calls[1]?.[0]).toMatchObject({
      input: {
        MultipartUpload: {
          Parts: [
            { PartNumber: 1, ETag: '"one"' },
            { PartNumber: 2, ETag: '"two"' },
          ],
        },
      },
    });

    mocks.send.mockResolvedValueOnce({});
    await store.abortMultipartUpload({
      bucket: "luma-originals",
      key: "originals/p/photo.jpg",
      uploadId: "s3-upload-id",
    });
    expect(mocks.send.mock.calls[2]?.[0]).toMatchObject({ input: { UploadId: "s3-upload-id" } });
  });

  it("rejects a multipart upload without an S3 upload id", async () => {
    mocks.send.mockResolvedValueOnce({});
    await expect(
      storage().createMultipartUpload({
        bucket: "luma-originals",
        key: "originals/p/photo.jpg",
        mimeType: "image/jpeg",
      }),
    ).rejects.toThrow("S3 did not return an upload id.");
  });

  it("lists all multipart parts across pages", async () => {
    mocks.send
      .mockResolvedValueOnce({
        Parts: [{ PartNumber: 1, ETag: '"one"' }, { ETag: '"missing-number"' }],
        IsTruncated: true,
        NextPartNumberMarker: "1",
      })
      .mockResolvedValueOnce({ Parts: [{ PartNumber: 2, ETag: '"two"' }], IsTruncated: false });

    await expect(
      storage().listParts({
        bucket: "luma-originals",
        key: "originals/p/photo.jpg",
        uploadId: "s3-upload-id",
      }),
    ).resolves.toEqual([
      { partNumber: 1, etag: '"one"' },
      { partNumber: 2, etag: '"two"' },
    ]);
    expect(mocks.send.mock.calls[1]?.[0]).toMatchObject({
      input: { PartNumberMarker: "1" },
    });
  });

  it("puts, reads, heads and deletes one object", async () => {
    const store = storage();
    mocks.send.mockResolvedValueOnce({});
    await store.putObject({
      bucket: "luma-derivatives",
      key: "derivatives/p/photo/thumb.webp",
      body: new Uint8Array([1, 2, 3]),
      mimeType: "image/webp",
      metadata: { photoId: "photo" },
    });
    expect(mocks.send.mock.calls[0]?.[0]).toMatchObject({
      input: {
        Body: new Uint8Array([1, 2, 3]),
        ContentType: "image/webp",
        Metadata: { photoId: "photo" },
      },
    });

    mocks.send.mockResolvedValueOnce({
      Body: { transformToByteArray: async () => new Uint8Array([4, 5]) },
    });
    await expect(
      store.getObject({ bucket: "luma-derivatives", key: "derivatives/p/photo/thumb.webp" }),
    ).resolves.toEqual(new Uint8Array([4, 5]));

    mocks.send.mockResolvedValueOnce({});
    await expect(
      store.getObject({ bucket: "luma-derivatives", key: "derivatives/p/photo/thumb.webp" }),
    ).rejects.toThrow("S3 object has no body.");

    mocks.send.mockResolvedValueOnce({ ContentLength: 1234, ContentType: "image/webp" });
    await expect(
      store.headObject({ bucket: "luma-derivatives", key: "derivatives/p/photo/thumb.webp" }),
    ).resolves.toEqual({ sizeBytes: 1234, mimeType: "image/webp" });

    mocks.send.mockResolvedValueOnce({});
    await store.deleteObject("luma-derivatives", "derivatives/p/photo/thumb.webp");
    expect(mocks.send.mock.calls.at(-1)?.[0]).toMatchObject({
      input: { Bucket: "luma-derivatives", Key: "derivatives/p/photo/thumb.webp" },
    });
  });

  it("returns empty head metadata when S3 omits fields", async () => {
    mocks.send.mockResolvedValueOnce({});
    await expect(
      storage().headObject({ bucket: "luma-derivatives", key: "derivatives/p/photo/thumb.webp" }),
    ).resolves.toEqual({ sizeBytes: 0, mimeType: null });
  });

  it("deletes every object under a prefix across pages", async () => {
    mocks.send
      .mockResolvedValueOnce({
        Contents: [{ Key: "originals/p/a.jpg" }, { Key: "originals/p/b.jpg" }],
        IsTruncated: true,
        NextContinuationToken: "next",
      })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        Contents: [{ Key: "originals/p/c.jpg" }, {}],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({});

    await expect(storage().deletePrefix("luma-originals", "originals/p/")).resolves.toBe(3);
    expect(mocks.send.mock.calls[1]?.[0]).toMatchObject({
      input: { Delete: { Objects: [{ Key: "originals/p/a.jpg" }, { Key: "originals/p/b.jpg" }] } },
    });
    expect(mocks.send.mock.calls[2]?.[0]).toMatchObject({
      input: { ContinuationToken: "next" },
    });
  });

  it("creates storage and stable object keys", () => {
    expect(createStorage).toBeTypeOf("function");
    expect(originalKey("project", "photo", "jpg")).toBe("originals/project/photo.jpg");
    expect(derivativeKey("project", "photo", "preview")).toBe(
      "derivatives/project/photo/preview.webp",
    );
    expect(projectPrefix("project")).toBe("originals/project/");
    expect(projectDerivativePrefix("project")).toBe("derivatives/project/");
  });
});
