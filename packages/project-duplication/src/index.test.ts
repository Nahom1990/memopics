import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, type TestDatabase } from "@photobook/db/test-utils";
import {
  documents,
  photoDerivatives,
  photos,
  projectProductConfigs,
  projects,
  users,
} from "@photobook/db/schema";
import {
  cleanFailedDuplication,
  processProjectDuplication,
  type DuplicationStorage,
} from "./index";

class MemoryStorage implements DuplicationStorage {
  objects = new Map<string, Uint8Array>();
  failAfterPuts: number | null = null;
  puts = 0;
  key(bucket: string, key: string) {
    return `${bucket}/${key}`;
  }
  async getObject(input: { bucket: string; key: string }) {
    const value = this.objects.get(this.key(input.bucket, input.key));
    if (!value) throw new Error(`Missing object ${input.key}`);
    return value;
  }
  async putObject(input: { bucket: string; key: string; body: Uint8Array; mimeType: string }) {
    if (this.failAfterPuts !== null && this.puts >= this.failAfterPuts) {
      throw new Error("Simulated worker crash before put");
    }
    this.puts += 1;
    this.objects.set(this.key(input.bucket, input.key), input.body);
  }
  async headObject(input: { bucket: string; key: string }) {
    const body = this.objects.get(this.key(input.bucket, input.key));
    if (!body) throw new Error("NotFound");
    return { sizeBytes: body.byteLength, mimeType: "image/jpeg" };
  }
  async deletePrefix(bucket: string, prefix: string) {
    let n = 0;
    for (const key of [...this.objects.keys()]) {
      if (key.startsWith(`${bucket}/${prefix}`)) {
        this.objects.delete(key);
        n += 1;
      }
    }
    return n;
  }
}

const databases: TestDatabase[] = [];
afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

async function seedProject(db: TestDatabase["db"], title: string) {
  const [user] = await db
    .insert(users)
    .values({ email: `${title}-${crypto.randomUUID()}@luma.test` })
    .returning();
  const [project] = await db
    .insert(projects)
    .values({ userId: user!.id, title, productConfig: {} })
    .returning();
  await db.insert(projectProductConfigs).values({
    projectId: project!.id,
    sizeKey: "20x20",
    bindingKey: "hardcover",
    coverKey: "photo-wrap",
    pageCount: 24,
  });
  const [photo] = await db
    .insert(photos)
    .values({
      projectId: project!.id,
      originalBucket: "luma-originals",
      originalKey: `originals/${project!.id}/${crypto.randomUUID()}.jpg`,
      originalFilename: "photo.jpg",
      originalSizeBytes: 12,
      declaredMimeType: "image/jpeg",
      state: "ready",
    })
    .returning();
  await db.insert(photoDerivatives).values([
    {
      photoId: photo!.id,
      kind: "thumb",
      bucket: "luma-derivatives",
      objectKey: `derivatives/${project!.id}/${photo!.id}/thumb.webp`,
      mimeType: "image/webp",
      width: 320,
      height: 320,
      sizeBytes: 5,
    },
    {
      photoId: photo!.id,
      kind: "preview",
      bucket: "luma-derivatives",
      objectKey: `derivatives/${project!.id}/${photo!.id}/preview.webp`,
      mimeType: "image/webp",
      width: 800,
      height: 800,
      sizeBytes: 7,
    },
  ]);
  await db.insert(documents).values({
    projectId: project!.id,
    revision: 2,
    document: {
      photoId: photo!.id,
      pages: [{ elements: [{ photoId: photo!.id }] }],
      revision: 2,
    },
  });
  return { user: user!, project: project!, photo: photo! };
}

async function seedTarget(
  db: TestDatabase["db"],
  userId: string,
  sourceProjectId: string,
  state: "duplicating" | "failed" = "duplicating",
) {
  const [target] = await db
    .insert(projects)
    .values({
      userId,
      title: "Copy",
      productConfig: {},
      duplicateState: state,
      duplicateSourceProjectId: sourceProjectId,
      duplicateTotal: 3,
    })
    .returning();
  await db.insert(projectProductConfigs).values({
    projectId: target!.id,
    sizeKey: "20x20",
    bindingKey: "hardcover",
    coverKey: "photo-wrap",
    pageCount: 24,
  });
  return target!;
}

