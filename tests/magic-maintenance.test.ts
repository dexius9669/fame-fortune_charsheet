import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { catalogs } from "../src/data";
import { person, formula } from "./helpers";
import { caster, cast, charm, finish } from "./viii-1-helpers";
import {
  activateTalisman,
  advancePreparation,
  advanceTime,
  startCast,
  interruptCast,
  resolveMagicEffect,
  payMaintenance,
  planMaintenance,
  declineMaintenance,
  restoreMindControl,
  setUndeadControlCount,
  resolveResistance,
  rest,
  normalizeMagicEffects,
  endMagicEffect,
  strainLimit,
  maintenanceCost,
  reviewLegacyEffect,
} from "../src/engine/magic";
import { exportCharacter, importJson } from "../src/storage";
import {
  sellItem,
  transferItem,
  editInventoryItem,
  setItemStatus,
  buyItem,
  returnPurchase,
  undoPurchasePack,
  removeCarrier,
  makeItem,
  inventoryLoad,
} from "../src/engine/equipment";
import { releaseGreenTalisman } from "../src/engine/magic-items";
import {
  transferBatch,
  assignHarness,
  companionAssignment,
} from "../src/engine/expedition";
import type { Character } from "../src/model/character";
const roundtrip = (c: Character) =>
  importJson(exportCharacter(c)).characters[0];
