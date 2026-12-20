import { catalogs } from "../data";
import {
  magicProperties,
  newId,
  type Character,
  type Item,
} from "../model/character";
import {
  ageDetermined,
  ageLossAllocationValid,
  die,
  roll2d6,
  sum,
  type Random,
} from "./core";
import { makeItem } from "./equipment/items";

export function inheritanceSeven(age: number): number | null {
  const thresholds: Record<number, number> = {
    40: 0,
    42: 0,
    44: 1,
    46: 2,
    48: 2,
    50: 3,
    52: 4,
    54: 4,
    56: 5,
    58: 6,
    60: 6,
  };
  return thresholds[age] ?? null;
}
type Log = (label: string, dice: number[]) => void;
function diceLog(random: Random, log: Log) {
  return {
    d: (label: string) => {
      const n = die(random);
      log(label, [n]);
      return n;
    },
    two: (label: string) => {
      const dice = roll2d6(random);
      log(label, dice);
      return sum(dice);
    },
    three: (label: string) => {
      const n = die(random);
      log(label + " (к3 через к6)", [n]);
      return Math.ceil(n / 2);
    },
  };
}
const gifts = [
  "Несокрушимый",
  "Свет",
  "Молния",
  "Невидимость",
  "Путник",
  "Пронзание камня",
  "Расщепление стрел",
  "Меч смерти",
  "Меч заклинаний",
  "Спаситель жизни",
  "Рассеиватель магии",
  "Воскрешение мёртвых",
  "Рассекатель душ",
];
export function generateSword(
  _c: Character,
  random: Random = Math.random,
  log: Log = () => {},
  forceSpell = false,
): Item {
  const dice = diceLog(random, log),
    bonus = dice.d("Боевая прибавка меча");
  let B = bonus <= 3 ? 0 : bonus <= 5 ? 1 : 2;
  if (bonus === 6 && dice.d("Дополнительная проверка Б +3") === 6) B = 3;
  const ir = dice.two("Интеллект меча"),
    intelligence =
      ir <= 7 ? 1 : ir <= 9 ? 2 : ir === 10 ? 3 : ir === 11 ? 4 : 5;
  const material = dice.d("Металл меча") <= 2 ? "Цветной металл" : "Сталь";
  let giftIndex = forceSpell ? 8 : -1;
  if (!forceSpell && dice.d("Наличие дара") >= 4) {
    const r = dice.two("Дар меча");
    giftIndex =
      r <= 8
        ? r - 2
        : r === 9
          ? dice.d("Дар при результате 9") <= 3
            ? 7
            : 8
          : r === 10
            ? dice.d("Дар при результате 10") <= 3
              ? 9
              : 10
            : r === 11
              ? 11
              : 12;
  }
  const gift = giftIndex >= 0 ? gifts[giftIndex] : "";
  const affiliation = ["Меч смерти", "Рассекатель душ"].includes(gift)
    ? "Тьма"
    : gift === "Воскрешение мёртвых"
      ? "Свет"
      : gift === "Несокрушимый"
        ? "Нейтральная"
        : ["Свет", "Нейтральная", "Тьма"][
            dice.three("Принадлежность меча") - 1
          ];
  let banRoll = 0;
  for (let attempt = 0; attempt < 100; attempt++) {
    banRoll = dice.two("Запрет меча") + (gift ? 2 : 0);
    if (banRoll !== 9 || B !== 0) break;
    if (attempt === 99)
      throw new Error(
        "Не удалось определить совместимый запрет меча; проверьте источник бросков.",
      );
  }
  const ban =
    banRoll <= 6
      ? "Нет"
      : banRoll <= 8
        ? "Не выходит из ножен против приверженцев своей стороны"
        : banRoll === 9
          ? "При попытке ударить союзника, друга или приверженца своей стороны Б обращается против владельца до конца владения"
          : banRoll === 10
            ? dice.d("Запрет: драконы или фэйри") % 2
              ? "Не ранит драконов"
              : "Не ранит фэйри"
            : banRoll === 11
              ? dice.d("Запрет Б по принадлежности") <= 3
                ? "Б только против Света"
                : "Б только против Тьмы"
              : "Б только против разумных существ";
  const item: Item = {
    id: newId(),
    catalogId: "custom",
    custom: {
      id: "family-sword",
      name: forceSpell ? "Меч заклинаний" : "Семейный меч",
      category: "weapon",
      priceBronze: null,
      packSize: 1,
      load: 1,
      loadGroup: "",
      line: 6689,
      body: "Конкретный вид клинка и хват определите с Рефери. Семейный меч признаёт наследника.",
      grade: 1,
      training: "sword",
    },
    name: forceSpell ? "Меч заклинаний" : "Семейный меч",
    quantity: 1,
    location: "self",
    equipped: false,
    primary: false,
    hands: "one",
    status: "owned",
    paidBronze: 0,
    purchasePacks: 0,
    full: false,
    loadOverride: null,
    magic: magicProperties(),
    notes: "Уточните имя, цель, прежнего владельца и профиль клинка.",
    sharedWith: [],
  };
  item.magic = {
    ...item.magic,
    enchanted: true,
    B,
    intelligence,
    material,
    gift,
    giftPower: giftIndex + 1,
    affiliation,
    ban,
    profilePending: true,
    will:
      B * intelligence +
      (giftIndex + 1) +
      (affiliation === "Тьма" ? 5 : affiliation === "Свет" ? -10 : 0),
    poolKind: gift === "Меч заклинаний" ? "half" : "none",
    save: 0, // Spell-sword protection is derived from the current holder, never stored.
    notes: catalogs.inheritanceSwordBody,
  };
  return item;
}
export function generateArmor(
  random: Random = Math.random,
  log: Log = () => {},
): Item {
  const dice = diceLog(random, log),
    r = dice.d("Вид семейного доспеха"),
    type =
      r <= 2
        ? "shield"
        : r <= 4
          ? "armor-medium"
          : r === 5
            ? "armor-heavy"
            : "armor-plate";
  const roll =
    dice.two("Магическая защита доспеха") +
    (r <= 2 ? -2 : r <= 4 ? -1 : r === 5 ? 0 : 1);
  const item = makeItem(type);
  item.magic.enchanted = true;
  item.magic.M = roll <= 7 ? 0 : roll <= 9 ? 1 : roll <= 11 ? 2 : 3;
  item.name = "Зачарованный " + item.name.toLocaleLowerCase("ru");
  return item;
}
export function generateTrinket(
  category: "amulet" | "talisman",
  random: Random = Math.random,
  log: Log = () => {},
): Item {
  const dice = diceLog(random, log),
    row = dice.three(category + ": строка"),
    column = dice.d(category + ": столбец");
  const names =
    category === "amulet"
      ? [
          "Распятие",
          "Мандрагора",
          "Жёлудь",
          "Пепел",
          "Колокольчики",
          "Кошка",
          "Ворон",
          "Чеснок",
          "Соль",
          "Кровь",
          "Волосы",
          "Красный коралл",
          "Бурый коралл",
          "Агат",
          "Жабий камень",
          "Воздух",
          "Лотос",
          "Топаз",
        ]
      : [
          "Жемчужина",
          "Ящерица",
          "Красный",
          "Зелёный",
          "Петух",
          "Железо",
          "Луна",
          "Кристалл",
          "Алмаз",
          "Аметист",
          "Синий",
          "Жёлтый",
          "Кабан",
          "Бык",
          "Свинец",
          "Изумруд",
          "Турмалин",
          "Змеевик",
        ];
  let name = names[(row - 1) * 6 + column - 1];
  if (
    ["Лотос", "Топаз"].includes(name) &&
    dice.d("Проверка редкого амулета") !== 1
  )
    name = name === "Лотос" ? "Распятие" : "Чеснок";
  const definition = catalogs.magicItems.find(
    (x) => x.category === category && x.name === name,
  )!;
  const item: Item = {
    id: newId(),
    catalogId: "custom",
    custom: {
      id: definition.id,
      name,
      category,
      priceBronze: null,
      packSize: 1,
      load: null,
      loadGroup: "",
      line: definition.line,
      body: definition.body,
    },
    name,
    quantity: 1,
    location: "self",
    equipped: false,
    primary: false,
    hands: "one",
    status: "owned",
    paidBronze: 0,
    purchasePacks: 0,
    full: false,
    loadOverride: null,
    magic: magicProperties(),
    notes: "",
    sharedWith: [],
  };
  item.magic.enchanted = true;
  item.magic.effectId = name;
  item.magic.notes = definition.body;
  item.magic.useKind = category === "talisman" ? "talisman" : "passive";
  if (name === "Жёлудь") {
    item.magic.defense = 1;
    item.magic.save = 1;
    item.magic.grantsDefense = true;
  }
  if (["Жабий камень", "Воздух", "Колокольчики"].includes(name))
    item.magic.save = 1;
  if (name === "Волосы") item.magic.poolKind = "fifth";
  if (name === "Лотос") item.magic.poolKind = "lotus";
  if (name === "Жемчужина") item.magic.poolKind = "tenth";
  if (name === "Кровь") {
    item.magic.notes +=
      "\nЖивотное: " +
      ["волк", "медведь", "кабан", "олень", "рысь", "ворон"][
        dice.d("Животное амулета Кровь") - 1
      ] +
      ".";
  }
  item.notes =
    "Нагрузка небольшого оберега в таблице не указана: согласуйте её с Рефери и при необходимости укажите Нагрузку всей строки.";
  item.custom!.load = null;
  return item;
}
export function rollInheritance(c: Character, random: Random = Math.random) {
  if (!c.generation.doubled)
    throw new Error(
      "Право на проверку наследства даёт однократное удвоение возраста при создании.",
    );
  const beforeItems = new Set(c.items.map((x) => x.id));
  const record = c.generation.inheritance;
  if (record.checked) throw new Error("Проверка наследства уже проведена.");
  if (!ageDetermined(c))
    throw new Error("Сначала определите возраст персонажа.");
  if (!ageLossAllocationValid(c))
    throw new Error("Сначала корректно распределите возрастные потери.");
  record.checked = true;
  record.age = c.age;
  const log: Log = (label, dice) => record.rolls.push({ label, dice });
  const dice = diceLog(random, log),
    check = dice.two("Основная проверка наследства");
  let received = check >= 8;
  if (check === 7) {
    const threshold = inheritanceSeven(c.age);
    if (threshold === null) {
      record.pending =
        "Возраст отсутствует в таблице пограничного результата 7. Требуется решение Рефери.";
      return;
    }
    received =
      threshold === 6 ||
      (threshold > 0 &&
        dice.d("Пограничный результат по возрасту") <= threshold);
  }
  record.received = received;
  if (!received) return;
  const category = dice.two("Категория наследства");
  record.category = category;
  if (category <= 4) {
    c.items.push(generateSword(c, random, log));
    if (category >= 3) {
      c.items.push(generateArmor(random, log));
      c.money.silver += 50;
    }
  } else if (category <= 9) {
    c.money.silver += 20 * dice.d("Серебро наследства");
    if (dice.d("Дополнительный амулет") === 1)
      c.items.push(generateTrinket("amulet", random, log));
  } else {
    c.items.push(
      generateTrinket("amulet", random, log),
      generateTrinket("talisman", random, log),
    );
    if (category <= 11) c.money.silver += 10 * dice.d("Серебро наследства");
    else if (dice.three("Дополнительное наследство") === 1) {
      c.items.push(generateSword(c, random, log, true));
    } else c.money.silver += 10 * dice.d("Серебро наследства");
  }
  record.itemIds = c.items
    .filter((x) => !beforeItems.has(x.id))
    .map((x) => x.id);
}

