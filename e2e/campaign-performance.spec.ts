import { loadFixture } from "../tests/campaign-load-fixtures";
import { test, expect } from "@playwright/test";
import {
  writeFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { gzipSync } from "node:zlib";
import { STORAGE_KEY, exportBackup, importJson } from "../src/storage";

test("измерения production: обычные и увеличенные сохранения", async ({
  page,
  context,
  browserName,
}, info) => {
  test.skip(
    !process.env.CAMPAIGN_PERF || browserName !== "chromium",
    "Явный измерительный прогон production",
  );
  test.setTimeout(900_000);
  page.setDefaultTimeout(15_000);
  const mobile = info.project.name === "mobile";
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: mobile ? 4 : 1 });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: mobile ? 100 : 20,
    downloadThroughput: ((mobile ? 1.6 : 20) * 1024 * 1024) / 8,
    uploadThroughput: 1024 * 1024,
  });
  const results: unknown[] = [];
  for (const [characters, items, history] of [
    [1, 15, false],
    [10, 15, false],
    [50, 15, false],
    [1, 100, true],
    [1, 500, true],
    [1, 1000, true],
  ] as const) {
    if (items < Number(process.env.CAMPAIGN_PERF_MIN_ITEMS ?? 0)) continue;
    const repository = loadFixture(characters, items, history);
    const payload = JSON.stringify(repository);
    await page.goto("./", { waitUntil: "domcontentloaded" });
    await page.evaluate(
      ({ key, payload }) => {
        localStorage.clear();
        localStorage.setItem(key, payload);
      },
      { key: STORAGE_KEY, payload },
    );
    const samples: Record<string, number>[] = [];
    for (
      let run = 0;
      run < Number(process.env.CAMPAIGN_PERF_TRIALS ?? 3);
      run++
    ) {
      await cdp.send("Network.clearBrowserCache");
      const start = Date.now();
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("button", { name: "Имущество", exact: true }),
      ).toBeVisible();
      const ready = Date.now() - start;
      console.log(
        JSON.stringify({
          profile: info.project.name,
          characters,
          items,
          run,
          ready,
        }),
      );
      const navigation = await page.evaluate(() => {
        const n = performance.getEntriesByType(
          "navigation",
        )[0] as PerformanceNavigationTiming;
        return {
          load: n.loadEventEnd,
          jsBytes: performance
            .getEntriesByType("resource")
            .filter((x) => x.name.endsWith(".js"))
            .reduce(
              (n, r) => n + (r as PerformanceResourceTiming).encodedBodySize,
              0,
            ),
        };
      });
      const timings: Record<string, number> = { ready, ...navigation };
      for (const name of ["Имущество", "Журнал", "Магия", "Персонаж"]) {
        const t = Date.now();
        await page.getByRole("button", { name, exact: true }).click();
        await page.locator("#workspace").textContent();
        timings[name] = Date.now() - t;
        if (name === "Журнал" && history) {
          const began = Date.now();
          await page
            .getByRole("button", { name: /^Журнал приключений/ })
            .click();
          await page.locator(".record-card").first().textContent();
          timings.journal1000 = Date.now() - began;
        }
        if (name === "Имущество") {
          await page
            .getByText("Магазин · приобрести снаряжение", { exact: true })
            .click();
          const began = Date.now();
          await page.getByLabel("Поиск товара").fill("Кинжал");
          await expect(
            page.getByRole("button", { name: "Купить Кинжал", exact: true }),
          ).toBeVisible();
          timings.shopSearch = Date.now() - began;
          const group = page.locator(
            '[data-stock="dagger"] > details > summary',
          );
          if (await group.count()) await group.click();
          const row = page.locator('[data-item="item-0"]');
          await row
            .getByRole("button", { name: "Подробнее: Кинжал", exact: true })
            .click();
          const changed = Date.now();
          await row.getByLabel("Количество единиц", { exact: true }).fill("2");
          await row.getByLabel("Количество единиц", { exact: true }).blur();
          await expect
            .poll(() =>
              page.evaluate(
                (key) =>
                  JSON.parse(
                    localStorage.getItem(key)!,
                  ).characters[0].items.find(
                    (x: { id: string }) => x.id === "item-0",
                  ).quantity,
                STORAGE_KEY,
              ),
            )
            .toBe(2);
          timings.inventorySave = Date.now() - changed;
        }
      }
      const t = performance.now();
      const json = exportBackup(repository);
      timings.serializeNode = performance.now() - t;
      expect(importJson(json).characters).toHaveLength(characters);
      const serialization = await page.evaluate((payload) => {
        const value = JSON.parse(payload);
        const start = performance.now();
        JSON.stringify(value);
        const compact = performance.now() - start;
        const prettyStart = performance.now();
        JSON.stringify(value, null, 2);
        return {
          serializeBrowser: compact,
          serializePrettyBrowser: performance.now() - prettyStart,
        };
      }, payload);
      Object.assign(timings, serialization);
      timings.saveBrowser = await page.evaluate(
        ({ key, payload }) => {
          const t = performance.now();
          localStorage.setItem(key, payload);
          return performance.now() - t;
        },
        { key: STORAGE_KEY, payload },
      );
      samples.push(timings);
      console.log(
        JSON.stringify({
          profile: info.project.name,
          characters,
          items,
          run,
          timings,
        }),
      );
    }
    results.push({
      characters,
      items,
      history,
      bytes: Buffer.byteLength(payload),
      samples,
    });
  }
  const assets = readdirSync("dist/assets");
  const js = assets.filter((x) => x.endsWith(".js"));
  mkdirSync("docs/campaign-readiness", { recursive: true });
  writeFileSync(
    `docs/campaign-readiness/performance-${process.env.CAMPAIGN_PERF}-${info.project.name}.json`,
    JSON.stringify(
      {
        profile: info.project.name,
        cpu: mobile ? 4 : 1,
        networkMbps: mobile ? 1.6 : 20,
        latency: mobile ? 100 : 20,
        buildBytes: assets.reduce(
          (n, f) => n + statSync(`dist/assets/${f}`).size,
          0,
        ),
        jsBytes: js.reduce((n, f) => n + statSync(`dist/assets/${f}`).size, 0),
        jsGzip: js.reduce(
          (n, f) => n + gzipSync(readFileSync(`dist/assets/${f}`)).length,
          0,
        ),
        results,
      },
      null,
      2,
    ),
  );
});
