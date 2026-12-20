import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { person, trained } from "./helpers";
import { caster } from "./viii-1-helpers";
import { equip, makeItem } from "../src/engine/equipment";
import {
  makeNaturalMaterialItem,
  setNaturalMaterialActive,
} from "../src/engine/natural-materials";
import { Armament, WeaponActions } from "../src/ui/Armament";
import { Checks } from "../src/ui/Checks";
import type { Character, Item } from "../src/model/character";

const noop = { change: () => {}, notice: () => {} };
const armament = (c: Character) =>
  renderToStaticMarkup(createElement(Armament, { c, ...noop }));
const weaponRow = (c: Character, item: Item, held = false) =>
  renderToStaticMarkup(
    createElement(WeaponActions, { c, item, held, ...noop }),
  );
const checksHtml = (c: Character) =>
  renderToStaticMarkup(createElement(Checks, { c }));
/** Текст памятки без разметки: строки таблицы читаются как одна строка. */
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function archer() {
  const c = person();
  c.mode = "campaign";
  trained(c, "weapon:compositebow");
  const bow = makeItem("compositebow");
  bow.primary = true;
  c.items.push(bow);
  return { c, bow };
}

function patronCaster() {
  const c = caster();
  c.magic.animalPatron = {
    species: "Волк",
    active: true,
    activity: "",
    obligations: "",
    abilities: "",
    call: "",
    loss: "",
    notes: "",
    refereeException: "",
  };
  return c;
}

describe("аудит листа S04: строка оружия и дистанции", () => {
  it("S04: строка оружия показывает базовый БА без скрытого штрафа дистанции", () => {
    const { c, bow } = archer();
    expect(armament(c)).toContain('<td class="weapon-ba">+1</td>');
    c.combat.weaponRanges = { [bow.id]: "far" };
    const html = armament(c);
    expect(html).toContain('<td class="weapon-ba">+1</td>');
    expect(html).not.toContain('<td class="weapon-ba">-1</td>');
  });
  it("S04: сохранённая дистанция не расщепляет одинаковые луки на две строки", () => {
    const { c, bow } = archer();
    const twin = makeItem("compositebow");
    c.items.push(twin);
    c.combat.weaponRanges = { [bow.id]: "close", [twin.id]: "far" };
    const html = armament(c);
    expect(html.match(/class="weapon-row"/g)).toHaveLength(1);
    expect(html).toContain("×2");
  });
  it("S04: у лука сразу три значения с дистанциями в метрах", () => {
    const { c, bow } = archer();
    c.combat.weaponRanges = { [bow.id]: "far" };
    const html = weaponRow(c, bow, true);
    expect(html).toContain(
      '<span class="no-wrap" data-zone="close">Ближняя 50 м <b>+1</b></span>',
    );
    expect(html).toContain(
      '<span class="no-wrap" data-zone="medium">Средняя 100 м <b>0</b></span>',
    );
    expect(html).toContain(
      '<span class="no-wrap" data-zone="far">Предельная 200 м <b>-1</b></span>',
    );
    // Селектора дистанции больше нет: выбор обстоятельства броска убран.
    expect(html).not.toContain("Дистанция");
    expect(html).not.toContain("<select");
  });
  it("S04: хват, метание и свойство предмета остаются, обстоятельств атаки нет", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 7;
    const sword = makeItem("bastard");
    const dagger = makeItem("dagger");
    c.items.push(sword, dagger);
    const swordHtml = weaponRow(c, sword);
    expect(swordHtml).toContain("Хват оружия");
    const daggerHtml = weaponRow(c, dagger);
    expect(daggerHtml).toContain("Способ применения");
    expect(daggerHtml).not.toContain("Посвящение оружия");
    expect(daggerHtml).not.toContain("Доспех цели");
    expect(daggerHtml).not.toContain("Контекст атаки");
    expect(daggerHtml).not.toContain("Защита цели");
  });
  it("S04: свойство зачарованного оружия подписано без выбора противника", () => {
    const c = person();
    c.mode = "campaign";
    const sword = makeItem("shortsword");
    sword.magic.enchanted = true;
    sword.magic.B = 2;
    sword.magic.dedicationTarget = "Тролли";
    c.items.push(sword);
    const html = weaponRow(c, sword);
    expect(html).toContain("Годовой учёт прибавки Б");
    expect(html).toContain("Тролли");
    expect(html).not.toContain("Посвящение оружия");
  });
});