describe("project duplication", () => {
  it("copies originals and derivatives to isolated keys, remaps the document, and survives source purge", async () => {
    const database = await createTestDatabase();
    databases.push(database);
    const source = await seedProject(database.db, "Source");
    const sourceDerivatives = await database.db
      .select()
      .from(photoDerivatives)
      .where(eq(photoDerivatives.photoId, source.photo.id));
    const storage = new MemoryStorage();
    storage.objects.set(`luma-originals/${source.photo.originalKey}`, new Uint8Array([1, 2, 3]));
    for (const d of sourceDerivatives) {
      storage.objects.set(`luma-derivatives/${d.objectKey}`, new Uint8Array([4, 5, 6, 7]));
    }
    const target = await seedTarget(database.db, source.user.id, source.project.id);
    let lastProgress = 0;
    const result = await processProjectDuplication({
      db: database.db,
      storage,
      projectId: target.id,
      sourceProjectId: source.project.id,
      originalsBucket: "luma-originals",
      derivativesBucket: "luma-derivatives",
      onProgress: async (progress) => {
        lastProgress = progress;
      },
    });
    expect(result.photos).toBe(1);
    expect(result.copiedObjects).toBe(3);
    expect(lastProgress).toBe(3);
    const [ready] = await database.db.select().from(projects).where(eq(projects.id, target.id));
    expect(ready?.duplicateState).toBe("ready");
    const targetPhotos = await database.db
      .select()
      .from(photos)
      .where(eq(photos.projectId, target.id));
    expect(targetPhotos).toHaveLength(1);
    expect(targetPhotos[0]!.id).not.toBe(source.photo.id);
    expect(targetPhotos[0]!.originalKey).not.toBe(source.photo.originalKey);
    const targetDerivs = await database.db
      .select()
      .from(photoDerivatives)
      .where(eq(photoDerivatives.photoId, targetPhotos[0]!.id));
    expect(targetDerivs).toHaveLength(2);
    for (const d of targetDerivs) {
      expect(d.objectKey).not.toContain(source.project.id);
      expect(storage.objects.has(`luma-derivatives/${d.objectKey}`)).toBe(true);
    }
    const [doc] = await database.db
      .select()
      .from(documents)
      .where(eq(documents.projectId, target.id));
    expect((doc!.document as { photoId: string }).photoId).toBe(targetPhotos[0]!.id);
    // Simulate purging the original project, including all stored objects.
    await storage.deletePrefix("luma-derivatives", `derivatives/${source.project.id}/`);
    await storage.deletePrefix("luma-originals", `originals/${source.project.id}/`);
    for (const d of targetDerivs) {
      expect(
        await storage.getObject({ bucket: "luma-derivatives", key: d.objectKey }),
      ).toBeTruthy();
    }
    expect(
      await storage.getObject({ bucket: "luma-originals", key: targetPhotos[0]!.originalKey }),
    ).toBeTruthy();
  });

  it("resumes idempotently after a crash halfway and cleans up failed state", async () => {
    const database = await createTestDatabase();
    databases.push(database);
    const source = await seedProject(database.db, "Resume source");
    const sourceDerivatives = await database.db
      .select()
      .from(photoDerivatives)
      .where(eq(photoDerivatives.photoId, source.photo.id));
    const storage = new MemoryStorage();
    storage.objects.set(`luma-originals/${source.photo.originalKey}`, new Uint8Array([7, 8, 9]));
    for (const d of sourceDerivatives) {
      storage.objects.set(`luma-derivatives/${d.objectKey}`, new Uint8Array([1, 2, 3, 4]));
    }
    const target = await seedTarget(database.db, source.user.id, source.project.id);
    storage.failAfterPuts = 1;
    await expect(
      processProjectDuplication({
        db: database.db,
        storage,
        projectId: target.id,
        sourceProjectId: source.project.id,
        originalsBucket: "luma-originals",
        derivativesBucket: "luma-derivatives",
      }),
    ).rejects.toThrow(/Simulated worker crash/);
    const [mid] = await database.db.select().from(projects).where(eq(projects.id, target.id));
    expect(mid?.duplicateState).toBe("duplicating");
    expect(
      (await database.db.select().from(photos).where(eq(photos.projectId, target.id))).length,
    ).toBe(0);
    storage.failAfterPuts = null;
    const resumed = await processProjectDuplication({
      db: database.db,
      storage,
      projectId: target.id,
      sourceProjectId: source.project.id,
      originalsBucket: "luma-originals",
      derivativesBucket: "luma-derivatives",
    });
    expect(resumed.reusedObjects).toBe(1);
    expect(resumed.copiedObjects).toBe(2);
    const [after] = await database.db.select().from(projects).where(eq(projects.id, target.id));
    expect(after?.duplicateState).toBe("ready");

    const failedTarget = await seedTarget(database.db, source.user.id, source.project.id, "failed");
    storage.objects.set(
      `luma-originals/originals/${failedTarget.id}/stale.jpg`,
      new Uint8Array([1]),
    );
    await cleanFailedDuplication({
      db: database.db,
      storage,
      projectId: failedTarget.id,
      originalsBucket: "luma-originals",
      derivativesBucket: "luma-derivatives",
      error: "disk full",
    });
    const [failed] = await database.db
      .select()
      .from(projects)
      .where(eq(projects.id, failedTarget.id));
    expect(failed?.duplicateState).toBe("failed");
    expect(failed?.duplicateError).toBe("disk full");
    expect(storage.objects.has(`luma-originals/originals/${failedTarget.id}/stale.jpg`)).toBe(
      false,
    );
  });
});
