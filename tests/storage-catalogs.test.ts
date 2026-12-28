import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { catalogs, courseById, gearById } from "../src/data";
import { newId, makeRecord } from "../src/model/character";
import {
  BACKUP_KEY,
  STORAGE_KEY,
  exportCharacter,
  importJson,
  parseCharacterJson,
  validateCharacter,
  loadLocalSave,
  saveLocalSave,
} from "../src/storage";
import { makeItem } from "../src/engine/equipment";
import { person, magician, trained } from "./helpers";

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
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
    const restored = parseCharacterJson(exportCharacter(c)).character;
    expect(restored).toEqual(c);
    expect(JSON.parse(exportCharacter(restored)).character).toEqual(
      JSON.parse(exportCharacter(c)).character,
    );
  });
  it("сохраняет один лист и незавершённый шаг", () => {
    const store = memory(),
      a = person();
    a.step = 4;
    a.creationStage = "review";
    const saved = saveLocalSave(a, 0, store);
    const restored = loadLocalSave(store);
    expect(restored.kind).toBe("saved");
    if (restored.kind !== "saved") return;
    expect(restored.save.character?.creationStage).toBe("review");
    expect(restored.save.character?.step).toBe(4);
    expect(saved.revision).toBe(1);
    expect(saved.version).toBe(2);
  });
  it("не хранит предыдущего персонажа в резервном ключе", () => {
    const store = memory(),
      a = person(),
      b = person();
    const first = saveLocalSave(a, 0, store);
    saveLocalSave(b, first.revision, store);
    expect(store.getItem(BACKUP_KEY)).toBeNull();
    const restored = loadLocalSave(store);
    expect(restored.kind).toBe("saved");
    if (restored.kind !== "saved") return;
    expect(restored.save.character?.id).toBe(b.id);
  });
  it("проверка JSON сохраняет идентификатор; решение о замене принимает Игрок", () => {
    const c = person(),
      result = parseCharacterJson(exportCharacter(c));
    expect(result.character.id).toBe(c.id);
    expect(result.character).not.toBe(c);
    expect(c.identity.name).toBe("Кенхельм");
  });
  it("извлекает одного выбранного персонажа из резервной копии", () => {
    const a = person(),
      b = person();
    a.identity.name = "А";
    b.identity.name = "Б";
    const result = importJson(
      JSON.stringify({
        format: "psiu-backup",
        schemaVersion: 3,
        characters: [a, b],
        activeId: b.id,
      }),
    );
    expect(result.format).toBe("backup");
    if (result.format !== "backup") return;
    expect(result.selection.characters).toHaveLength(2);
    expect(result.selection.recommendedId).toBe(b.id);
    expect(result.selection.characters[0].character).toEqual(a);
  });
  it("не принимает пустую резервную копию и повторяющиеся ID", () => {
    expect(() =>
      importJson(
        JSON.stringify({
          format: "psiu-backup",
          schemaVersion: 3,
          characters: [],
          activeId: "",
        }),
      ),
    ).toThrow("не содержит");
    const a = person(),
      b = person();
    expect(() =>
      importJson(
        JSON.stringify({
          format: "psiu-backup",
          schemaVersion: 3,
          characters: [a, { ...b, id: a.id }],
          activeId: a.id,
        }),
      ),
    ).toThrow(/повторяются/i);
  });
  it("при неверном activeId в копии не выбирает первого персонажа сам", () => {
    const a = person(),
      b = person();
    const result = importJson(
      JSON.stringify({
        format: "psiu-backup",
        schemaVersion: 3,
        characters: [a, b],
        activeId: "missing",
      }),
    );
    expect(result.format).toBe("backup");
    if (result.format !== "backup") return;
    expect(result.selection.recommendedId).toBe("");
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
    const result = loadLocalSave(store);
    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;
    expect(result.error).toContain("Не удалось");
    expect(result.raw).toBe("{broken");
    expect(() => saveLocalSave(null, 0, store)).toThrow();
    expect(store.getItem(STORAGE_KEY)).toBe("{broken");
  });
  it("не уничтожает сохранение при переполнении", () => {
    const store = memory();
    const first = saveLocalSave(person(), 0, store);
    const before = store.getItem(STORAGE_KEY);
    const full = {
      getItem: store.getItem,
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
      removeItem: store.removeItem,
    };
    expect(() => saveLocalSave(person(), first.revision, full)).toThrow(
      "хранилище",
    );
    expect(store.getItem(STORAGE_KEY)).toBe(before);
  });
  it("обнаруживает конфликт второй вкладки", () => {
    const store = memory();
    saveLocalSave(null, 0, store);
    expect(() => saveLocalSave(null, 0, store)).toThrow("другой вкладке");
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
    expect(() => validateCharacter(c)).toThrow(/повторяются/i);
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
  it("содержит 131 формулу, 36 оберегов, 103 товара, 71 курс и 16 материалов", () => {
    expect(catalogs.spells).toHaveLength(131);
    expect(catalogs.gear).toHaveLength(103);
    expect(catalogs.magicItems).toHaveLength(36);
    expect(catalogs.courses).toHaveLength(71);
    expect(catalogs.traditions).toHaveLength(4);
    expect(catalogs.naturalMaterials).toHaveLength(16);
    expect(
      catalogs.spells.filter((x) =>
        ["common", "special", "light", "dark"].includes(x.group),
      ),
    ).toHaveLength(91);
  });
  it("подтверждает контрольную сумму копии XIX", () => {
    const source = readFileSync("docs/source-rules.md");
    expect(createHash("sha256").update(source).digest("hex")).toBe(
      catalogs.sourceSha256,
    );
    expect(source.toString()).toContain("Версия 3.3.24");
    expect(catalogs.version).toBe("3.3.24");
    expect(catalogs.sourceHeader).toBe(
      "Версия 3.3.24  27.12.2026, редакция XIX",
    );
  });
  it("не содержит дублирующихся ID или формул без режимов и полных описаний", () => {
    for (const list of [
      catalogs.gear,
      catalogs.spells,
      catalogs.courses,
      catalogs.magicItems,
      catalogs.naturalMaterials,
    ])
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    for (const s of catalogs.spells) {
      expect(s.modes.length).toBeGreaterThan(0);
      expect(s.body.length).toBeGreaterThan(50);
      expect(s.line).toBeGreaterThan(4926);
    }
    expect(
      catalogs.spells.some((s) => s.id === "special:проклятие-или-запрет"),
    ).toBe(true);
  });
  it("сверяет ключевые цены, новые товары и полные комплекты", () => {
    expect(gearById["armor-plate"].priceBronze).toBe(13000);
    expect(gearById.elephant.priceBronze).toBe(1750000);
    expect(gearById["elephant-armored"]).toMatchObject({
      priceBronze: 2250000,
      capacity: 100,
      armorLoad: 20,
    });
    expect(gearById.beer.priceBronze).toBe(10);
    expect(gearById["meat-smoked"].priceBronze).toBe(5);
    expect(gearById.arrows.packSize).toBe(20);
    expect(gearById.bolts.packSize).toBe(30);
    expect(gearById["ration-tinned"]).toMatchObject({
      name: "Сушёный паёк на 7 дней",
      packSize: 7,
      priceBronze: 300,
    });
    expect(gearById.kaltrops).toMatchObject({
      name: "Кальтропы, 12 шт.",
      packSize: 12,
      priceBronze: 200,
    });
    expect(gearById.fodder).toMatchObject({
      name: "Фураж, 1 предмет",
      priceBronze: 10,
    });
    expect(gearById.boat).toMatchObject({ capacity: 40, speed: 3 });
    // Описание дротиков принадлежит таблице оружия; колонка Нагрузки
    // из таблицы Снаряжения не должна его затирать.
    expect(gearById.javelins).toMatchObject({
      body: "Метательное. Можно подобрать.",
      load: 2,
      loadText: "2",
    });
  });
  it("отражает оружие, доступность и природные материалы 3.3.24", () => {
    expect(gearById.poleaxe).toBeUndefined();
    expect(gearById.polearm).toMatchObject({
      name: "Глефа",
      grade: 2,
      availability: "uncommon",
    });
    expect(gearById.mace).toMatchObject({
      grade: 1,
      defensePenaltyVsArmor: "superheavy",
    });
    expect(gearById.bastard).toMatchObject({
      grade: 1,
      versatileGrip: true,
    });
    expect(gearById.shortsword.name).toBe("Меч, одноручный");
    expect(gearById.greatsword.name).toBe("Меч, большой");
    expect(courseById["weapon:poleaxe"]?.name).toBe("Владение: Полэкс");
    expect(courseById["weapon:halberd"]?.name).toBe("Владение: Глефа");
    expect(courseById["craft:аптекарь"]).toMatchObject({
      name: "Аптекарь (алхимик)",
      days: 1080,
      method: "формальное",
    });
    expect(courseById["weapon:javelin"]).toMatchObject({
      name: "Владение: Дротик",
      days: 180,
    });
    expect(courseById["animal-training"]?.name).toBe("Дрессировка");
    for (const id of [
      "craft:каменщик",
      "craft:кораблестроитель",
      "craft:контрабандист",
      "craft:слежка",
    ])
      expect(courseById[id]).toBeTruthy();
    expect(
      catalogs.naturalMaterials.find((x) => x.name === "Бирюза"),
    ).toMatchObject({
      category: "mineral",
      availability: { unawakened: "10+", awakened: "12" },
      awakeningRequired: true,
    });
    expect(
      catalogs.naturalMaterials.find((x) => x.name === "Пух птенца Рух"),
    ).toMatchObject({ category: "animal", awakeningRequired: false });
    expect(new Set(catalogs.naturalMaterials.map((x) => x.category))).toEqual(
      new Set(["plant", "animal", "mineral"]),
    );
  });
  it("сохраняет старый полэкс как собственный предмет без потери истории", () => {
    const c = magician();
    c.rulesVersion = "3.3.16";
    const item = makeItem("dagger");
    item.catalogId = "poleaxe";
    item.name = "Полэкс";
    item.paidBronze = 1500;
    item.purchasePacks = 1;
    item.purchaseId = item.id;
    c.items.push(item);
    const restored = validateCharacter(JSON.parse(exportCharacter(c)).character);
    expect(restored.rulesVersion).toBe("3.3.16");
    const legacy = restored.items.find((x) => x.name === "Полэкс")!;
    expect(legacy).toMatchObject({
      catalogId: "custom",
      paidBronze: 1500,
      purchasePacks: 1,
      purchaseId: item.id,
      custom: {
        id: "legacy-poleaxe",
        name: "Полэкс",
        category: "weapon",
        grade: 2,
        training: "poleaxe",
      },
    });
    expect(legacy.notes).toContain("3.3.22");
  });
  it("обновляет старые каталожные названия при загрузке, не трогая ручные", () => {
    const c = person();
    const polearm = makeItem("polearm");
    polearm.name = "Древковое оружие";
    const bastard = makeItem("bastard");
    bastard.name = "Меч, полуторный / Бастард";
    const ration = makeItem("ration-tinned");
    ration.name = "Мой личный паёк";
    c.items.push(polearm, bastard, ration);
    const restored = validateCharacter(
      JSON.parse(exportCharacter(c)).character,
    );
    expect(restored.items.find((x) => x.id === polearm.id)?.name).toBe(
      "Глефа",
    );
    expect(restored.items.find((x) => x.id === bastard.id)?.name).toBe(
      "Меч, полуторный",
    );
    expect(restored.items.find((x) => x.id === ration.id)?.name).toBe(
      "Мой личный паёк",
    );
  });
  it("полный справочник разделов удалён и не возвращается", () => {
    expect(existsSync("src/data/sections.json")).toBe(false);
    expect(existsSync("src/ui/app/RulesReference.tsx")).toBe(false);
    expect("sections" in catalogs).toBe(false);
    const srcFiles = ["src", "e2e"].flatMap((dir) =>
      (function walk(path: string): string[] {
        return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
          const full = `${path}/${entry.name}`;
          return entry.isDirectory() ? walk(full) : [full];
        });
      })(dir).filter((file) => /\.(ts|tsx|css)$/.test(file)),
    );
    for (const file of srcFiles) {
      const content = readFileSync(file, "utf8");
      expect(content, file).not.toContain("psiu:reference");
      expect(content, file).not.toContain("RulesReference");
      expect(content, file).not.toContain("useRulesReference");
    }
  });
  it("сохраняет старые ID формул, курсов и оберегов 3.3.16", () => {
    const legacy = JSON.parse(
      readFileSync("tests/fixtures/legacy-3.3.16-ids.json", "utf8"),
    ) as { spells: string[]; courses: string[]; magicItems: string[] };
    expect(legacy.spells).toHaveLength(125);
    expect(legacy.courses).toHaveLength(70);
    expect(legacy.magicItems).toHaveLength(36);
    const ids = (rows: { id: string }[]) => new Set(rows.map((x) => x.id));
    const spellIds = ids(catalogs.spells),
      courseIds = ids(catalogs.courses),
      itemIds = ids(catalogs.magicItems);
    expect(legacy.spells.filter((id) => !spellIds.has(id))).toEqual([]);
    const replaced = legacy.courses.filter((id) => !courseIds.has(id));
    expect(replaced).toEqual([
      "weapon:throw-dagger",
      "weapon:throw-handaxe",
      "weapon:throw-javelin",
      "weapon:throw-spear",
    ]);
    for (const id of replaced) {
      const c = person();
      trained(c, id.replace("throw-", "")).courseId = id;
      const restored = parseCharacterJson(JSON.stringify(c)).character;
      expect(restored.education[0].courseId).toBe(id.replace("throw-", ""));
    }
    expect(legacy.magicItems.filter((id) => !itemIds.has(id))).toEqual([]);
  });
  it("сохраняет руническую письменность в исходнике", () => {
    const source = readFileSync("docs/source-rules.md", "utf8");
    expect(source).toContain("Магическая письменность");
    expect(source).toContain("ᚠ");
    expect(source).toContain("ᛟ");
  });
});
