#!/usr/bin/env node
import { bootstrapFirstAdmin } from "@photobook/auth";
import { createDatabase } from "@photobook/db";

function readArg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

async function main(): Promise<void> {
  const email = readArg("--email") ?? process.env.ADMIN_EMAIL;
  if (!email) {
    console.error("Usage: pnpm admin:create --email owner@example.com");
    process.exitCode = 1;
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is required. Run `pnpm db:migrate` first.");
    process.exitCode = 1;
    return;
  }

  const database = createDatabase(process.env.DATABASE_URL);
  try {
    const result = await bootstrapFirstAdmin(database.db, {
      email,
      webUrl:
        process.env.PUBLIC_WEB_URL ??
        process.env.AUTH_URL ??
        process.env.NEXT_PUBLIC_SITE_URL ??
        "http://localhost:3000",
      ttlMinutes: Number(process.env.ADMIN_SETUP_TTL_MINUTES ?? 30),
    });

    console.log("");
    console.log("First admin created.");
    console.log(`  email: ${result.email}`);
    console.log(`  setup link (one use, expires ${result.expiresAt.toISOString()}):`);
    console.log(`  ${result.setupUrl}`);
    console.log("");
    console.log("Open the link and enrol TOTP. The link itself creates a one-time admin session.");
    console.log("Do not paste this link into chat, tickets or source control.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    await database.close();
  }
}

await main();