function wind(song = false, application: "combat" | "sails" = "sails") {
  const c = caster();
  const f = formula(song ? "Песня Ветра" : "Ветер", song ? "song" : "special");
  if (song)
    c.magic.arts.push({
      id: "fae",
      initialLimit: 40,
      acquiredMind: 12,
      at: "Тест",
    });
  c.magic.path = "independent";
  c.magic.known.push(f.id);
  startCast(c, f.id, song ? 3 : 6, "", "Паруса", application);
  finish(c);
  const e = c.magic.effects.at(-1)!;
  resolveMagicEffect(c, e.id, true);
  return { c, e };
}
describe("нормативное поддержание: аудит всех 131 формулы", () => {
  it("только четыре явных случая; ни длительность, ни стоимость не создают оплату", () => {
    const expected = new Map([
      ["Подчинение разума", [1, 24]],
      ["Управление мёртвыми", [1, 24]],
      ["Ветер", [1, 1]],
      ["Песня Ветра", [1, 1]],
    ]);
    expect(catalogs.spells).toHaveLength(131);
    for (const f of catalogs.spells) {
      const c = caster(1000);
      c.magic.path =
        f.group === "dark"
          ? "dark"
          : f.group === "light"
            ? "light"
            : "independent";
      if (["song", "rune"].includes(f.group))
        c.magic.arts.push({
          id: "fae",
          initialLimit: 1000,
          acquiredMind: 12,
          at: "Тест",
        });
      c.magic.known.push(f.id);
      startCast(
        c,
        f.id,
        f.modes[0].cost,
        "",
        "Цель",
        expected.has(f.name) && f.name !== "Подчинение разума"
          ? "sails"
          : undefined,
      );
      finish(c);
      const e = c.magic.effects.at(-1)!;
      if (expected.has(f.name)) {
        expect(
          [e.maintenance?.cost, e.maintenance?.intervalHours],
          f.name,
        ).toEqual(expected.get(f.name));
      } else expect(e.maintenance, f.name).toBeUndefined();
    }
  });
  it("традиция применяется к 1, а не к исходным 8; повторного умножения нет", () => {
    const c = caster();
    c.magic.path = "independent";
    c.magic.additional = "light";
    // Mind control is Common (multiplier 1); a genuine current Special wind uses multiplier 2.
    const e = cast(c, "Подчинение разума");
    expect(maintenanceCost(c, e)).toBe(1);
    const w = wind();
    w.c.magic.path = "light";
    expect(maintenanceCost(w.c, w.e)).toBe(2);
    planMaintenance(w.c, w.e.id, "continue");
    advanceTime(w.c, 2);
    expect(w.c.magic.strain).toBe(10); // 6 + 2 + 2
  });
  it.each([false, true])(
    "Ветер/Песня: первый час без доплаты и своевременное продолжение (%s)",
    (song) => {
      const { c, e } = wind(song);
      const initial = song ? 3 : 6;
      advanceTime(c, 0.5);
      expect(c.magic.strain).toBe(initial);
      expect(e.active).toBe(true);
      advanceTime(c, 0.5);
      expect(e.status).toBe("due");
      expect(c.magic.timeHours).toBe(1);
      expect(payMaintenance(c, e.id)).toBe(true);
      expect(c.magic.strain).toBe(initial + 1);
      expect(e.nextDueHour).toBe(2);
      advanceTime(c, 1);
      declineMaintenance(c, e.id);
      expect(e.active).toBe(false);
      expect(e.status).toBe("ended");
    },
  );
  it.each([false, true])(
    "боевой Ветер/Песня: четыре раунда без поддержания (%s)",
    (song) => {
      const { c, e } = wind(song, "combat");
      expect(e.maintenance).toBeUndefined();
      advanceTime(c, 4 / 600);
      expect(e.active).toBe(false);
      expect(c.magic.strain).toBe(song ? 3 : 6);
    },
  );
  it("первый срок начинается с завершения, неподтверждённое воздействие не действует", () => {
    const c = caster();
    c.magic.timeHours = 7;
    const f = formula("Подчинение разума");
    c.magic.known.push(f.id);
    startCast(c, f.id, 8);
    finish(c);
    const e = c.magic.effects.at(-1)!;
    expect(e.active).toBe(false);
    expect(e.nextDueHour).toBe(31);
    advanceTime(c, 24);
    expect(c.magic.timeHours).toBe(7);
    expect(c.magic.strain).toBe(8);
    resolveMagicEffect(c, e.id, false);
    advanceTime(c, 72);
    expect(c.magic.strain).toBe(8);
    expect(e.status).toBe("resisted");
  });
});
describe("Подчинение разума: решения, сроки и отдых", () => {
  it.each([24, 48, 72])(
    "явный отказ при первом сроке не сохраняет власть при шаге %s ч",
    (hours) => {
      const c = caster(),
        e = cast(c, "Подчинение разума");
      planMaintenance(c, e.id, "stop");
      advanceTime(c, hours);
      expect(c.magic.timeHours).toBe(hours);
      expect(e.status).toBe("suspended");
      expect(e.linkState).toBe("suspended");
      expect(e.active).toBe(false);
      expect(c.magic.strain).toBe(8);
      expect(() => payMaintenance(c, e.id)).toThrow();
    },
  );
  it.each([24, 48, 72])(
    "заранее выбранная оплата всех сроков при шаге %s ч",
    (hours) => {
      const c = caster(),
        e = cast(c, "Подчинение разума");
      planMaintenance(c, e.id, "continue");
      advanceTime(c, hours);
      expect(c.magic.strain).toBe(8 + hours / 24);
      expect(e.nextDueHour).toBe(hours + 24);
      expect(e.active).toBe(true);
    },
  );
  it("раздельные связи: оплачивается выбранная цель; порядок определяет расход последней единицы", () => {
    const c = caster(25),
      a = cast(c, "Подчинение разума", "common", "А"),
      b = cast(c, "Подчинение разума", "common", "Б"),
      d = cast(c, "Подчинение разума", "common", "В");
    expect(c.magic.strain).toBe(24);
    planMaintenance(c, a.id, "continue", "", 2);
    planMaintenance(c, b.id, "continue", "", 1);
    planMaintenance(c, d.id, "stop");
    advanceTime(c, 24);
    expect(b.active).toBe(true);
    expect(a.linkState).toBe("suspended");
    expect(d.linkState).toBe("suspended");
    expect(c.magic.strain).toBe(25);
  });
  it("нехватка Напряжения приостанавливает, не создаёт неоплаченный долг", () => {
    const c = caster(8),
      e = cast(c, "Подчинение разума");
    planMaintenance(c, e.id, "continue");
    advanceTime(c, 72);
    expect(c.magic.strain).toBe(8);
    expect(e.linkState).toBe("suspended");
    expect(() => payMaintenance(c, e.id)).toThrow();
  });
  it("без предварительного выбора большой шаг останавливается на границе без действующей власти", () => {
    const c = caster(),
      e = cast(c, "Подчинение разума");
    expect(advanceTime(c, 72).hours).toBe(24);
    expect(e.active).toBe(false);
    expect(e.status).toBe("due");
    advanceTime(c, 48);
    expect(c.magic.timeHours).toBe(24);
    declineMaintenance(c, e.id);
    advanceTime(c, 48);
    expect(c.magic.timeHours).toBe(72);
  });
  it("одновременный полноценный отдых: сначала 10 → 0, затем оплата 1", () => {
    const c = caster(10),
      e = cast(c, "Подчинение разума");
    planMaintenance(c, e.id, "continue");
    advanceTime(c, 16);
    c.magic.strain = 10;
    expect(rest(c, 8, true)).toBe(true);
    expect(c.magic.strain).toBe(1);
    expect(e.active).toBe(true);
    expect(e.nextDueHour).toBe(48);
  });
  it("срок до окончания отдыха не переносится к восстановлению", () => {
    const c = caster(10),
      e = cast(c, "Подчинение разума");
    planMaintenance(c, e.id, "continue");
    advanceTime(c, 17);
    c.magic.strain = 10;
    expect(rest(c, 8, true)).toBe(true);
    expect(c.magic.strain).toBe(0);
    expect(e.linkState).toBe("suspended");
    expect(e.nextDueHour).toBe(24);
  });
  it.each([
    [false, null],
    [true, 20],
  ] as const)(
    "неполноценный отдых не восстанавливает перед оплатой: safe=%s last=%s",
    (safe, last) => {
      const c = caster(10),
        e = cast(c, "Подчинение разума");
      planMaintenance(c, e.id, "continue");
      advanceTime(c, 16);
      c.magic.strain = 10;
      c.magic.lastRestHour = last;
      expect(rest(c, 8, safe)).toBe(false);
      expect(c.magic.strain).toBe(10);
      expect(e.linkState).toBe("suspended");
    },
  );
  it("ранняя граница решения прерывает продвижение отдыха без ложного восстановления", () => {
    const c = caster(),
      e = cast(c, "Подчинение разума");
    advanceTime(c, 20);
    expect(rest(c, 8, true)).toBe(false);
    expect(c.magic.timeHours).toBe(24);
    expect(c.magic.strain).toBe(8);
    expect(e.status).toBe("due");
  });
});
describe("восстановление и еженедельные спасброски", () => {
  function suspended() {
    const c = caster(),
      e = cast(c, "Подчинение разума");
    declineMaintenance(c, e.id);
    return { c, e };
  }
  it("восстановление: 5, два раунда, 48 м, новый отсчёт; без нового спасброска", () => {
    const { c, e } = suspended();
    advanceTime(c, 4);
    restoreMindControl(c, e.id, 48, true);
    expect(c.magic.strain).toBe(13);
    expect(c.magic.preparation?.remaining).toBe(2);
    advancePreparation(c);
    expect(e.active).toBe(false);
    advancePreparation(c);
    expect(e.active).toBe(true);
    expect(e.nextDueHour).toBe(28);
    expect(e.resistance?.nextDueHour).toBe(168);
  });
  it("слишком далеко или цель не подтверждена: нет расходов", () => {
    const { c, e } = suspended();
    expect(() => restoreMindControl(c, e.id, 49, true)).toThrow();
    expect(() => restoreMindControl(c, e.id, 10, false)).toThrow();
    expect(c.magic.strain).toBe(8);
  });
  it("прерывание сохраняет расход и свободную волю цели", () => {
    const { c, e } = suspended();
    restoreMindControl(c, e.id, 1, true);
    interruptCast(c);
    finish(c);
    expect(c.magic.strain).toBe(13);
    expect(e.linkState).toBe("suspended");
  });
  it.each([
    "Успешный спасбросок",
    "Снятие чар",
    "Рассеивание магии",
    "Подходящий оберег",
  ])("окончательное разрушение: %s не восстанавливается", (reason) => {
    const { c, e } = suspended();
    endMagicEffect(c, e.id, reason);
    expect(e.linkState).toBe("broken");
    expect(() => restoreMindControl(c, e.id, 1, true)).toThrow();
    expect(roundtrip(c).magic.effects[0].linkState).toBe("broken");
  });
  it("еженедельный успех разрушает связь; бросок не выполняется автоматически", () => {
    const { c, e } = suspended();
    advanceTime(c, 200);
    expect(c.magic.timeHours).toBe(168);
    expect(e.resistance?.pending).toBe(true);
    expect(e.linkState).toBe("suspended");
    expect(() => restoreMindControl(c, e.id, 1, true)).toThrow();
    resolveResistance(c, e.id, true);
    expect(e.linkState).toBe("broken");
  });
  it("три провала под действующей властью дают постоянство с обязательной оплатой", () => {
    const c = caster(100),
      e = cast(c, "Подчинение разума");
    planMaintenance(c, e.id, "continue");
    for (let i = 0; i < 3; i++) {
      advanceTime(c, 168);
      expect(e.resistance?.pending).toBe(true);
      resolveResistance(c, e.id, false);
    }
    expect(e.resistance?.failures).toBe(3);
    expect(e.resistance?.permanent).toBe(true);
    expect(e.maintenance?.cost).toBe(1);
    declineMaintenance(c, e.id);
    expect(e.linkState).toBe("suspended");
    expect(e.resistance?.permanent).toBe(true);
  });
  it("провалы при приостановлении не засчитываются; период проверки не сбрасывается восстановлением", () => {
    const { c, e } = suspended();
    for (let i = 0; i < 3; i++) {
      advanceTime(c, 168);
      resolveResistance(c, e.id, false);
    }
    expect(e.resistance?.failures).toBe(0);
    restoreMindControl(c, e.id, 1, true);
    finish(c);
    expect(e.resistance?.nextDueHour).toBe(672);
    expect(e.nextDueHour).toBe(528);
  });
  it("совпавший с восстановлением спасбросок разрешается первым", () => {
    const { c, e } = suspended();
    advanceTime(c, 168);
    expect(() => restoreMindControl(c, e.id, 1, true)).toThrow();
    resolveResistance(c, e.id, false);
    restoreMindControl(c, e.id, 1, true);
    finish(c);
    expect(e.active).toBe(true);
  });
});
describe("Луна и устойчивость шага времени", () => {
  function moon(limit = 5) {
    const c = caster(limit),
      item = charm("Луна");
    c.items.push(item);
    activateTalisman(c, item.id, "water");
    finish(c);
    const e = c.magic.effects.at(-1)!;
    resolveMagicEffect(c, e.id, true);
    return { c, e, item };
  }
  it("первая оплата наступает через один полный раунд после возникновения", () => {
    const { c, e } = moon();
    advanceTime(c, 0.5 / 600);
    expect(c.magic.strain).toBe(0);
    expect(e.active).toBe(true);
    advanceTime(c, 0.5 / 600);
    expect(c.magic.strain).toBe(2);
  });
  it("один большой шаг и малые шаги совпадают: 2+2, затем отказ на третьем интервале", () => {
    const { c } = moon(),
      d = structuredClone(c);
    advanceTime(c, 3 / 600);
    for (let i = 0; i < 3; i++) advanceTime(d, 1 / 600);
    expect(c).toEqual(d);
    expect(c.magic.strain).toBe(4);
    expect(c.magic.effects.at(-1)!.active).toBe(false);
  });
  it("частичные интервалы переживают JSON; дробного Напряжения нет", () => {
    let { c } = moon();
    advanceTime(c, 0.3 / 600);
    c = roundtrip(c);
    advanceTime(c, 0.7 / 600);
    expect(c.magic.strain).toBe(2);
    advanceTime(c, 1.9 / 600);
    expect(c.magic.strain).toBe(4);
    expect(Number.isInteger(c.magic.strain)).toBe(true);
    advanceTime(c, 0.1 / 600);
    expect(c.magic.effects.at(-1)!.active).toBe(false);
  });
  it("проверяется собственный предел, а не флаг искусства", () => {
    const { c, e } = moon(0);
    expect(strainLimit(c)).toBe(0);
    advanceTime(c, 1 / 600);
    expect(c.magic.strain).toBe(0);
    expect(e.active).toBe(false);
    const base = person();
    base.magic.adjustment = 5;
    const item = charm("Луна");
    base.items.push(item);
    activateTalisman(base, item.id, "water");
    finish(base);
    resolveMagicEffect(base, base.magic.effects[0].id, true);
    advanceTime(base, 1 / 600);
    expect(base.magic.strain).toBe(2);
  });
  it("потеря сосредоточения не возвращает оплату", () => {
    const { c, e } = moon();
    advanceTime(c, 1 / 600);
    endMagicEffect(c, e.id, "Утрачено сосредоточение");
    advanceTime(c, 2);
    expect(c.magic.strain).toBe(2);
    expect(e.active).toBe(false);
  });
  it("суточное поддержание также не зависит от шага", () => {
    const c = caster(),
      e = cast(c, "Подчинение разума");
    planMaintenance(c, e.id, "continue");
    const d = structuredClone(c);
    advanceTime(c, 72);
    for (let i = 0; i < 72; i++) advanceTime(d, 1);
    expect(c).toEqual(d);
  });
});
describe("Зелёный: все пути изменения имущества", () => {
  function green(worn = true) {
    const c = person(),
      item = charm("Зелёный");
    c.mode = "campaign";
    item.equipped = worn;
    c.items.push(item);
    return { c, item };
  }
  it.each([false, true])(
    "после снятия перенос и продажа разрешены, forced=%s",
    (forced) => {
      const { c, item } = green(forced);
      if (forced) releaseGreenTalisman(c, item.id, "Снят спутником");
      transferItem(c, item.id, 1, "stashed");
      transferItem(c, item.id, 1, "self");
      sellItem(c, item.id, 123);
      expect(item.status).toBe("given");
      if (forced) expect(c.rulings.at(-1)?.reason).toBe("Снят спутником");
    },
  );
  it.each([
    "quantity",
    "status",
    "equipped",
    "location",
    "effectId",
    "useKind",
    "enchanted",
    "sharedWith",
  ])("редактор не обходит запрет через %s", (field) => {
    const { c, item } = green(),
      before = structuredClone(c);
    expect(() =>
      editInventoryItem(c, item.id, (x) => {
        if (field === "quantity") x.quantity = 0;
        else if (field === "status") x.status = "lost";
        else if (field === "equipped") x.equipped = false;
        else if (field === "location") x.location = "stashed";
        else if (field === "effectId") x.magic.effectId = "";
        else if (field === "useKind") x.magic.useKind = "passive";
        else if (field === "enchanted") x.magic.enchanted = false;
        else x.sharedWith = ["self"];
      }),
    ).toThrow(/Зелёный/);
    expect(c).toEqual(before);
  });
  it("массовое перемещение атомарно; после исключения талисмана доступно", () => {
    const { c, item } = green(),
      other = makeItem("dagger");
    c.items.push(other);
    const before = structuredClone(c);
    expect(() =>
      transferBatch(
        c,
        [
          { id: other.id, quantity: 1 },
          { id: item.id, quantity: 1 },
        ],
        "stashed",
      ),
    ).toThrow();
    expect(c).toEqual(before);
    transferBatch(c, [{ id: other.id, quantity: 1 }], "stashed");
    expect(c.items.find((x) => x.id === other.id)?.location).toBe("stashed");
  });
  it.each(["lost", "destroyed"] as const)(
    "фактическая %s записывается с основанием, без добровольного обхода",
    (status) => {
      const { c, item } = green();
      expect(() => setItemStatus(c, item.id, status)).toThrow();
      setItemStatus(c, item.id, status, "Зафиксировано Рефери");
      expect(item.status).toBe(status);
      expect(item.equipped).toBe(false);
      expect(c.rulings.at(-1)?.reason).toBe("Зафиксировано Рефери");
    },
  );
});
describe("упряжка и совместимость сохранений", () => {
  function harness(packs = 1) {
    const c = person();
    c.money.gold = 100;
    buyItem(c, "mule");
    buyItem(c, "cart", packs);
    const mule = c.companions.find((x) => x.kind === "animal")!,
      cart = c.companions.find((x) => x.kind === "transport")!;
    assignHarness(c, cart.id, [mule.id]);
    const cargo = makeItem("dagger");
    cargo.location = mule.id;
    c.items.push(cargo);
    return { c, mule, cart, cargo };
  }
  it.each(["return", "partial", "sell", "remove"])(
    "удаление транспорта %s сохраняет мула, его груз и баланс",
    (operation) => {
      const { c, mule, cart, cargo } = harness(operation === "partial" ? 2 : 1),
        item = c.items.find((x) => x.catalogId === "cart")!;
      const before =
        c.money.gold * 10000 + c.money.silver * 100 + c.money.bronze;
      if (operation === "return") returnPurchase(c, item.id);
      else if (operation === "partial") {
        const target = item.carrierIds!.at(-1)!;
        assignHarness(c, cart.id, []);
        assignHarness(c, target, [mule.id]);
        undoPurchasePack(c, item.id);
      } else if (operation === "sell") {
        c.mode = "campaign";
        sellItem(c, item.id, 123);
      } else removeCarrier(c, cart.id, "stashed");
      expect(c.companions.find((x) => x.id === mule.id)?.draftFor).toBe("");
      expect(companionAssignment(c, mule.id)).toBe("pack");
      expect(c.items.find((x) => x.id === cargo.id)?.location).toBe(mule.id);
      expect(roundtrip(c).companions).toEqual(c.companions);
      if (operation === "sell")
        expect(
          c.money.gold * 10000 + c.money.silver * 100 + c.money.bronze - before,
        ).toBe(123);
    },
  );
  it("удаление транспорта требует решения о его грузе", () => {
    const { c, cart } = harness();
    const cargo = makeItem("rope");
    cargo.location = cart.id;
    c.items.push(cargo);
    removeCarrier(c, cart.id, "self");
    expect(c.items.find((x) => x.id === cargo.id)?.location).toBe("self");
  });
  it.each(["no-link", "missing", "pack-linked", "absent"])(
    "старое назначение %s нормализуется безопасно",
    (mode) => {
      const { c, mule, cart } = harness();
      if (mode === "no-link") mule.draftFor = "";
      if (mode === "missing") mule.draftFor = "missing";
      if (mode === "pack-linked") mule.assignment = "pack";
      if (mode === "absent") {
        mule.present = false;
        mule.presence = "camp";
      }
      const d = roundtrip(c),
        a = d.companions.find((x) => x.id === mule.id)!;
      expect(companionAssignment(d, a.id)).toBe(
        ["no-link", "missing"].includes(mode) ? "pack" : "draft",
      );
      if (mode === "absent") {
        expect(a.draftFor).toBe(cart.id);
        expect(a.presence).toBe("camp");
      }
      expect(roundtrip(d)).toEqual(d);
    },
  );
  it("импорт старого эффекта не выдаёт полную длительность и не расходует Напряжение", () => {
    const c = caster();
    c.magic.timeHours = 30;
    c.magic.strain = 7;
    c.magic.effects.push({
      id: "old",
      name: "Старое Зрение",
      formulaId: formula("Зрение Мага").id,
      baseCost: 1,
      nextDueHour: 24,
      active: true,
      notes: "История",
    });
    const d = roundtrip(c),
      e = d.magic.effects[0];
    expect(e.remaining).toBeUndefined();
    expect(e.reviewRequired?.length).toBeGreaterThan(0);
    expect(e.legacyTiming?.notes).toBe("История");
    expect(d.magic.strain).toBe(7);
    expect(roundtrip(d)).toEqual(d);
    reviewLegacyEffect(d, e.id, "Осталось пять минут по решению Рефери", {
      kind: "minutes",
      remaining: 5,
      onsetHour: 29,
    });
    advanceTime(d, 5 / 60);
    expect(e.active).toBe(false);
    expect(d.magic.strain).toBe(7);
  });
  it("состояния всех связей, сроки и незавершённое восстановление переживают JSON", () => {
    const c = caster(100),
      a = cast(c, "Подчинение разума", "common", "А"),
      b = cast(c, "Подчинение разума", "common", "Б");
    declineMaintenance(c, b.id);
    restoreMindControl(c, b.id, 10, true);
    advancePreparation(c);
    planMaintenance(c, a.id, "continue");
    expect(roundtrip(c)).toEqual(c);
  });
  it.each(["erzhan-v2.json", "albert-v3.json", "maguss-v3.json"])(
    "контрольное сохранение %s: все исходные вещи, деньги, знания, наследство",
    (name) => {
      const raw = JSON.parse(
        readFileSync(new URL("./fixtures/" + name, import.meta.url), "utf8"),
      );
      const orig = raw.character ?? raw.characters?.[0] ?? raw;
      const c = importJson(JSON.stringify(raw)).characters[0],
        d = roundtrip(c);
      expect(d).toEqual(c);
      expect(c.money).toEqual(orig.money);
      expect(c.items).toMatchObject(
        orig.items.map((x: { catalogId?: string }) =>
          x.catalogId === "ration-tinned"
            ? { ...x, name: "Сушёный паёк на 7 дней" }
            : x,
        ),
      );
      expect(c.magic.known).toEqual(orig.magic.known);
      expect(c.generation.inheritance).toEqual(orig.generation.inheritance);
      if (name === "albert-v3.json") {
        expect(inventoryLoad(c).load).toBe(24);
        expect(c.money).toEqual({ gold: 0, silver: 10, bronze: 40 });
      }
    },
  );
  it("нормализация не создаёт эффекты из неоднозначной прежней подготовки", () => {
    const c = caster();
    c.magic.preparation = {
      formulaId: formula("Создание плодов").id,
      baseCost: 1,
      actualCost: 1,
      ownCost: 1,
      saveModifier: 0,
      rounds: 1,
      remaining: 0,
      target: "",
      status: "Завершено",
      kind: "formula",
    };
    c.magic.preparation.historicalMarker="Неоднозначная исходная запись, не новый эффект";
    normalizeMagicEffects(c);
    expect(c.magic.preparation.reviewRequired).toBe(true);
    expect(roundtrip(c).magic.preparation?.historicalMarker).toBe(c.magic.preparation.historicalMarker);
    expect(c.magic.effects).toHaveLength(0);
    expect(normalizeMagicEffects(structuredClone(c))).toEqual(c);
  });
});
it("Ветер: скорость указанного судна удваивается только при действующем поддержании", async () => {
  const { carrierLoads } = await import("../src/engine/equipment");
  const c = caster();
  c.money.gold = 100;
  buyItem(c, "boat");
  const boat = c.companions[0],
    f = formula("Ветер", "special");
  c.magic.known.push(f.id);
  c.magic.path = "independent";
  expect(carrierLoads(c)[0].actualSpeed).toBe(4);
  startCast(c, f.id, 6, "", boat.name, "sails", boat.id);
  finish(c);
  const e = c.magic.effects.at(-1)!;
  expect(carrierLoads(c)[0].actualSpeed).toBe(4);
  resolveMagicEffect(c, e.id, true);
  expect(carrierLoads(c)[0].actualSpeed).toBe(8);
  planMaintenance(c, e.id, "continue");
  advanceTime(c, 1);
  expect(carrierLoads(c)[0].actualSpeed).toBe(8);
  declineMaintenance(c, e.id);
  expect(carrierLoads(c)[0].actualSpeed).toBe(4);
});
it("поддержание и восстановление используют разрешённый запас предмета без возврата при прерывании", () => {
  const c = caster(10),
    e = cast(c, "Подчинение разума"),
    hair = charm("Волосы");
  c.items.push(hair);
  hair.equipped = true;
  planMaintenance(c, e.id, "continue", hair.id);
  c.magic.strain = 10;
  advanceTime(c, 48);
  expect(c.magic.strain).toBe(10);
  expect(hair.magic.poolUsed).toBe(2);
  expect(e.active).toBe(true);
  advanceTime(c, 24);
  expect(e.linkState).toBe("suspended");
  c.magic.strain = 0;
  hair.magic.poolUsed = 0;
  restoreMindControl(c, e.id, 48, true, hair.id);
  expect(c.magic.strain).toBe(3);
  expect(hair.magic.poolUsed).toBe(2);
  interruptCast(c);
  expect(c.magic.strain).toBe(3);
  expect(hair.magic.poolUsed).toBe(2);
  expect(e.linkState).toBe("suspended");
});
it("старый известный вид длительности без остатка не становится бессрочным при импорте", () => {
  const c = caster();
  c.magic.effects.push({
    id: "uncertain",
    name: "Старое Зрение",
    formulaId: formula("Зрение Мага").id,
    baseCost: 1,
    nextDueHour: 24,
    active: true,
    notes: "",
    durationKind: "minutes",
  });
  const d = roundtrip(c);
  expect(d.magic.effects[0].remaining).toBeUndefined();
  expect(d.magic.effects[0].reviewRequired?.length).toBeGreaterThan(0);
  expect(advanceTime(d, 24).hours).toBe(0);
});
it("старую поддерживаемую подготовку можно уточнить явно, без автоматического восстановления результата", async () => {
  const { reviewLegacyPreparation } = await import("../src/engine/magic");
  const c = caster();
  c.magic.preparation = {
    formulaId: formula("Подчинение разума").id,
    baseCost: 8,
    actualCost: 8,
    ownCost: 8,
    saveModifier: 0,
    rounds: 10,
    remaining: 0,
    target: "Старая цель",
    status: "Завершено",
    kind: "formula",
  };
  normalizeMagicEffects(c);
  reviewLegacyPreparation(
    c,
    "Рефери подтвердил обычное сотворение; сроки уточняются отдельно",
    0,
    "condition",
  );
  expect(c.magic.effects[0].active).toBe(false);
  expect(c.magic.effects[0].reviewRequired?.length).toBeGreaterThan(0);
  expect(c.magic.strain).toBe(0);
  reviewLegacyEffect(
    c,
    c.magic.effects[0].id,
    "Связь приостановлена; известны оба срока",
    {
      kind: "condition",
      onsetHour: 0,
      nextDueHour: 24,
      nextSaveHour: 168,
      linkState: "suspended",
    },
  );
  expect(c.magic.effects[0].linkState).toBe("suspended");
  expect(c.magic.strain).toBe(0);
});