describe("аудит листа S07: Проверки без обстоятельств броска", () => {
  it("S07: одна строка на проверку со своим источником, списков и таблиц нет", () => {
    const html = checksHtml(patronCaster());
    for (const row of [
      "Уклонение",
      "Яды и болезни",
      "Против Чар",
      "Мораль",
      "Рассудок",
    ])
      expect(html).toContain(row);
    // Одна проверка — одна строка: прибавка и её источник рядом.
    expect(plain(html)).toContain("Против Чар +1 · Покровитель: Волк");
    expect(html.match(/Против Чар/g)).toHaveLength(1);
    expect(html.match(/Покровитель/g)).toHaveLength(1);
    expect(html).not.toContain("Против очарования и телепатии");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("Ситуативный спасбросок");
    expect(html).not.toContain("Источник воздействия");
    expect(html).not.toContain("Хуже не представить");
    expect(html).not.toContain("Формы Безумия");
    expect(html).not.toContain("Восстановление");
    expect(html).not.toContain("Ярость берсерка");
    expect(html.match(/<table/g)).toHaveLength(1);
  });
  it("S07: частная прибавка выводится со своим источником и не суммируется дважды", () => {
    const c = patronCaster();
    const pelt = makeNaturalMaterialItem("лисья-шкура", 1, true);
    c.items.push(pelt);
    setNaturalMaterialActive(c, pelt.id, true);
    const html = checksHtml(c);
    expect(html).toContain("Против очарования и телепатии +2 · Лисья шкура");
    expect(plain(html)).toContain("Против Чар +1 · Покровитель: Волк");
    expect(html.match(/Против Чар/g)).toHaveLength(1);
    expect(html.match(/Покровитель/g)).toHaveLength(1);
    expect(html.match(/Лисья шкура/g)).toHaveLength(2);
  });
  it("S07: невосприимчивость выводится строкой по своему условию", () => {
    const c = patronCaster();
    const turquoise = makeNaturalMaterialItem("бирюза", 1, true);
    c.items.push(turquoise);
    setNaturalMaterialActive(c, turquoise.id, true);
    const html = checksHtml(c);
    expect(html).toContain(
      "Против ненависти и злобы · Невосприимчивость · Бирюза",
    );
    expect(plain(html)).toContain("Против Чар +1 · Покровитель: Волк");
    expect(html.match(/Против Чар/g)).toHaveLength(1);
  });
  it("S07: без источника строка «Против Чар» остаётся числом", () => {
    const html = checksHtml(person());
    expect(html).toContain("<td>Против Чар</td><td>0</td>");
    expect(html).not.toContain("Особые защиты");
  });
  it("Мораль: пороги взяты из движка, а не выдуманы", () => {
    const html = plain(checksHtml(person()));
    expect(html).toContain(
      "2к6 плюс поправка; 4 и менее — паника: индивидуальные реакции по к6.",
    );
    expect(html).toContain(
      "2к6 плюс поправка: 8 и выше — рассудок сохранён; 7 и менее — временно теряет рассудок.",
    );
    // Прежняя ошибочная подсказка (7 и выше — активная оборона; 6 и менее — отряд сломлен) убрана.
    expect(html).not.toContain("активная оборона");
    expect(html).not.toContain("отряд сломлен");
  });
});
describe("аудит листа S04/S06: защита показывает только исключения комплекта", () => {
  function armored(catalogId: string) {
    const c = person();
    c.mode = "campaign";
    const armor = makeItem(catalogId);
    c.items.push(armor);
    equip(c, armor.id, true);
    return armament(c);
  }
  it("лёгкий доспех теряет БЗ против трёх видов атаки", () => {
    const html = armored("armor-light");
    expect(html).toContain("Против тяжёлого оружия: Лёгкий доспех не даёт БЗ.");
    expect(html).toContain("Против дальней атаки: Лёгкий доспех не даёт БЗ.");
    expect(html).toContain(
      "Против бронебойного выстрела вблизи: Лёгкий доспех не даёт БЗ.",
    );
  });
  it("средний доспех теряет БЗ только против бронебойного выстрела вблизи", () => {
    const html = armored("armor-medium");
    expect(html).toContain(
      "Против бронебойного выстрела вблизи: Средний доспех не даёт БЗ.",
    );
    expect(html).not.toContain("Против дальней атаки");
  });
  it("тяжёлый доспех сохраняет БЗ и список видов атаки не нужен", () => {
    const html = armored("armor-heavy");
    expect(html).toContain("Базовый БЗ +3");
    expect(html).not.toContain("defense-exceptions");
    expect(html).not.toContain("Контекст защиты");
  });
  it("баклер и доспех перечисляются одной строкой на вид атаки", () => {
    const c = person();
    c.mode = "campaign";
    const armor = makeItem("armor-light");
    const buckler = makeItem("buckler");
    c.items.push(armor, buckler);
    equip(c, armor.id, true);
    equip(c, buckler.id, true);
    const html = armament(c);
    expect(html).toContain(
      "Против дальней атаки: Лёгкий доспех, Баклер не дают БЗ.",
    );
    expect(html.match(/Против дальней атаки/g)).toHaveLength(1);
  });
});
