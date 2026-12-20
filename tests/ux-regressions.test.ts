import { describe, expect, it, vi } from "vitest";
import { catalogs } from "../src/data";
import { moneyValue } from "../src/engine/core";
import { createCharacter, creationStages } from "../src/model/character";
import {
  finishCreation,
  setCreationStage,
  creationStageErrors,
} from "../src/engine/character";
import {
  defense,
  consumeSupply,
  makeItem,
  buyItem,
  returnPurchase,
  movement,
} from "../src/engine/equipment";
import { educationResult, makeStudy } from "../src/engine/education";
import {
  generateSword,
  inheritanceProbability,
  rollInheritance,
} from "../src/engine/inheritance";
import {
  arts,
  itemPool,
  spellSaveModifier,
  syncArts,
} from "../src/engine/magic";
import {
  exportCharacter,
  parseCharacterJson,
  loadLocalSave,
  STORAGE_KEY,
  validateCharacter,
} from "../src/storage";
import { courseSummary, educationOffer } from "../src/presentation/education";
import { person, magician, trained, randomDice, formula } from "./helpers";

function swordHolder(mind = 7) {
  const c = person();
  c.traits.base.mind = mind;
  const sword = generateSword(
    c,
    randomDice(4, 3, 4, 3, 2, 2, 2),
    () => {},
    true,
  );
  sword.equipped = true;
  sword.magic.profilePending = false;
  c.items.push(sword);
  return { c, sword };
}
function oldState(c = person()) {
  const value = JSON.parse(JSON.stringify(c));
  value.schemaVersion = 1;
  delete value.creationStage;
  delete value.generation.ageChoiceMade;
  delete value.generation.educationApproved;
  delete value.generation.inheritance.itemIds;
  value.rulesVersion = "3.3.16";
  return value;
}
describe("Меч заклинаний: свойства текущего владельца", () => {
  it.each([2, 5, 9])(
    "владелец с Умом %i получает оружие и +1 защиты, без запаса",
    (mind) => {
      const { c, sword } = swordHolder(mind);
      expect(defense(c).magicSave).toBe(1);
      expect(itemPool(c, sword)).toBe(0);
    },
  );
  it("наследство до образования не отложено и повторно не бросается", () => {
    const c = person();
    c.generation.doubled = true;
    c.age = 46;
    c.traits.ageLoss.strength = 1;
    rollInheritance(c, randomDice(4, 4, 6, 6, 1, 1, 1, 1, 1));
    expect(c.generation.inheritance.pending).toBe("");
    expect(c.items.some((x) => x.magic.gift === "Меч заклинаний")).toBe(true);
    const saved = structuredClone(c);
    expect(() => rollInheritance(c)).toThrow("уже проведена");
    expect(c).toEqual(saved);
  });
  it("при освоении колдовства защита уступает место запасу и −1 против Чар", () => {
    const { c, sword } = swordHolder(11);
    expect(defense(c).magicSave).toBe(1);
    trained(c, "sorcery");
    c.magic.known = catalogs.spells
      .filter((s) => s.group === "common")
      .slice(0, 3)
      .map((s) => s.id);
    expect(arts(c).some((x) => x.id === "sorcery")).toBe(true);
    expect(itemPool(c, sword)).toBe(2);
    expect(defense(c).magicSave).toBe(0);
    expect(spellSaveModifier(c, formula("Создание плодов"))).toBe(-1);
    sword.magic.poolUsed = 1;
    expect(sword.magic.poolUsed).toBe(1);
  });
  it("только фэйри не даёт колдовских преимуществ", () => {
    const { c, sword } = swordHolder(10);
    c.magic.arts.push({
      id: "fae",
      initialLimit: 3,
      acquiredMind: 10,
      at: "До игры",
    });
    expect(defense(c).magicSave).toBe(1);
    expect(itemPool(c, sword)).toBe(0);
    expect(
      spellSaveModifier(c, catalogs.spells.find((s) => s.group === "song")!),
    ).toBe(0);
  });
  it("смена владельца сохраняет накопленное; сброс запаса отмечается вручную", () => {
    const { c, sword } = swordHolder(10);
    sword.magic.poolUsed = 2;
    const other = magician(12);
    c.items = [];
    other.items.push(structuredClone(sword));
    expect(itemPool(other, other.items[0])).toBe(3);
    expect(other.items[0].magic.poolUsed).toBe(2);
    other.items[0].magic.poolUsed = 0;
    expect(other.items[0].magic.poolUsed).toBe(0);
  });
});
describe("Миграция 1 → 2", () => {
  it.each([
    [0, "traits"],
    [1, "origin"],
    [2, "education"],
    [3, "education"],
    [4, "equipment"],
    [5, "review"],
  ])("старый этап %i → %s", (step, stage) => {
    const old = oldState();
    old.step = step;
    const c = validateCharacter(old);
    expect(c.creationStage).toBe(stage);
    expect(c.rulesVersion).toBe("3.3.16");
  });
  it("старое незавершённое наследство открывается до образования", () => {
    const old = oldState();
    old.step = 5;
    old.generation.doubled = true;
    expect(validateCharacter(old).creationStage).toBe("origin");
  });
  it("восстанавливает ошибочный pending без бросков и повторной выдачи", () => {
    const old = oldState();
    old.step = 5;
    old.generation.inheritance = {
      ...old.generation.inheritance,
      checked: true,
      received: true,
      category: 12,
      pending:
        "Выпал меч заклинаний, доступный только Заклинателю. Награда не заменена; требуется решение Рефери.",
    };
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Нельзя бросать при миграции");
    });
    try {
      const c = validateCharacter(old);
      expect(c.items).toHaveLength(1);
      expect(c.generation.inheritance.pending).toBe("");
      expect(c.generation.inheritance.itemIds).toEqual([c.items[0].id]);
      expect(c.items[0].magic.gift).toBe("Меч заклинаний");
      expect(c.items[0].magic.profilePending).toBe(true);
      expect(validateCharacter(c)).toEqual(c);
      expect(random).not.toHaveBeenCalled();
      expect(c.money).toEqual(old.money);
      expect(c.generation.inheritance.rolls).toEqual(
        old.generation.inheritance.rolls,
      );
    } finally {
      random.mockRestore();
    }
  });
  it("связывает существующий меч заклинаний без второй копии и чужих связей", () => {
    const base = person();
    const existing = generateSword(
      base,
      randomDice(4, 3, 4, 3, 2, 2, 2),
      () => {},
      true,
    );
    existing.id = "existing-spell-sword";
    const unrelated = makeItem("dagger");
    unrelated.id = "legacy-dagger";
    base.items.push(unrelated, existing);
    const old = oldState(base);
    old.step = 5;
    old.generation.doubled = true;
    old.generation.inheritance = {
      ...old.generation.inheritance,
      checked: true,
      received: true,
      category: 12,
      pending:
        "Выпал меч заклинаний, доступный только Заклинателю. Награда не заменена; требуется решение Рефери.",
    };
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Нельзя бросать при миграции");
    });
    try {
      const c = validateCharacter(old);
      expect(c.items).toHaveLength(2);
      expect(c.items.filter((x) => x.magic.gift === "Меч заклинаний")).toHaveLength(1);
      expect(c.generation.inheritance.itemIds).toEqual(["existing-spell-sword"]);
      expect(c.generation.inheritance.pending).toBe("");
      expect(validateCharacter(c)).toEqual(c);
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });
  it("сохраняет исторические пределы, ручные правки и нестандартные записи", () => {
    const c = magician();
    syncArts(c);
    finishCreation(c);
    c.vitals.initialWoundLimit = 8;
    c.traits.permanent.mind = -2;
    c.magic.arts[0].initialLimit = 9;
    const custom = makeStudy(c, "custom", "", {
      ...catalogs.courses[0],
      id: "custom",
      name: "Собственный курс",
    });
    c.education.push(custom);
    const sword = generateSword(
      c,
      randomDice(3, 3, 3, 3, 3, 3),
      () => {},
      true,
    );
    sword.magic.poolUsed = 2;
    c.items.push(sword);
    const old = oldState(c),
      copy = validateCharacter(old);
    expect(copy.vitals).toEqual(old.vitals);
    expect(copy.traits).toEqual(old.traits);
    expect(copy.magic).toEqual(old.magic);
    expect(copy.items).toEqual(old.items);
    expect(copy.education).toEqual(old.education);
  });
  it("загружает настоящую обёртку localStorage прежней схемы", () => {
    const old = oldState();
    old.step = 4;
    const loaded = loadLocalSave({
      getItem: (key) =>
        key === STORAGE_KEY
          ? JSON.stringify({
              version: 1,
              revision: 7,
              activeId: old.id,
              characters: [old],
            })
          : null,
    });
    expect(loaded.kind).toBe("legacy-auto");
    if (loaded.kind !== "legacy-auto") return;
    expect(loaded.legacy.revision).toBe(7);
    expect(loaded.legacy.characters[0].character.creationStage).toBe(
      "equipment",
    );
  });
  it("новый JSON полностью переносит устойчивый этап", () => {
    const c = person();
    setCreationStage(c, "education");
    expect(parseCharacterJson(exportCharacter(c)).character).toEqual(c);
  });
});
describe("Каталог и управление ресурсами", () => {
  it("Егерь включает топор, сокращает копьё; удаление возвращает срок", () => {
    const c = person();
    trained(c, "ranger");
    const spear = catalogs.courses.find((x) => x.id === "weapon:spear")!;
    expect(educationOffer(c, spear).plan.days).toBe(120);
    expect(
      educationOffer(
        c,
        catalogs.courses.find((x) => x.id === "weapon:handaxe")!,
      ).plan.duplicate,
    ).toBe(true);
    const e = makeStudy(c, spear.id);
    e.requirementsConfirmed = true;
    c.education.push(e);
    expect(educationResult(c).spent).toBe(1200);
    c.education = c.education.filter((x) => x.courseId !== "ranger");
    expect(educationResult(c).entries[0].plan.days).toBe(240);
  });
  it("половина сокращённого курса соответствует БА 0", () => {
    const c = person();
    trained(c, "ranger");
    const spear = catalogs.courses.find((x) => x.id === "weapon:spear")!;
    const offer = educationOffer(c, spear, "", true);
    expect(offer.time).toBe(60);
    c.education.push(offer.entry);
    expect(educationResult(c).weaponModifiers.spear).toBe(0);
  });
  it("числовое ограничение магии видно до добавления", () => {
    const c = person(),
      course = catalogs.courses.find((x) => x.id === "sorcery")!;
    expect(educationOffer(c, course).available).toBe(false);
    expect(educationOffer(c, course).reason).toContain("Ум 10");
  });
  it("нет ошибки имени на первом шаге; есть на завершающем", () => {
    const c = createCharacter();
    expect(creationStageErrors(c, "traits")).not.toContain(
      "Укажите имя персонажа.",
    );
    expect(creationStageErrors(c, "review")).toContain(
      "Укажите имя персонажа.",
    );
    expect(creationStages).toHaveLength(5);
  });
  it("сокращённые описания не начинаются техническими маркерами", () => {
    for (const course of catalogs.courses)
      expect(courseSummary(course)).not.toMatch(/^- Способ/);
  });
  it("покупка учитывает наследство, отмена возвращает сумму", () => {
    const c = person();
    c.money.silver = 50;
    const before = structuredClone(c.money);
    buyItem(c, "dagger");
    expect(c.money).not.toEqual(before);
    returnPurchase(c, c.items[0].id);
    expect(c.money).toEqual(before);
  });
  it("факел расходуется; вода не уничтожает тару и меняет Нагрузку", () => {
    const c = person(),
      torch = makeItem("torches"),
      water = makeItem("waterskin");
    torch.quantity = 1;
    water.quantity = 2;
    water.full = true;
    c.items.push(torch, water);
    const load = movement(c).load;
    consumeSupply(c, torch.id);
    expect(torch.quantity).toBe(0);
    expect(torch.status).toBe("used");
    consumeSupply(c, water.id);
    expect(water.quantity).toBe(1);
    expect(
      c.items
        .filter((x) => x.catalogId === "waterskin")
        .reduce((n, x) => n + x.quantity, 0),
    ).toBe(2);
    expect(movement(c).load).toBeLessThanOrEqual(load);
  });
  it("отмена покупки нескольких животных удаляет всех связанных носильщиков", () => {
    const c = person();
    c.money.gold = 10;
    buyItem(c, "mule", 2);
    expect(c.companions).toHaveLength(2);
    const id = c.items[0].id;
    returnPurchase(c, id);
    expect(c.companions).toHaveLength(0);
    expect(c.items).toHaveLength(0);
    expect(moneyValue(c.money)).toBe(100000);
  });
  it("динамический шанс учитывает пограничную семёрку", () => {
    expect(inheritanceProbability(40)).toBeCloseTo(15 / 36);
    expect(inheritanceProbability(52)).toBeCloseTo(19 / 36);
    expect(inheritanceProbability(60)).toBeCloseTo(21 / 36);
  });
});
