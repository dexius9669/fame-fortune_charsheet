/**
 * Русская морфология для количественных подписей интерфейса.
 * Игровые значения не меняются: меняется только форма слова.
 */
export function plural(
  n: number,
  one: string,
  few: string,
  many: string,
  fraction = few,
): string {
  const value = Math.abs(n);
  if (!Number.isInteger(value)) return fraction;
  const tail100 = value % 100;
  const tail10 = value % 10;
  if (tail100 >= 11 && tail100 <= 14) return many;
  if (tail10 === 1) return one;
  if (tail10 >= 2 && tail10 <= 4) return few;
  return many;
}

export function count(
  n: number,
  one: string,
  few: string,
  many: string,
  fraction = few,
): string {
  return `${numberText(n)} ${plural(n, one, few, many, fraction)}`;
}

export const ageText = (n: number) => count(n, "год", "года", "лет");
export const woundText = (n: number) =>
  count(n, "ранение", "ранения", "ранений");
export const itemText = (n: number) =>
  count(n, "предмет", "предмета", "предметов");
export const coinText = (n: number) => count(n, "монета", "монеты", "монет");
export function metalCoinText(n: number, metal: "gold" | "silver" | "bronze") {
  const forms = {
    gold: [
      "золотая монета",
      "золотые монеты",
      "золотых монет",
      "золотой монеты",
    ],
    silver: [
      "серебряная монета",
      "серебряные монеты",
      "серебряных монет",
      "серебряной монеты",
    ],
    bronze: [
      "бронзовая монета",
      "бронзовые монеты",
      "бронзовых монет",
      "бронзовой монеты",
    ],
  } as const;
  const [one, few, many, fraction] = forms[metal];
  return count(n, one, few, many, fraction);
}
export const dailyRationText = (n: number) =>
  count(
    n,
    "дневной рацион",
    "дневных рациона",
    "дневных рационов",
    "дневного рациона",
  );
export const dayText = (n: number) => count(n, "день", "дня", "дней");
export const roundText = (n: number) => count(n, "раунд", "раунда", "раундов");
export const hexText = (n: number) => count(n, "гекс", "гекса", "гексов");
export const arrowText = (n: number) => count(n, "стрела", "стрелы", "стрел");
export const boltText = (n: number) => count(n, "болт", "болта", "болтов");
export const torchText = (n: number) => count(n, "факел", "факела", "факелов");

/** Keep numeric values in state; only the decimal separator is localized. */
export const numberText = (n: number) => String(n).replace(".", ",");
export const monthText = (n: number) => count(n, "месяц", "месяца", "месяцев");
export const weekText = (n: number) => count(n, "неделя", "недели", "недель");
export const hourText = (n: number) => count(n, "час", "часа", "часов");
export const minuteText = (n: number) => count(n, "минута", "минуты", "минут");
export const waterskinText = (n: number) =>
  count(n, "бурдюк", "бурдюка", "бурдюков");
export const packText = (n: number) =>
  count(n, "комплект", "комплекта", "комплектов");
export const rationText = (n: number) =>
  count(n, "рацион", "рациона", "рационов");
export const programText = (n: number) =>
  count(n, "программа", "программы", "программ");
export const formulaText = (n: number) =>
  count(n, "формула", "формулы", "формул");
export const recordText = (n: number) =>
  count(n, "запись", "записи", "записей");
export const companionText = (n: number) =>
  count(n, "спутник", "спутника", "спутников");

export function supplyText(n: number, kind: string) {
  const format: Record<string, (n: number) => string> = {
    arrows: arrowText,
    bolts: boltText,
    torches: torchText,
    ration: rationText,
    "ration-tinned": rationText,
    waterskin: waterskinText,
    stones: (n) => count(n, "камень", "камня", "камней"),
    javelins: (n) => count(n, "дротик", "дротика", "дротиков"),
  };
  return (format[kind] ?? itemText)(n);
}

/** Existing study calendar: 360 days/year, 30 days/month, display to 0.001 day. */
export function formatDuration(days: number) {
  const value = Math.abs(days);
  const years = Math.floor(value / 360);
  const months = Math.floor((value - years * 360) / 30);
  const rest = Number((value - years * 360 - months * 30).toFixed(3));
  const text =
    [
      years ? ageText(years) : "",
      months ? monthText(months) : "",
      rest ? dayText(rest) : "",
    ]
      .filter(Boolean)
      .join(" ") || "0 дней";
  return days < 0 && value > 0 ? "-" + text : text;
}
