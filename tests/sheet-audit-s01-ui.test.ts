import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Character } from "../src/model/character";
import { assignFeed, buyItem, makeItem } from "../src/engine/equipment";
import { Inventory } from "../src/ui/Inventory";
import { InventoryCarriers } from "../src/ui/inventory/InventoryCarriers";
import { LogisticsSummary } from "../src/ui/inventory/LogisticsSummary";
import { Overview } from "../src/ui/PlaySheet";
import { person } from "./helpers";

const noChange = () => {};
/** Видимый текст разметки: теги заменяются пробелом, пробелы схлопываются. */
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const rations = (c: Character, quantity: number) => {
  const row = makeItem("ration");
  row.quantity = quantity;
  c.items.push(row);
  return row;
};
const skins = (c: Character, quantity: number, level: number) => {
  const row = makeItem("waterskin");
  row.quantity = quantity;
  row.waterLevel = level;
  row.full = level > 0;
  c.items.push(row);
  return row;
};
/** Персонаж, боевой конь, шесть рационов, двенадцать полных бурдюков, фураж. */
const camp = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  buyItem(c, "warhorse");
  const horse = c.companions.find((x) => x.kind === "animal")!;
  rations(c, 6);
  skins(c, 12, 1);
  assignFeed(c, buyItem(c, "fodder", 4), horse.id, 4);
  return c;
};
/** «Не менее половины»: коэффициент 2 нужен срокам лишения, не суточной норме. */
const halfNorm = (c: Character) => {
  c.vitals.foodRate = "half";
  c.vitals.waterRate = "half";
  c.vitals.foodFactor = 2;
  c.vitals.waterFactor = 2;
  return c;
};
const carriers = (c: Character) =>
  renderToStaticMarkup(
    createElement(InventoryCarriers, {
      c,
      change: noChange,
      notice: noChange,
      carriers: [
        { value: "self", label: "При себе" },
        ...c.companions.map((x) => ({ value: x.id, label: x.name })),
      ],
      rows: c.items.filter((x) => x.status === "owned"),
      renderStock: () => null,
    }),
  );
const logisticsSummary = (c: Character) =>
  renderToStaticMarkup(createElement(LogisticsSummary, { c }));

describe("S01: карточка животного и сводка припасов не зависят от половинной нормы", () => {
  it("вода коня в карточке — по его потребности при обеих нормах", () => {
    // Полная карточка животного — кампанийный вид; в создании карточка краткая.
    const fullC = camp();
    fullC.mode = "campaign";
    const halfC = halfNorm(camp());
    halfC.mode = "campaign";
    const full = plain(carriers(fullC));
    const half = plain(carriers(halfC));
    for (const text of [full, half]) {
      expect(text).toContain("Вода 5 бурдюков в сутки");
      expect(text).not.toContain("10 бурдюков");
    }
    expect(half).toBe(full);
  });
  it("сводка припасов показывает остаток и базовую потребность при обеих нормах", () => {
    const full = plain(logisticsSummary(camp()));
    const half = plain(logisticsSummary(halfNorm(camp())));
    for (const text of [full, half]) {
      expect(text).toContain("пища: 6 дней · вода отряда 2 дня");
      expect(text).toContain("Доступно: 6 дневных рационов · 12 бурдюков воды");
      expect(text).toContain(
        "1 дневной рацион в сутки · запас на 6 полных дней",
      );
      expect(text).toContain("Вода: 1 бурдюк в сутки");
      expect(text).toContain("Вода: 5 бурдюков в сутки");
      expect(text).toContain("Общая потребность воды: 6 бурдюков в сутки");
      expect(text).toContain("Вода общая: 2 полных дня для всего отряда");
    }
    expect(half).toBe(full);
  });
  it("альтернативный прогноз «если всю воду выделить ему» снят из сводки", () => {
    const text = plain(logisticsSummary(camp()));
    expect(text).not.toContain("Для одного Персонажа");
    expect(text).not.toContain("если всю воду выделить");
    expect(text).not.toContain("Запас не считается одновременно выделенным");
    expect(text).toContain("Вода общая: 2 полных дня для всего отряда");
  });
});

describe("S16: одна сводка экспедиции — на вкладке имущества", () => {
  const sheet = (c: Character) =>
    renderToStaticMarkup(
      createElement(Overview, {
        c,
        change: noChange,
        notice: noChange,
        openInventory: noChange,
      }),
    );
  const inventory = (c: Character) =>
    renderToStaticMarkup(
      createElement(Inventory, { c, change: noChange, notice: noChange }),
    );
  it("главный лист не повторяет сводку припасов и пути", () => {
    const c = camp();
    c.mode = "campaign";
    const html = sheet(c);
    expect(html).not.toContain("logistics-summary");
    const text = plain(html);
    expect(text).not.toContain("Припасы и путь");
    expect(text).not.toContain("Общая потребность воды");
    expect(text).not.toContain("Вода общая");
    // Припасы на листе остаются: короткие строки расхода.
    expect(text).toContain("Вода");
  });
  it("вкладка имущества показывает сводку и сохраняет её показатели", () => {
    const c = camp();
    c.mode = "campaign";
    const html = inventory(c);
    expect(html).toContain("logistics-summary");
    const text = plain(html);
    expect(text).toContain("Припасы и путь · пища: 6 дней · вода отряда 2 дня");
    expect(text).toContain("Доступно: 6 дневных рационов · 12 бурдюков воды");
    expect(text).toContain("Общая потребность воды: 6 бурдюков в сутки");
    expect(text).toContain("Вода общая: 2 полных дня для всего отряда");
  });
  it("памятка об общих правилах пути снята, фактические показатели остались", () => {
    const text = plain(logisticsSummary(camp()));
    for (const memo of [
      "Припасы в лагере и у отсутствующих носильщиков недоступны",
      "Корм не заменяется человеческими рационами",
      "Расход и игровое время отмечает Игрок",
      "выпас, источники и проходимость определяет Рефери",
    ])
      expect(text).not.toContain(memo);
    expect(text).toContain("пища: 6 дней · вода отряда 2 дня");
    expect(text).toContain("Общая потребность воды: 6 бурдюков в сутки");
    expect(text).toContain("Вода общая: 2 полных дня для всего отряда");
    expect(text).toContain("Скорость отряда:");
    expect(text).toContain("1 дневной рацион в сутки · запас на 6 полных дней");
  });
});
