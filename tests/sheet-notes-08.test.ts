import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  makeRecord,
  recordRuling,
  type Character,
  type NoteRecord,
} from "../src/model/character";
import { finishCreation } from "../src/engine/character";
import {
  makeNaturalMaterialItem,
  recordNaturalMaterialOutcome,
} from "../src/engine/natural-materials";
import {
  exportCharacter,
  loadLocalSave,
  parseCharacterJson,
} from "../src/storage";
import { LocalSession } from "../src/storage/session";
import { Overview } from "../src/ui/PlaySheet";
import { person } from "./helpers";

const noChange = () => {};
/** Видимый текст разметки: теги заменяются пробелом, пробелы схлопываются. */
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
/** Сколько раз строка встречается в разметке. */
const times = (html: string, text: string) => html.split(text).length - 1;
/** Раскрываемый раздел с указанным заголовком: от summary до его </details>. */
const details = (html: string, title: string) => {
  const head = new RegExp(`<summary[^>]*>${title}</summary>`).exec(html);
  if (!head) return "";
  const end = html.indexOf("</details>", head.index);
  return html.slice(head.index, end < 0 ? undefined : end);
};
const sheet = (c: Character) =>
  renderToStaticMarkup(
    createElement(Overview, {
      c,
      change: noChange,
      notice: noChange,
      openInventory: noChange,
    }),
  );
