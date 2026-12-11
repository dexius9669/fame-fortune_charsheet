import { describe, expect, it } from "vitest";
import * as text from "../src/ui/text";
import { fmtDays } from "../src/engine/core";
import { person } from "./helpers";
import { exportCharacter } from "../src/storage";

// Expected form indices are explicit, independent of the implementation.
const cases = [
  [0, 2],
  [1, 0],
  [2, 1],
  [3, 1],
  [4, 1],
  [5, 2],
  [9, 2],
  [10, 2],
  [11, 2],
  [12, 2],
  [13, 2],
  [14, 2],
  [15, 2],
  [20, 2],
  [21, 0],
  [22, 1],
  [23, 1],
  [24, 1],
  [25, 2],
  [30, 2],
  [31, 0],
  [99, 2],
  [100, 2],
  [101, 0],
  [111, 2],
  [112, 2],
  [121, 0],
];
const units: [(n: number) => string, string, string, string][] = [
  [text.ageText, "год", "года", "лет"],
  [text.monthText, "месяц", "месяца", "месяцев"],
  [text.weekText, "неделя", "недели", "недель"],
  [text.dayText, "день", "дня", "дней"],
  [text.hourText, "час", "часа", "часов"],
  [text.minuteText, "минута", "минуты", "минут"],
  [text.roundText, "раунд", "раунда", "раундов"],
  [text.woundText, "ранение", "ранения", "ранений"],
  [text.itemText, "предмет", "предмета", "предметов"],
  [text.coinText, "монета", "монеты", "монет"],
  [text.arrowText, "стрела", "стрелы", "стрел"],
  [text.boltText, "болт", "болта", "болтов"],
  [text.torchText, "факел", "факела", "факелов"],
  [text.waterskinText, "бурдюк", "бурдюка", "бурдюков"],
  [text.packText, "комплект", "комплекта", "комплектов"],
  [text.rationText, "рацион", "рациона", "рационов"],
  [text.hexText, "гекс", "гекса", "гексов"],
  [text.programText, "программа", "программы", "программ"],
  [text.formulaText, "формула", "формулы", "формул"],
  [text.recordText, "запись", "записи", "записей"],
  [text.companionText, "спутник", "спутника", "спутников"],
];
describe.each(units)("POL-R06: %s (%s/%s/%s)", (format, ...forms) => {
  it.each(cases)("значение %s", (n, index) => {
    expect(format(n)).toBe(`${n} ${forms[index]}`);
    if (n) expect(format(-n)).toBe(`-${n} ${forms[index]}`);
  });
});
describe("POL-R06: составные сроки, дроби и контекст", () => {
  it.each([
    [0, "0 дней"],
    [1, "1 день"],
    [2, "2 дня"],
    [7, "7 дней"],
    [30, "1 месяц"],
    [60, "2 месяца"],
    [360, "1 год"],
    [720, "2 года"],
    [1080, "3 года"],
    [1800, "5 лет"],
    [3600, "10 лет"],
    [540, "1 год 6 месяцев"],
    [1140, "3 года 2 месяца"],
    [500, "1 год 4 месяца 20 дней"],
    [42, "1 месяц 12 дней"],
    [0.5, "0,5 дня"],
    [1.125, "1,125 дня"],
    [-500, "-1 год 4 месяца 20 дней"],
  ])("%s дней → %s", (days, expected) => {
    const result = fmtDays(days as number);
    expect(result).toBe(expected);
    expect(result.trim()).toBe(result);
    expect(result).not.toContain("  ");
  });
  it.each([0.5, 1.5, 2.5, -0.5, -1.5])("дробное ранение %s", (n) => {
    expect(text.woundText(n)).toBe(`${String(n).replace(".", ",")} ранения`);
  });
  it("обособленные подписи не требуют склонения составного срока", () => {
    expect(
      `Пройдено: ${fmtDays(180)}. Полный срок: ${fmtDays(1080)}. Осталось: ${fmtDays(900)}.`,
    ).toBe(
      "Пройдено: 6 месяцев. Полный срок: 3 года. Осталось: 2 года 6 месяцев.",
    );
  });
  it("форматирование не меняет значения и JSON", () => {
    const c = person();
    c.vitals.wounds = 1.5;
    c.magic.timeHours = 500.125;
    const before = JSON.parse(exportCharacter(c)).character;
    expect(text.woundText(c.vitals.wounds)).toBe("1,5 ранения");
    expect(fmtDays(c.magic.timeHours)).toBe("1 год 4 месяца 20,125 дня");
    expect(JSON.parse(exportCharacter(c)).character).toEqual(before);
  });
});

it.each([
  [1, "gold", "1 золотая монета"],
  [2, "silver", "2 серебряные монеты"],
  [11, "bronze", "11 бронзовых монет"],
] as const)("печатные физические монеты %s %s", (n, metal, expected) => {
  expect(text.metalCoinText(n, metal)).toBe(expected);
});
it("единицы припасов совпадают с фактическим содержимым", () => {
  expect(text.supplyText(1, "arrows")).toBe("1 стрела");
  expect(text.supplyText(21, "bolts")).toBe("21 болт");
  expect(text.supplyText(6, "torches")).toBe("6 факелов");
  expect(text.supplyText(7, "ration")).toBe("7 рационов");
  expect(text.dailyRationText(0.5)).toBe("0,5 дневного рациона");
  expect(text.metalCoinText(0.5, "gold")).toBe("0,5 золотой монеты");
});
