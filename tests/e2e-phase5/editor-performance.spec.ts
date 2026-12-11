/* eslint-disable no-console */
import { expect, test, type Page } from "@playwright/test";

import { addPhotoToPage, createProjectWithPhotos, waitForSaved } from "./helpers";

interface Snapshot {
  document: Record<string, unknown> & {
    cover: { elements: Frame[] };
    spreads: Array<{ id: string; pages: Array<{ id: string }>; elements: Frame[] }>;
    assets: Record<string, { photoId: string }>;
  };
  revision: number;
  pending: boolean;
  savedAt: string;
}

interface Frame {
  id: string;
  type: string;
  photoId?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  [key: string]: unknown;
}

async function buildStressDocument(
  page: Page,
  projectId: string,
  mode: "forty" | "sixty-pages",
): Promise<void> {
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
  await page.evaluate(
    async ({ key, mode, apiBase }) => {
      const raw = window.localStorage.getItem(key);
      if (!raw) throw new Error("No snapshot to stress");
      const snapshot = JSON.parse(raw) as Snapshot;
      const baseSpread = snapshot.document.spreads[0];
      const baseFrame = snapshot.document.spreads
        .flatMap((spread) => spread.elements)
        .find((element) => element.type === "photo-frame");
      if (!baseSpread || !baseFrame) throw new Error("No photo frame to clone");
      if (mode === "forty") {
        const frames: Frame[] = Array.from({ length: 40 }, (_, index) => ({
          ...baseFrame,
          id: `perf-frame-${index}`,
          x: 4 + (index % 8) * 52,
          y: 4 + Math.floor(index / 8) * 58,
          w: 48,
          h: 52,
          z: index + 1,
          locked: false,
        }));
        baseSpread.elements = frames;
      } else {
        const spreads = Array.from({ length: 29 }, (_, index) => ({
          ...baseSpread,
          id: `perf-spread-${index}`,
          pages: baseSpread.pages.map((entry, pageIndex) => ({
            ...entry,
            id: `perf-page-${index}-${pageIndex}`,
          })),
          elements: baseSpread.elements.map((entry, elementIndex) => ({
            ...entry,
            id: `perf-element-${index}-${elementIndex}`,
          })),
        }));
        snapshot.document.spreads = [baseSpread, ...spreads];
      }
      const projectId = snapshot.document.projectId;
      const response = await fetch(`${apiBase}/v1/projects/${projectId}/document`, {
        method: "PUT",
        credentials: "include",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "if-match": String(snapshot.revision),
        },
        body: JSON.stringify({ document: snapshot.document }),
      });
      if (!response.ok) {
        throw new Error(`Stress save failed: ${response.status} ${await response.text()}`);
      }
      // The editor writes its old in-memory document back to localStorage on
      // beforeunload. Remove the local copy so the higher server revision wins.
      window.localStorage.removeItem(key);
    },
    { key: `luma:editor:${projectId}`, mode, apiBase },
  );
  await page.reload();
  await expect(page.locator("[data-editor]")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2500);
}

async function gotoFirstSpread(page: Page): Promise<void> {
  const strip = page.getByRole("group", { name: "Page strip" });
  const firstInterior = strip.getByRole("button").nth(1);
  await expect(firstInterior).toBeVisible();
  await firstInterior.click();
  await page.waitForTimeout(2000);
}

test.describe("Phase 5 performance", () => {
  test("renders a 40-photo adjusted spread at interactive frame rates", async ({ page }) => {
    test.setTimeout(180_000);
    const projectId = await createProjectWithPhotos(page);
    await addPhotoToPage(page, 0);
    await waitForSaved(page, projectId);
    await buildStressDocument(page, projectId, "forty");
    await gotoFirstSpread(page);

    await page.getByRole("tab", { name: "Adjust", exact: true }).click();
    await page.getByRole("button", { name: "Warm film", exact: true }).click();
    await page.getByRole("button", { name: "Whole book", exact: true }).click();
    const snapshot = await waitForSaved(page, projectId);
    const renderedFrames = snapshot.document.spreads
      .flatMap((spread) => spread.elements)
      .filter((element) => element.type === "photo-frame");
    expect(renderedFrames.length).toBeGreaterThanOrEqual(40);
    expect(renderedFrames.every((frame) => frame.adjustments.presetId === "warm-film")).toBe(true);
    await page.waitForTimeout(2500);

    const canvas = page.locator('[role="application"]');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    const fpsPromise = page.evaluate(async () => {
      let frames = 0;
      const start = performance.now();
      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          frames += 1;
          if (now - start < 2600) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      const elapsed = performance.now() - start;
      return frames / (elapsed / 1000);
    });

    await page.keyboard.down("Space");
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let step = 0; step < 120; step += 1) {
      await page.mouse.move(cx + Math.sin(step / 12) * 90, cy + Math.cos(step / 15) * 50);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.keyboard.up("Space");
    const fps = await fpsPromise;
    console.log(`PHASE5_FPS 40-photo spread: ${fps.toFixed(1)} fps`);
    expect(fps).toBeGreaterThan(40);
  });

  test("keeps a 60-page document within a bounded memory footprint for 10 minutes", async ({
    page,
  }) => {
    const minutes = Number(process.env.PHASE5_MEMORY_MINUTES ?? 10);
    test.setTimeout((minutes + 2) * 60 * 1000);
    const projectId = await createProjectWithPhotos(page, 1, { pageCount: 60 });
    await addPhotoToPage(page, 0);
    await waitForSaved(page, projectId);
    await buildStressDocument(page, projectId, "sixty-pages");
    await gotoFirstSpread(page);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const heap = async () => {
      const { metrics } = await cdp.send("Performance.getMetrics");
      return (metrics.find((metric) => metric.name === "JSHeapUsedSize")?.value ?? 0) / 1_048_576;
    };
    await page.waitForTimeout(30_000);
    const start = await heap();
    const samples = [start];
    for (let minute = 0; minute < minutes; minute += 1) {
      for (let step = 0; step < 3; step += 1) {
        const next = page.getByRole("button", { name: "Next page" });
        if (await next.isEnabled()) await next.click();
        else await page.getByRole("button", { name: "Cover", exact: true }).first().click();
        await page.waitForTimeout(5_500);
      }
      await page.waitForTimeout(minutes === 10 ? 43_500 : 43_500);
      const value = await heap();
      samples.push(value);
      console.log(`PHASE5_MEMORY minute ${minute + 1}: ${value.toFixed(1)} MB`);
    }
    const end = samples.at(-1) ?? start;
    console.log(
      `PHASE5_MEMORY start=${start.toFixed(1)}MB end=${end.toFixed(1)}MB peak=${Math.max(...samples).toFixed(1)}MB`,
    );
    expect(end - start).toBeLessThan(160);
    expect(end).toBeLessThan(700);
  });
});