/** Персонаж кампании с завершённым созданием. */
const campaign = () => {
  const c = person();
  finishCreation(c);
  c.mode = "campaign";
  return c;
};
const kinds = [
  "goal",
  "reputation",
  "journal",
  "project",
  "debt",
  "valuable",
  "material",
];
/** Запись старого образца: заполнены все поля, ID и дата заданы вручную. */
const legacyRecord = (kind: string, index: number): NoteRecord => ({
  ...makeRecord(kind, `Старая запись ${index + 1}`),
  id: `record-${index}`,
  description: `Подробности старой записи ${index + 1}.`,
  obligations: `Обязательство ${index + 1}.`,
  reward: `Награда ${index + 1}.`,
  result: `Итог ${index + 1}.`,
  at: new Date(`2026-01-${10 + index}T00:00:00.000Z`).toISOString(),
});
const notes = [
  "День 12. У переправы обещали лодочнику 8 серебряных.",
  "Цель — вернуть клинок отца.",
  "День 18. Долг выплачен.",
].join("\n");
/** Сохраняемая история: записи видов, лишённая имени запись и решение Рефери. */
const legacy = () => {
  const c = campaign();
  c.identity.background = "Вырос у северной переправы.";
  c.records = [
    ...kinds.map((kind, index) => legacyRecord(kind, index)),
    { ...makeRecord("goal"), id: "record-title" },
  ];
  recordRuling(c, "Предел ранений", "Решение Рефери по договорённости.");
  return c;
};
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
const immediate = async (fn: () => void) => {
  fn();
};
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("XVIII-08: заметки на листе вместо отдельного журнала", () => {
  it("пустой лист кампании: одно поле Заметки, без истории и дублей", () => {
    const c = campaign();
    c.identity.notes = "Отметка о первом выходе из дома";
    const html = sheet(c);
    expect(times(html, "<textarea")).toBe(1);
    // Поле подписано ровно «Заметки»: подписью метки или aria-label.
    const area = /<textarea[^>]*>/.exec(html)![0];
    expect(
      html.includes(">Заметки</span>") || /aria-label="Заметки"/.test(area),
    ).toBe(true);
    expect(plain(html)).not.toContain("Другие записи");
    expect(html).not.toContain("notes-history");
    expect(html).not.toContain("record-card");
    expect(html).not.toContain("data-record");
    expect(html).not.toContain("data-ruling");
    // Заметки хранятся в одном поле и нигде больше не повторяются.
    expect(times(html, "Отметка о первом выходе из дома")).toBe(1);
    expect(details(html, "Биография")).not.toContain(
      "Отметка о первом выходе из дома",
    );
  });

  it("многострочные заметки и предыстория показываются раздельно", () => {
    const c = campaign();
    c.identity.notes = notes;
    c.identity.background = "Вырос у северной переправы.";
    const html = sheet(c);
    expect(times(html, "<textarea")).toBe(1);
    // Переносы строк сохраняются дословно и ровно в одном месте листа.
    expect(html).toContain(notes);
    expect(times(html, notes)).toBe(1);
    const biography = details(html, "Биография");
    expect(biography.length).toBeGreaterThan(0);
    expect(biography).toContain("Вырос у северной переправы.");
    expect(biography).not.toContain("Долг выплачен");
    expect(html).not.toContain("Биография и заметки");
  });

  it("старые записи семи видов и решение Рефери дают только сводку", () => {
    const c = legacy();
    const html = sheet(c);
    const total = c.records.length + c.rulings.length;
    expect(total).toBe(9);
    expect(plain(html)).toContain(`Другие записи · ${total}`);
    expect(html).toContain("notes-history");
    // Раскрытый по умолчанию список нарушил бы спокойствие листа.
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html).not.toContain("record-card");
    expect(html).not.toContain("data-record");
    expect(html).not.toContain("data-ruling");
    // Пока список закрыт, имена старых записей на лист не попадают.
    expect(html).not.toContain("Старая запись");
  });

  it("одно решение Рефери без записей тоже даёт сводку", () => {
    const c = campaign();
    recordRuling(c, "Предел ранений", "Решение Рефери по договорённости.");
    const html = sheet(c);
    expect(plain(html)).toContain("Другие записи · 1");
    expect(html).not.toContain("record-card");
  });

  it("экспорт и повторный импорт не меняют заметки, записи и решения", async () => {
    const c = legacy();
    c.identity.notes = notes;
    c.records[0] = { ...c.records[0], source: "Старая запись" };
    const json = exportCharacter(c);
    const first = parseCharacterJson(json).character;
    expect(first.identity.notes).toBe(notes);
    expect(first.identity.background).toBe(c.identity.background);
    expect(first.records).toEqual(c.records);
    expect(first.rulings).toEqual(c.rulings);
    const again = parseCharacterJson(json).character;
    expect(again.records).toEqual(first.records);
    expect(again.rulings).toEqual(first.rulings);
    const store = memory();
    const session = new LocalSession(store, immediate);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(
        await session.replaceCharacter(parseCharacterJson(json).character),
      ).toBe(true);
      await turn();
      expect(session.getSnapshot().state).toBe("saved");
      const stored = loadLocalSave(store);
      if (stored.kind !== "saved")
        throw new Error("Ожидалось сохранение листа персонажа.");
      const saved = stored.save.character!;
      expect(saved.identity.notes).toBe(notes);
      expect(saved.records).toEqual(c.records);
      expect(saved.rulings).toEqual(c.rulings);
      expect(saved.records).toHaveLength(c.records.length);
      expect(new Set(saved.records.map((x) => x.id)).size).toBe(
        c.records.length,
      );
    }
  });

  it("запись результата природного материала остаётся доступной", () => {
    const c = campaign();
    const henbane = makeNaturalMaterialItem("белена");
    c.items.push(henbane);
    const id = recordNaturalMaterialOutcome(
      c,
      henbane.id,
      "Сжечь ночью",
      "9–11: является призрак",
    );
    expect(c.records).toHaveLength(1);
    expect(c.records[0].id).toBe(id);
    expect(c.records[0]).toMatchObject({
      kind: "material",
      name: "Белена · Сжечь ночью",
      result: "9–11: является призрак",
      status: "Записано",
    });
    // Новый текст заметок не подменяет запись и не растворяется в ней.
    expect(c.identity.notes).toBe("");
    const html = sheet(c);
    expect(plain(html)).toContain("Другие записи · 1");
    expect(html).not.toContain("record-card");
  });
});
