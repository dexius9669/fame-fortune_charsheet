import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Character } from "../src/model/character";
import { parseCharacterJson, exportCharacter } from "../src/storage";
import { DeathConfirm, Overview } from "../src/ui/PlaySheet";
import { SheetSupplies, supplyLines } from "../src/ui/SheetSupplies";
import {
  addWounds,
  healthStatus,
  makeItem,
  spendAmmunition,
  waterAmount,
} from "../src/engine/equipment";
import { woundsWouldKill } from "../src/engine/health";
import { woundLimit } from "../src/engine/core";
import { person } from "./helpers";

const noChange = () => {};
const albert = () =>
  parseCharacterJson(
    readFileSync(new URL("./fixtures/albert-v3.json", import.meta.url), "utf8"),
  ).character;
const supplies = (c: Character) =>
  renderToStaticMarkup(
    createElement(SheetSupplies, { c, change: noChange, notice: noChange }),
  );
const sheet = (c: Character) =>
  renderToStaticMarkup(
    createElement(Overview, {
      c,
      change: noChange,
      notice: noChange,
      openInventory: noChange,
    }),
  );
/** Открывающий тег кнопки, найденной по подписи или видимому тексту. */
const button = (html: string, marker: string) =>
  (html.split("<button").find((part) => part.includes(marker)) ?? "").split(
    ">",
  )[0];
const skinItem = (level: number) => {
  const skin = makeItem("waterskin");
  skin.waterLevel = level;
  skin.full = level > 0;
  return skin;
};

describe("S-8 припасы листа: три строки с быстрым расходом", () => {
  it("Альберт: стрелы, вода и факелы вместо двенадцати строк", () => {
    const c = albert(),
      lines = supplyLines(c);
    expect(lines.map((x) => x.name)).toEqual(["Стрелы", "Вода", "Факелы"]);
    const [arrows, water, torches] = lines;
    // Стрелы в колчане посчитаны один раз: 20 в колчане и 80 в запасе.
    expect(arrows.detail).toBe("20/20 в колчане · 80 в запасе");
    expect(arrows.total).toBe(100);
    expect(arrows.action).toBe("Израсходовать: стрела");
    expect(arrows.available).toBe(true);
    expect(water.detail).toBe(
      "5 полных бурдюков при себе · запас 5 из 5 дневных норм",
    );
    expect(water.total).toBe(5);
    expect(water.action).toBe("Выпить воду из бурдюка");
    expect(torches.total).toBe(6);
    expect(torches.action).toBe("Израсходовать: факел");
    const html = supplies(c);
    expect(html.match(/class="supply-row"/g)).toHaveLength(3);
    expect(html).toContain("20/20 в колчане · 80 в запасе");
    expect(html).toContain("5 полных бурдюков при себе");
    expect(html).toContain("Факелы");
  });

  it("на листе остаётся только расход, а переход к имуществу один", () => {
    const c = albert(),
      html = supplies(c),
      full = sheet(c);
    expect(html).not.toContain("Переложить");
    expect(html).not.toContain("Наполнить");
    expect(html).not.toContain("Записать полученное");
    expect(full.split("Всё имущество")).toHaveLength(2);
    expect(full).not.toContain("Переложить");
  });

  it("расход боеприпасов: колчан и резерв остаются различимы", () => {
    const c = albert();
    spendAmmunition(c, "arrows");
    expect(supplyLines(c)[0].detail).toBe("19/20 в колчане · 80 в запасе");
    expect(supplyLines(c)[0].total).toBe(99);
    for (let i = 0; i < 19; i++) spendAmmunition(c, "arrows");
    expect(supplyLines(c)[0].detail).toBe("0/20 в колчане · 80 в запасе");
    // Дальше расход идёт из запаса, а не из пустого колчана.
    for (let i = 0; i < 5; i++) spendAmmunition(c, "arrows");
    expect(supplyLines(c)[0].detail).toBe("0/20 в колчане · 75 в запасе");
    expect(supplyLines(c)[0].total).toBe(75);
  });

  it("вода читает фактический остаток, а не признак «не пуст»", () => {
    const half = person();
    half.items.push(skinItem(0.5));
    expect(supplyLines(half)[0].detail).toBe(
      "1 частично наполненный бурдюк при себе · запас 0,5 из 1 дневной нормы",
    );
    expect(supplyLines(half)[0].available).toBe(true);
    // Расход берёт бурдюк с водой, а не пустой или первый попавшийся.
    const spend = supplyLines(half)[0].spend;
    const target =
      spend.type === "water"
        ? half.items.find((x) => x.id === spend.id)
        : undefined;
    expect(target && waterAmount(target)).toBe(0.5);
    expect(supplies(half)).not.toContain("Полный");
    expect(button(supplies(half), "Выпить воду из бурдюка")).not.toContain(
      "disabled",
    );
    const empty = person();
    empty.items.push(skinItem(0));
    expect(supplyLines(empty)[0].detail).toBe(
      "1 пустой бурдюк при себе · запас 0 из 1 дневной нормы",
    );
    expect(supplyLines(empty)[0].available).toBe(false);
    expect(button(supplies(empty), "Выпить воду из бурдюка")).toContain(
      "disabled",
    );
    const mixed = person();
    mixed.items.push(skinItem(1), skinItem(0.5));
    expect(supplyLines(mixed)[0].detail).toBe(
      "1 полный бурдюк · 1 частично наполненный бурдюк при себе · запас 1,5 из 2 дневных норм",
    );
    expect(supplyLines(mixed)[0].total).toBe(2);
  });

  it("разновидности боеприпасов различаются выбором при расходе", () => {
    const c = person();
    c.items.push(makeItem("arrows"));
    expect(supplyLines(c)[0].spend).toMatchObject({
      type: "ammunition",
      kind: "arrows",
      needsChoice: false,
    });
    const magic = makeItem("arrows");
    magic.magic.enchanted = true;
    c.items.push(magic);
    expect(supplyLines(c)).toHaveLength(1);
    expect(supplyLines(c)[0].total).toBe(40);
    expect(supplyLines(c)[0].spend).toMatchObject({ needsChoice: true });
  });

  it("без припасов лист не печатает пустых строк", () => {
    const html = supplies(person());
    expect(html).toContain("Припасов при себе нет");
    expect(html).not.toContain("supply-row");
  });

  it("после экспорта и импорта строки припасов те же", () => {
    const c = albert(),
      restored = parseCharacterJson(exportCharacter(c)).character;
    expect(supplyLines(restored)).toEqual(supplyLines(c));
  });
});

