import { createDatabase } from "@photobook/db";
import { templates } from "@photobook/db/schema";
import { createStorage, type ObjectStorage } from "@photobook/storage";
import { eq, or } from "drizzle-orm";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { closeQueues, enqueueTemplateAssetProcessing } from "./lib/queue";
import { exportTemplatePackage, importTemplatePackage } from "./lib/template-package";

function usage(): never {
  console.error(`Usage:
  pnpm templates:export --template <slug-or-id> [--out <file-or-dir>]
  pnpm templates:export --published [--out <file-or-dir>]
  pnpm templates:import <package.zip> [--dry-run] [--conflict-policy rename|skip|fail]

DATABASE_URL and the S3_* variables are read from .env.`);
  process.exit(1);
}

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  return args[index + 1];
}

function flag(args: string[], name: string): boolean {
  return args.includes(name);
}

function storageFromEnv(): ObjectStorage {
  const required = {
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    S3_BUCKET_ORIGINALS: process.env.S3_BUCKET_ORIGINALS,
    S3_BUCKET_DERIVATIVES: process.env.S3_BUCKET_DERIVATIVES,
    S3_BUCKET_RENDERS: process.env.S3_BUCKET_RENDERS,
  };
  const missing = Object.entries(required)
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(`Missing storage configuration: ${missing.join(", ")}`);
  }
  return createStorage({
    endpoint: required.S3_ENDPOINT!,
    publicEndpoint: process.env.S3_PUBLIC_ENDPOINT ?? required.S3_ENDPOINT!,
    region: process.env.S3_REGION ?? "us-east-1",
    accessKeyId: required.S3_ACCESS_KEY_ID!,
    secretAccessKey: required.S3_SECRET_ACCESS_KEY!,
    forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? "true") === "true",
    originalsBucket: required.S3_BUCKET_ORIGINALS!,
    derivativesBucket: required.S3_BUCKET_DERIVATIVES!,
    rendersBucket: required.S3_BUCKET_RENDERS!,
  });
}

async function exportCommand(args: string[]): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const handle = createDatabase(process.env.DATABASE_URL);
  try {
    const published = flag(args, "--published");
    const identifier = argValue(args, "--template");
    if (!published && !identifier) usage();
    let templateIds: string[] | undefined;
    if (identifier) {
      const [row] = await handle.db
        .select({ id: templates.id })
        .from(templates)
        .where(or(eq(templates.slug, identifier), eq(templates.id, identifier)))
        .limit(1);
      if (!row) throw new Error(`Template ${identifier} was not found.`);
      templateIds = [row.id];
    }
    const result = await exportTemplatePackage(handle.db, storageFromEnv(), {
      ...(templateIds ? { templateIds } : {}),
      publishedOnly: published,
      sourceEnvironment: process.env.NODE_ENV ?? "development",
    });
    const requested = argValue(args, "--out");
    const target = requested
      ? requested.endsWith(".zip")
        ? resolve(requested)
        : join(resolve(requested), result.filename)
      : resolve(result.filename);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(result.bytes));
    process.stdout.write(
      `Exported ${result.manifest.templates.length} template(s), ${result.manifest.assets.length} asset record(s) to ${target}\n`,
    );
  } finally {
    await handle.close();
  }
}

async function importCommand(args: string[]): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const file = args.find((arg) => !arg.startsWith("-"));
  if (!file) usage();
  const policyRaw = argValue(args, "--conflict-policy") ?? "rename";
  if (!["rename", "skip", "fail"].includes(policyRaw)) usage();
  const bytes = await readFile(resolve(file));
  const handle = createDatabase(process.env.DATABASE_URL);
  try {
    const result = await importTemplatePackage(handle.db, storageFromEnv(), {
      bytes,
      dryRun: flag(args, "--dry-run"),
      conflictPolicy: policyRaw as "rename" | "skip" | "fail",
      enqueueAsset: enqueueTemplateAssetProcessing,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.dryRun) {
      process.stdout.write("Dry run only. Re-run without --dry-run to create draft templates.\n");
    } else {
      process.stdout.write(
        `Imported ${result.createdTemplateIds.length} draft template(s); ${result.assets.created} new asset(s), ${result.assets.reused} reused.\n`,
      );
    }
  } finally {
    await closeQueues();
    await handle.close();
  }
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "export") await exportCommand(args);
  else if (command === "import") await importCommand(args);
  else usage();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
