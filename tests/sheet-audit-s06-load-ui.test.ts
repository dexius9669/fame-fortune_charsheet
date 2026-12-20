import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Character } from "../src/model/character";
import { buyItem, equip, makeItem } from "../src/engine/equipment";
import { LoadComparison } from "../src/ui/ExpeditionControls";
import { person } from "./helpers";

/** Видимый текст разметки: теги заменяются пробелом, пробелы схлопываются. */
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const comparison = (before: Character, after: Character) =>
  plain(renderToStaticMarkup(createElement(LoadComparison, { before, after })));
/** Сила 7 даёт вместимость 11; кошелёк пуст, чтобы монеты не добавляли Нагрузку. */
const strong = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  c.traits.base.strength = 7;
  return c;
};
const paid = (c: Character) => {
  c.money = { gold: 0, silver: 0, bronze: 0 };
  return c;
};
const skins = (c: Character, quantity: number) => {
  const row = makeItem("waterskin");
  row.quantity = quantity;
  row.waterLevel = 1;
  row.full = true;
  c.items.push(row);
  return row;
};
const withSkins = (quantity: number) => {
  const c = paid(strong());
  skins(c, quantity);
  return c;
};
/** Тяжёлый доспех при Силе 7: 3 за доспех, булава становится основным оружием без Нагрузки. */
const armored = () => {
  const c = strong();
  buyItem(c, "armor-heavy");
  equip(c, c.items.find((x) => x.catalogId === "armor-heavy")!.id, true);
  buyItem(c, "mace");
  return paid(c);
};

describe("S06: сравнение Нагрузки при переносе берёт подпись из движка", () => {
  it("тяжёлый доспех при Силе 7: «Обременён из-за доспеха» вместо «Обременение»", () => {
    const before = armored();
    const after = structuredClone(before);
    skins(after, 1);
    const html = comparison(before, after);
    expect(html).toContain("При себе 3/11 4/11 Обременён из-за доспеха");
    expect(html).not.toContain("Обременение");
  });
  it("обычное состояние: подписи степени нет", () => {
    const html = comparison(withSkins(5), withSkins(6));
    expect(html).toContain("При себе 5/11 6/11");
    expect(html).not.toContain("Обычное");
    expect(html).not.toContain("Обременение");
    expect(html).not.toContain("Перегрузка");
  });
  it("обременение грузом и перегрузка называют прежние степени", () => {
    expect(comparison(withSkins(11), withSkins(12))).toContain(
      "При себе 11/11 12/11 Обременение",
    );
    expect(comparison(withSkins(21), withSkins(22))).toContain(
      "При себе 21/11 22/11 Перегрузка",
    );
  });
  it("носильщик показывает свою степень из carrierLoads", () => {
    const before = strong();
    buyItem(before, "mule");
    const mule = before.companions[0];
    paid(before);
    skins(before, 18).location = mule.id;
    const after = structuredClone(before);
    skins(after, 1).location = mule.id;
    const html = comparison(before, after);
    expect(html).toContain(`${mule.name} 18/18 19/18 Обременение`);
    expect(html).not.toContain("При себе");
  });
  it("строка появляется только у изменившейся Нагрузки", () => {
    const before = withSkins(5);
    const html = comparison(before, structuredClone(before));
    expect(html).toBe("Носильщик До После");
  });
});