function rollTotal(c: Character, label: string): number | null {
  const roll = c.generation.inheritance.rolls.find((x) => x.label === label);
  if (!roll || !roll.dice.length) return null;
  return roll.dice.reduce((a, b) => a + b, 0);
}

function additionalInheritanceIsOne(c: Character) {
  const roll = c.generation.inheritance.rolls.find((x) =>
    x.label.startsWith("Дополнительное наследство"),
  );
  if (!roll || !roll.dice.length) return false;
  const die = roll.dice[0];
  const k3 = roll.label.includes("к3 через к6") ? Math.ceil(die / 2) : die;
  return k3 === 1;
}

/** Items actually received with the inheritance, linked only by saved ids. */
export function inheritanceItems(c: Character): Item[] {
  const record = c.generation.inheritance;
  if (!record.received) return [];
  const seen = new Set<string>();
  const result: Item[] = [];
  for (const id of record.itemIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const item = c.items.find((x) => x.id === id);
    if (item) result.push(item);
  }
  return result;
}

/**
 * Item count implied by the stored category and legacy rolls. Used only to
 * report that an old record expects items whose links were lost.
 */
export function inheritanceExpectedItemCount(c: Character): number {
  const record = c.generation.inheritance;
  if (!record.received || record.category === null) return 0;
  if (record.category <= 2) return 1;
  if (record.category <= 4) return 2;
  if (record.category <= 9)
    return rollTotal(c, "Дополнительный амулет") === 1 ? 1 : 0;
  if (record.category <= 11) return 2;
  if (record.category === 12)
    return 2 + (additionalInheritanceIsOne(c) ? 1 : 0);
  return 0;
}

export function inheritanceItemsMissing(c: Character) {
  return (
    c.generation.inheritance.received &&
    inheritanceItems(c).length < inheritanceExpectedItemCount(c)
  );
}

export function inheritanceMoney(c: Character) {
  const record = c.generation.inheritance;
  if (!record.received) return 0;
  if (record.category === 3 || record.category === 4) return 5000;
  const roll = record.rolls.find((x) => x.label === "Серебро наследства");
  return roll ? sum(roll.dice) * (record.category! <= 9 ? 20 : 10) * 100 : 0;
}

/** Inheritance bronze is shown as whole silver pieces; the wallet format stays unchanged. */
export function formatInheritanceSilver(bronze: number) {
  return `${bronze / 100} сер.`;
}

export function inheritanceProbability(age: number) {
  const threshold = inheritanceSeven(age);
  return threshold === null ? null : (15 + threshold) / 36;
}