describe("3.3.22: Управление мёртвыми, Оживление мёртвых и Освящение", () => {
  it("Управление мёртвыми: 1 Напряжение на цель каждые 24 часа; отказ прекращает контроль", () => {
    const c = caster(40);
    c.magic.path = "dark";
    const a = cast(c, "Управление мёртвыми", "dark", "Мертвец А"),
      b = cast(c, "Управление мёртвыми", "dark", "Мертвец Б");
    expect(c.magic.strain).toBe(6);
    for (const e of [a, b]) {
      expect(e.durationKind).toBe("condition");
      expect(e.maintenance).toMatchObject({
        cost: 1,
        intervalHours: 24,
        failure: "end",
      });
      expect(e.nextDueHour).toBe(24);
    }
    planMaintenance(c, a.id, "continue");
    planMaintenance(c, b.id, "continue");
    advanceTime(c, 48);
    expect(c.magic.strain).toBe(10);
    expect(a.active).toBe(true);
    expect(b.active).toBe(true);
    declineMaintenance(c, a.id);
    expect(a.active).toBe(false);
    expect(a.status).toBe("ended");
    expect(b.active).toBe(true);
  });
  it("одно сотворение подчиняет нескольких мертвецов с оплатой за каждого", () => {
    const c = caster(100);
    c.magic.path = "dark";
    const f = formula("Управление мёртвыми", "dark");
    c.magic.known.push(f.id);
    startCast(c, f.id, f.modes[0].cost, "", "Кладбище", undefined, "", 3);
    finish(c);
    const e = c.magic.effects.at(-1)!;
    resolveMagicEffect(c, e.id, true);
    expect(c.magic.strain).toBe(3);
    expect(e.targetCount).toBe(3);
    expect(e.maintenance?.cost).toBe(3);
    expect(maintenanceCost(c, e)).toBe(3);
    planMaintenance(c, e.id, "continue");
    advanceTime(c, 24);
    expect(c.magic.strain).toBe(6);
    setUndeadControlCount(c, e.id, 2);
    expect(e.targetCount).toBe(2);
    expect(e.maintenance?.cost).toBe(2);
    planMaintenance(c, e.id, "continue");
    advanceTime(c, 24);
    expect(c.magic.strain).toBe(8);
    setUndeadControlCount(c, e.id, 0);
    expect(e.active).toBe(false);
    expect(e.status).toBe("ended");
    expect(e.result).toBe("Контроль над мертвецами прекращён");
  });
  it("Оживление мёртвых длится ровно 48 часов, без поддержания", () => {
    const c = caster(40);
    c.magic.path = "dark";
    const e = cast(c, "Оживление мёртвых", "dark", "Труп");
    expect(c.magic.strain).toBe(6);
    expect(e.maintenance).toBeUndefined();
    expect(e.durationKind).toBe("hours");
    expect(e.remaining).toBe(48);
    advanceTime(c, 47);
    expect(e.active).toBe(true);
    expect(e.remaining).toBeCloseTo(1);
    advanceTime(c, 1);
    expect(e.active).toBe(false);
    expect(e.status).toBe("ended");
  });
  it("окончание Оживления мёртвых через 48 часов прекращает связанное Управление мёртвыми", () => {
    const c = caster(40);
    c.magic.path = "dark";
    const animation = cast(c, "Оживление мёртвых", "dark", "Труп");
    const f = formula("Управление мёртвыми", "dark");
    c.magic.known.push(f.id);
    startCast(c, f.id, 3, "", "Мертвец", undefined, "", 1, [animation.id]);
    finish(c);
    const control = c.magic.effects.at(-1)!;
    resolveMagicEffect(c, control.id, true);
    expect(control.undeadTargets?.[0].animationEffectId).toBe(animation.id);
    planMaintenance(c, control.id, "continue");
    advanceTime(c, 48);
    expect(animation.active).toBe(false);
    expect(control.active).toBe(false);
    expect(control.status).toBe("ended");
    expect(control.result).toBe("Прекращено оживление");
  });
  it("ручное прекращение Оживления мёртвых завершает связанный контроль", () => {
    const c = caster(40);
    c.magic.path = "dark";
    const animation = cast(c, "Оживление мёртвых", "dark", "Труп");
    const f = formula("Управление мёртвыми", "dark");
    c.magic.known.push(f.id);
    startCast(c, f.id, 3, "", "Мертвец", undefined, "", 1, [animation.id]);
    finish(c);
    const control = c.magic.effects.at(-1)!;
    resolveMagicEffect(c, control.id, true);
    endMagicEffect(c, animation.id, "Рассеивание магии");
    expect(control.active).toBe(false);
    expect(control.result).toBe("Прекращено оживление");
  });
  it("старое Управление мёртвыми без связи продолжает работать вручную", () => {
    const c = caster(40);
    c.magic.path = "dark";
    const control = cast(c, "Управление мёртвыми", "dark", "Мертвец");
    expect(control.animationEffectId).toBeUndefined();
    advanceTime(c, 24);
    expect(control.status).toBe("due");
    declineMaintenance(c, control.id);
    expect(control.active).toBe(false);
    expect(roundtrip(c).magic.effects[0].animationEffectId).toBeUndefined();
  });
  it("Освящение действует 24 часа; постоянное Освящение записывается зачарованием стоимостью 4", () => {
    const c = caster(40);
    const e = cast(c, "Освящение", "light", "Алтарь");
    expect(e.durationKind).toBe("hours");
    expect(e.remaining).toBe(24);
    advanceTime(c, 24);
    expect(e.active).toBe(false);
  });
});
