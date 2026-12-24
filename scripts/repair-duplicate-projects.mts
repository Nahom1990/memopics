import { sql } from "drizzle-orm";
import { getDatabase } from "@photobook/db";
import { projects } from "@photobook/db/schema";
import { processProjectDuplication, cleanFailedDuplication } from "@photobook/project-duplication";
import { createStorage } from "@photobook/storage";

const database = getDatabase();
const db = database.db;
const endpoint = process.env.S3_ENDPOINT;
const accessKeyId = process.env.S3_ACCESS_KEY_ID;
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
const originalsBucket = process.env.S3_BUCKET_ORIGINALS ?? "luma-originals";
const derivativesBucket = process.env.S3_BUCKET_DERIVATIVES ?? "luma-derivatives";
if (!endpoint || !accessKeyId || !secretAccessKey) {
  throw new Error("S3 storage environment is required to repair duplicated projects.");
}
const storage = createStorage({
  endpoint,
  publicEndpoint: process.env.S3_PUBLIC_ENDPOINT ?? endpoint,
  region: process.env.S3_REGION ?? "us-east-1",
  accessKeyId,
  secretAccessKey,
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
  originalsBucket,
  derivativesBucket,
  rendersBucket: process.env.S3_BUCKET_RENDERS ?? "luma-renders",
});

// Old duplicates share derivative object keys with their source project.
const candidates = await db.execute(sql`
  SELECT DISTINCT p.id AS target_id,
         src.id AS source_id
    FROM projects p
    JOIN photos tp ON tp.project_id = p.id
    JOIN photo_derivatives td ON td.photo_id = tp.id
    JOIN photo_derivatives sd ON sd.object_key = td.object_key AND sd.bucket = td.bucket
    JOIN photos sp ON sp.id = sd.photo_id
    JOIN projects src ON src.id = sp.project_id
   WHERE p.id <> src.id
   ORDER BY p.created_at ASC
`);
const rows =
  (candidates as unknown as { rows?: Array<{ target_id: string; source_id: string }> }).rows ??
  (candidates as unknown as Array<{ target_id: string; source_id: string }>);
let repaired = 0;
for (const row of rows) {
  const targetId = String(row.target_id);
  const sourceId = String(row.source_id);
  console.log(`Repairing duplicate ${targetId} from source ${sourceId}`);
  await db
    .update(projects)
    .set({
      duplicateState: "duplicating",
      duplicateSourceProjectId: sourceId,
      duplicateProgress: 0,
      duplicateError: null,
      duplicateStartedAt: new Date(),
    })
    .where(sql`${projects.id} = ${targetId}`);
  try {
    await processProjectDuplication({
      db,
      storage,
      projectId: targetId,
      sourceProjectId: sourceId,
      originalsBucket,
      derivativesBucket,
    });
    repaired += 1;
  } catch (error) {
    await cleanFailedDuplication({
      db,
      storage,
      projectId: targetId,
      originalsBucket,
      derivativesBucket,
      error: error instanceof Error ? error.message : String(error),
    });
    console.error(`Failed to repair ${targetId}:`, error);
  }
}
console.log(`Repaired ${repaired} of ${rows.length} duplicated projects.`);
await database.close();