describe("S05 и S09 на листе: действующее Ослабление и подтверждение гибели", () => {
  const wounded = () => {
    const c = person();
    c.vitals.wounds = woundLimit(c) - 1;
    return c;
  };
  it("Ослабление подписано только тогда, когда оно действует", () => {
    const c = wounded();
    expect(sheet(c)).toContain("Ослаблен: −2 к применимым действиям");
    expect(sheet(c)).toContain("· Ранения 2 / 3");
    const berserk = wounded();
    berserk.vitals.conditions.push({
      id: "berserk-1",
      name: "Ярость берсерка",
      kind: "berserk",
      notes: "",
      action: 0,
      physical: 0,
      ranged: 0,
      defense: 0,
      speed: 1,
      active: true,
      blocksMagic: true,
    });
    expect(sheet(berserk)).not.toContain("Ослаблен");
  });

  it("после гибели ранения заблокированы, а подсказки об Ослаблении нет", () => {
    const c = wounded();
    expect(button(sheet(c), ">Ранение +1<")).not.toContain("disabled");
    addWounds(c, 1);
    expect(healthStatus(c)).toBe("Погиб");
    const html = sheet(c);
    expect(html).not.toContain("Ослаблен");
    expect(button(html, ">Ранение +1<")).toContain("disabled");
    expect(button(html, ">Лечение −1<")).toContain("disabled");
  });

  it("подтверждение спрашивается только для смертельного нажатия", () => {
    const c = wounded();
    expect(woundsWouldKill(c, 1)).toBe(true);
    // «Спаситель жизни» превращает то же нажатие в недееспособность, а не в гибель.
    const sword = makeItem("dagger");
    sword.magic.enchanted = true;
    sword.magic.gift = "Спаситель жизни";
    sword.equipped = true;
    c.items.push(sword);
    expect(woundsWouldKill(c, 1)).toBe(false);
    addWounds(c, 1);
    expect(healthStatus(c)).toBe("Жив благодаря мечу; недееспособен");
    const html = renderToStaticMarkup(
      createElement(DeathConfirm, {
        wounds: 2,
        limit: 3,
        confirm: noChange,
        cancel: noChange,
      }),
    );
    expect(html).toContain("Последнее ранение");
    expect(html).toContain("Ранения 2 / 3");
    expect(html).toContain("погибнет");
    expect(html).toContain("Записать ранение");
    expect(html).toContain("Отмена");
    // Диалог — существующий Modal, а не нативное подтверждение браузера.
    expect(html).toContain("<dialog");
    expect(html).toContain('aria-label="Последнее ранение"');
  });
});
