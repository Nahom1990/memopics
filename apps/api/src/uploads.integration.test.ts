import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { createDatabase, type DatabaseHandle } from "@photobook/db";
import type { TestDatabase } from "@photobook/db/test-utils";
import { migrateUp, type MigrationClient } from "@photobook/db/migrate";
import { seedDatabase } from "@photobook/db/seed";
import { templateAssetVersions, templateAssets } from "@photobook/db/schema";
import { eq } from "drizzle-orm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const enabled = process.env.RUN_POSTGRES_INTEGRATION === "true";
const bucketNames = ["luma-originals", "luma-derivatives", "luma-renders"] as const;

function cookieFrom(response: { headers: Record<string, unknown> }, name: string): string {
  const header = response.headers["set-cookie"];
  const values = Array.isArray(header) ? header : [header];
  for (const value of values) {
    const match = typeof value === "string" ? new RegExp(`${name}=([^;]+)`).exec(value) : null;
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  throw new Error(`No ${name} cookie in response`);
}

describe.skipIf(!enabled)("multipart uploads against PostgreSQL, MinIO and Valkey", () => {
  let postgres: Awaited<ReturnType<PostgreSqlContainer["start"]>>;
  let minio: StartedTestContainer;
  let valkey: StartedTestContainer;
  let handle: DatabaseHandle;
  let app: FastifyInstance;

  beforeAll(async () => {
    [postgres, minio, valkey] = await Promise.all([
      new PostgreSqlContainer("postgres:16-alpine")
        .withDatabase("luma_uploads_integration")
        .withUsername("luma")
        .withPassword("luma_uploads_integration")
        .start(),
      new GenericContainer("minio/minio:latest")
        .withExposedPorts(9000)
        .withEnvironment({
          MINIO_ROOT_USER: "luma_uploads",
          MINIO_ROOT_PASSWORD: "luma_uploads_secret",
        })
        .withCommand(["server", "/data"])
        .withWaitStrategy(Wait.forHttp("/minio/health/live", 9000).withStartupTimeout(60_000))
        .start(),
      new GenericContainer("valkey/valkey:8-alpine")
        .withExposedPorts(6379)
        .withWaitStrategy(
          Wait.forLogMessage("Ready to accept connections", 1).withStartupTimeout(30_000),
        )
        .start(),
    ]);

    const endpoint = `http://${minio.getHost()}:${minio.getMappedPort(9000)}`;
    process.env.S3_ENDPOINT = endpoint;
    process.env.S3_PUBLIC_ENDPOINT = endpoint;
    process.env.S3_REGION = "us-east-1";
    process.env.S3_ACCESS_KEY_ID = "luma_uploads";
    process.env.S3_SECRET_ACCESS_KEY = "luma_uploads_secret";
    process.env.S3_BUCKET_ORIGINALS = bucketNames[0];
    process.env.S3_BUCKET_DERIVATIVES = bucketNames[1];
    process.env.S3_BUCKET_RENDERS = bucketNames[2];
    process.env.S3_FORCE_PATH_STYLE = "true";
    process.env.VALKEY_URL = `redis://${valkey.getHost()}:${valkey.getMappedPort(6379)}`;
    process.env.CORS_ORIGINS = "http://127.0.0.1:3000";
    process.env.AUTH_SECRET = "uploads-integration-secret-at-least-32-characters";
    process.env.NODE_ENV = "test";

    const s3 = new S3Client({
      endpoint,
      region: "us-east-1",
      forcePathStyle: true,
      credentials: {
        accessKeyId: "luma_uploads",
        secretAccessKey: "luma_uploads_secret",
      },
    });
    for (const bucket of bucketNames) {
      await s3.send(new CreateBucketCommand({ Bucket: bucket }));
    }
    s3.destroy();

    handle = createDatabase(postgres.getConnectionUri());
    const client: MigrationClient = {
      query: async <T>(text: string, values?: unknown[]) =>
        (await handle.pool.query(text, values)) as unknown as { rows: T[] },
      exec: async (sql: string) => handle.pool.query(sql),
    };
    await migrateUp(client);
    await seedDatabase(handle.db);

    // Import after the environment points at the containers. The API parses
    // env once at module load, before the test runtime starts.
    const { buildApp } = await import("./app");
    app = await buildApp({ db: handle.db, logger: false });
    await app.ready();
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await handle?.close();
    await Promise.all([postgres?.stop(), minio?.stop(), valkey?.stop()]);
  }, 90_000);

  async function createGuestProject(): Promise<{
    projectId: string;
    guestToken: string;
  }> {
    const response = await app.inject({
      method: "POST",
      url: "/v1/projects",
      headers: { "idempotency-key": `project-${crypto.randomUUID()}` },
      payload: {
        templateSlug: "custom-blank-classic",
        config: { size: "20x20", binding: "hardcover", cover: "photo-wrap", pageCount: 24 },
      },
    });
    expect(response.statusCode).toBe(201);
    return {
      projectId: response.json<{ id: string }>().id,
      guestToken: cookieFrom(response, "luma_guest"),
    };
  }

  it("uploads a multipart object, completes it and hides it from another guest", async () => {
    const owner = await createGuestProject();
    const other = await createGuestProject();
    const body = Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082",
      "hex",
    );
    const init = await app.inject({
      method: "POST",
      url: `/v1/projects/${owner.projectId}/uploads`,
      headers: {
        cookie: `luma_guest=${owner.guestToken}`,
        "idempotency-key": `upload-${crypto.randomUUID()}`,
      },
      payload: { filename: "holiday.png", mimeType: "image/png", sizeBytes: body.length },
    });
    expect(init.statusCode).toBe(201);
    const created = init.json<{
      uploadId: string;
      photoId: string;
      parts: Array<{ partNumber: number; url: string }>;
    }>();
    expect(created.parts).toHaveLength(1);

    const part = created.parts[0];
    if (!part) throw new Error("Missing presigned part");
    const put = await fetch(part.url, {
      method: "PUT",
      headers: { "content-type": "image/png" },
      body,
    });
    expect(put.ok).toBe(true);

    const complete = await app.inject({
      method: "POST",
      url: `/v1/projects/${owner.projectId}/uploads/${created.uploadId}/complete`,
      headers: { cookie: `luma_guest=${owner.guestToken}` },
      payload: { parts: [] },
    });
    expect(complete.statusCode).toBe(200);
    expect(complete.json<{ photo: { id: string; state: string } }>().photo).toMatchObject({
      id: created.photoId,
      state: "processing",
    });

    const photos = await app.inject({
      method: "GET",
      url: `/v1/projects/${owner.projectId}/photos`,
      headers: { cookie: `luma_guest=${owner.guestToken}` },
    });
    expect(photos.statusCode).toBe(200);
    expect(photos.json<{ items: Array<{ id: string }> }>().items.map((photo) => photo.id)).toEqual([
      created.photoId,
    ]);

    const idorRead = await app.inject({
      method: "GET",
      url: `/v1/projects/${owner.projectId}/photos`,
      headers: { cookie: `luma_guest=${other.guestToken}` },
    });
    expect(idorRead.statusCode).toBe(404);

    const idorDelete = await app.inject({
      method: "DELETE",
      url: `/v1/photos/${created.photoId}`,
      headers: { cookie: `luma_guest=${other.guestToken}` },
    });
    expect(idorDelete.statusCode).toBe(404);

    const idorUpload = await app.inject({
      method: "POST",
      url: `/v1/projects/${owner.projectId}/uploads`,
      headers: {
        cookie: `luma_guest=${other.guestToken}`,
        "idempotency-key": `upload-${crypto.randomUUID()}`,
      },
      payload: { filename: "intruder.png", mimeType: "image/png", sizeBytes: body.length },
    });
    expect(idorUpload.statusCode).toBe(404);
  });
  it("uploads an asset library file, completes it and serves signed derivatives", async () => {
    const { signInUser } = await import("./test-helpers");
    const admin = await signInUser(handle as unknown as TestDatabase, {
      role: "admin",
      twoFactorEnabled: true,
    });
    const origin = "http://127.0.0.1:3000";
    const body = Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082",
      "hex",
    );

    const init = await app.inject({
      method: "POST",
      url: "/v1/admin/assets/uploads",
      headers: { cookie: admin.cookie, origin, "content-type": "application/json" },
      payload: {
        filename: "template-sample.png",
        mimeType: "image/png",
        sizeBytes: body.length,
        name: "Template sample",
        kind: "sample_photo",
        licence: "CC0 1.0",
        tags: ["paper"],
        publicUse: true,
      },
    });
    expect(init.statusCode).toBe(201);
    const upload = init.json<{
      assetId: string;
      uploadId: string;
      version: number;
      parts: Array<{ partNumber: number; url: string }>;
    }>();
    const part = upload.parts[0];
    if (!part) throw new Error("Missing presigned asset part");
    const put = await fetch(part.url, {
      method: "PUT",
      headers: { "content-type": "image/png" },
      body,
    });
    expect(put.ok).toBe(true);

    const complete = await app.inject({
      method: "POST",
      url: `/v1/admin/assets/uploads/${upload.uploadId}/complete`,
      headers: { cookie: admin.cookie, origin },
      payload: { parts: [] },
    });
    expect(complete.statusCode).toBe(200);
    expect(complete.json().processingState).toBe("processing");

    const [version] = await handle.db
      .select()
      .from(templateAssetVersions)
      .where(eq(templateAssetVersions.assetId, upload.assetId));
    if (!version) throw new Error("Missing asset version");
    const bucket = process.env.S3_BUCKET_ORIGINALS ?? "luma-originals";
    await handle.db
      .update(templateAssets)
      .set({
        processingState: "ready",
        storageBucket: bucket,
        storageKey: version.objectKey,
        widthPx: 1,
        heightPx: 1,
        derivatives: {
          thumb: {
            bucket,
            key: version.objectKey,
            mimeType: "image/png",
            width: 1,
            height: 1,
            sizeBytes: body.length,
          },
        },
      })
      .where(eq(templateAssets.id, upload.assetId));

    const detail = await app.inject({
      method: "GET",
      url: `/v1/admin/assets/${upload.assetId}`,
      headers: { cookie: admin.cookie },
    });
    expect(detail.statusCode).toBe(200);
    const asset = detail.json<{
      asset: { thumbUrl: string; processingState: string; licence: string };
    }>().asset;
    expect(asset.processingState).toBe("ready");
    expect(asset.licence).toBe("CC0 1.0");
    expect(asset.thumbUrl).toContain("X-Amz-Signature");
    const signed = await fetch(asset.thumbUrl);
    expect(signed.ok).toBe(true);
    expect(signed.headers.get("content-type")).toContain("image/png");

    const customer = await signInUser(handle as unknown as TestDatabase, { role: "customer" });
    const denied = await app.inject({
      method: "GET",
      url: "/v1/admin/assets",
      headers: { cookie: customer.cookie },
    });
    expect(denied.statusCode).toBe(403);
  });
});
