import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { catalogs, gearById } from "../src/data";
import { newId, makeRecord } from "../src/model/character";
import {
  exportCharacter,
  exportBackup,
  importJson,
  validateCharacter,
  loadRepository,
  saveRepository,
  STORAGE_KEY,
  BACKUP_KEY,
  emptyRepository,
} from "../src/storage";
import { makeItem } from "../src/engine/equipment";
import { person, magician, trained } from "./helpers";

const sections = JSON.parse(readFileSync("src/data/sections.json", "utf8")) as {
  id: string;
  title: string;
  body: string;
}[];

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}
describe("Хранение и JSON", () => {
  it("полный цикл экспорт → импорт → экспорт сохраняет состояние и собственные расширения", () => {
    const c = magician();
    c.extension = { campaign: "Пограничье", nested: { value: 42 } };
    c.records.push({
      ...makeRecord("goal", "Клятва"),
      special: "собственная запись",
    });
    trained(c, "craft:плотник", "Лодки");
    const item = makeItem("dagger");
    item.magic.notes = "Сложные свойства ᚠ ᛏ ᚨ";
    item.magic.customEffect = { trigger: "слово", times: 2 };
    item.custom = {
      ...gearById.dagger,
      id: "my-knife",
      name: "Особый нож",
      body: "Собственная вещь",
    };
    c.items.push(item);
    const [restored] = importJson(exportCharacter(c)).characters;
    expect(restored).toEqual(c);
    expect(JSON.parse(exportCharacter(restored)).character).toEqual(
      JSON.parse(exportCharacter(c)).character,
    );
  });
  it("сохраняет несколько персонажей и незавершённый шаг", () => {
    const store = memory(),
      a = person(),
      b = person();
    a.step = 4;
    b.identity.name = "Альрик";
    let repo = emptyRepository();
    repo.characters = [a, b];
    repo.activeId = a.id;
    repo = saveRepository(repo, 0, store);
    const restored = loadRepository(store);
    expect(restored.error).toBe("");
    expect(restored.repository.characters).toHaveLength(2);
    expect(restored.repository.characters[0].step).toBe(4);
    expect(repo.revision).toBe(1);
  });
  it("сохраняет предыдущую копию при успешной записи", () => {
    const store = memory(),
      repo = emptyRepository();
    const saved = saveRepository(repo, 0, store);
    const raw = store.getItem(STORAGE_KEY);
    saveRepository(saved, 1, store);
    expect(store.getItem(BACKUP_KEY)).toBe(raw);
  });
  it("проверка JSON сохраняет идентификатор; решение о замене/копии принимает Игрок", () => {
    const c = person(),
      result = importJson(exportCharacter(c));
    expect(result.characters[0].id).toBe(c.id);
    expect(result.characters[0]).not.toBe(c);
    expect(c.identity.name).toBe("Кенхельм");
  });
  it("восстанавливает все записи резервной копии", () => {
    const a = person(),
      b = person(),
      repo = emptyRepository();
    repo.characters = [a, b];
    repo.activeId = b.id;
    expect(importJson(exportBackup(repo)).characters).toEqual([a, b]);
  });
  it.each([
    "{broken",
    "[]",
    "null",
    "42",
    '{"schemaVersion":2}',
    '{"fields":{}}',
  ])("отклоняет повреждённый или несовместимый JSON %s", (text) =>
    expect(() => importJson(text)).toThrow(),
  );
  it("отклоняет несовместимую версию самого персонажа", () => {
    const c = person();
    expect(() =>
      importJson(
        JSON.stringify({
          schemaVersion: 1,
          format: "psiu-character",
          character: { ...c, schemaVersion: 9 },
        }),
      ),
    ).toThrow();
  });
  it("показывает ошибку повреждения хранилища и сохраняет исходную запись", () => {
    const store = memory();
    store.setItem(STORAGE_KEY, "{broken");
    const result = loadRepository(store);
    expect(result.error).toContain("Не удалось");
    expect(result.raw).toBe("{broken");
    expect(() => saveRepository(emptyRepository(), 0, store)).toThrow();
    expect(store.getItem(STORAGE_KEY)).toBe("{broken");
  });
  it("не уничтожает сохранение при переполнении", () => {
    const store = memory(),
      repo = saveRepository(emptyRepository(), 0, store),
      before = store.getItem(STORAGE_KEY);
    const full = {
      getItem: store.getItem,
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
    };
    expect(() => saveRepository(repo, 1, full)).toThrow("хранилище");
    expect(store.getItem(STORAGE_KEY)).toBe(before);
  });
  it("обнаруживает конфликт второй вкладки", () => {
    const store = memory();
    saveRepository(emptyRepository(), 0, store);
    expect(() => saveRepository(emptyRepository(), 0, store)).toThrow(
      "другой вкладке",
    );
  });
  it("отклоняет неизвестные каталожные записи без собственного определения", () => {
    const c = person(),
      item = makeItem("dagger");
    item.catalogId = "unknown";
    c.items.push(item);
    expect(() => validateCharacter(c)).toThrow("Неизвестный предмет");
  });
  it("проверяет собственные определения предметов и курсов", () => {
    const c = person(),
      item = makeItem("dagger");
    c.items.push(item);
    const bad = {
      ...c,
      items: [{ ...item, custom: { name: "Неполное определение" } }],
    };
    expect(() => validateCharacter(bad)).toThrow();
  });
  it("не принимает опасные имена свойств и повторяющиеся внутренние идентификаторы", () => {
    expect(() => importJson('{"schemaVersion":1,"__proto__":{}}')).toThrow();
    const c = person(),
      item = makeItem("dagger");
    c.items.push(item, structuredClone(item));
    expect(() => validateCharacter(c)).toThrow("повторяются");
  });
  it("обнаруживает потерянную ссылку на носильщика", () => {
    const c = person(),
      item = makeItem("dagger");
    item.location = newId();
    c.items.push(item);
    expect(() => validateCharacter(c)).toThrow("носильщик");
  });
});
describe("Полнота и нормативные значения каталогов", () => {
  it("содержит 85 Чар, 20 Песен, 20 Рун, 36 оберегов, 102 товара", () => {
    expect(catalogs.spells).toHaveLength(125);
    expect(catalogs.gear).toHaveLength(102);
    expect(catalogs.magicItems).toHaveLength(36);
    expect(catalogs.courses).toHaveLength(70);
    expect(
      catalogs.spells.filter((x) =>
        ["common", "special", "light", "dark"].includes(x.group),
      ),
    ).toHaveLength(85);
  });
  it("подтверждает неизменность предоставленного источника", () => {
    const source = readFileSync("docs/source-rules.md");
    expect(createHash("sha256").update(source).digest("hex")).toBe(
      catalogs.sourceSha256,
    );
    expect(source.toString()).toContain("Версия 3.3.16");
    expect(catalogs.version).toBe("3.3.16");
  });
  it("не содержит дублирующихся ID или формул без режимов и полных описаний", () => {
    for (const list of [
      catalogs.gear,
      catalogs.spells,
      catalogs.courses,
      catalogs.magicItems,
    ])
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    for (const s of catalogs.spells) {
      expect(s.modes.length).toBeGreaterThan(0);
      expect(s.body.length).toBeGreaterThan(50);
      expect(s.line).toBeGreaterThan(4926);
    }
  });
  it("сверяет ключевые цены разных единиц и полные комплекты", () => {
    expect(gearById["armor-plate"].priceBronze).toBe(13000);
    expect(gearById.elephant.priceBronze).toBe(1750000);
    expect(gearById.beer.priceBronze).toBe(10);
    expect(gearById["meat-smoked"].priceBronze).toBe(5);
    expect(gearById.arrows.packSize).toBe(20);
    expect(gearById.bolts.packSize).toBe(30);
    expect(gearById["ration-tinned"].packSize).toBe(7);
  });
  it("содержит новую классификацию доспехов без лат", () => {
    const armor = sections.find((x) => x.title === "Доспехи / Одежда")!;
    expect(armor.body).toContain("усиленный кольчужный доспех");
    expect(armor.body).toContain("полный кольчужный доспех");
    expect(armor.body).toContain("кольчужный хауберк");
    expect(armor.body).not.toContain("латный доспех");
    expect(armor.body).not.toContain("|Латы|");
  });
  it("сохраняет все разделы исходника и руническую письменность", () => {
    expect(sections).toHaveLength(484);
    expect(sections.some((x) => x.id === "контрзаклинание")).toBe(false);
    expect(
      sections.some(
        (x) =>
          x.title === "Магическая письменность" &&
          x.body.includes("ᚠ") &&
          x.body.includes("ᛟ"),
      ),
    ).toBe(true);
  });
});
