/**
 * Русская морфология для количественных подписей интерфейса.
 * Игровые значения не меняются: меняется только форма слова.
 */
export function plural(
  n: number,
  one: string,
  few: string,
  many: string,
): string {
  const value = Math.abs(n);
  if (!Number.isInteger(value)) return many;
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
): string {
  return `${n} ${plural(n, one, few, many)}`;
}

export const ageText = (n: number) => count(n, "год", "года", "лет");
export const woundText = (n: number) =>
  count(n, "ранение", "ранения", "ранений");
export const itemText = (n: number) =>
  count(n, "предмет", "предмета", "предметов");
export const coinText = (n: number) => count(n, "монета", "монеты", "монет");
export const dayText = (n: number) => count(n, "день", "дня", "дней");
export const roundText = (n: number) => count(n, "раунд", "раунда", "раундов");
export const hexText = (n: number) => count(n, "гекс", "гекса", "гексов");
export const arrowText = (n: number) => count(n, "стрела", "стрелы", "стрел");
export const boltText = (n: number) => count(n, "болт", "болта", "болтов");
export const torchText = (n: number) => count(n, "факел", "факела", "факелов");
