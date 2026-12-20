import { useState } from "react";
import type { Character } from "../model/character";
import { Field, Section, type ScreenProps } from "./shared";

const kindLabels: Record<string, string> = {
  goal: "Героические Цели",
  reputation: "Репутация и отношения",
  journal: "Журнал приключений",
  project: "Долговременные проекты",
  debt: "Долги и обязательства",
  valuable: "Камни, украшения и ценности",
  material: "Природные материалы",
};
const shownRecordKeys = new Set([
  "id",
  "kind",
  "name",
  "description",
  "status",
  "obligations",
  "reward",
  "result",
  "at",
]);
type NoteRecord = Character["records"][number];
type Entry =
  | { type: "record"; record: NoteRecord }
  | { type: "ruling"; ruling: Character["rulings"][number] };

const kindLabel = (kind: string) => kindLabels[kind] ?? kind;
/** Данные старых записей, которых нет в известных полях, остаются читаемыми. */
function extraFields(x: NoteRecord) {
  return Object.entries(x).flatMap(([key, value]) => {
    if (shownRecordKeys.has(key)) return [];
    if (typeof value === "number") return [{ key, text: String(value) }];
    if (typeof value === "string" && value.trim()) return [{ key, text: value }];
    return [];
  });
}

export function SheetNotes({ c, change }: ScreenProps) {
  const [open, setOpen] = useState(false);
  const [recordLimit, setRecordLimit] = useState(100);
  const total = c.records.length + c.rulings.length;
  const entries: Entry[] = [
    ...c.records.map((record) => ({ type: "record" as const, record })),
    ...c.rulings.map((ruling) => ({ type: "ruling" as const, ruling })),
  ];
  return (
    <Section title="Заметки">
      <Field
        label="Заметки"
        value={c.identity.notes}
        multiline
        rows={6}
        placeholder="День похода, обещание, долг или Героическая Цель"
        onChange={(s) =>
          change((d) => {
            d.identity.notes = s;
          })
        }
      />
      {total > 0 && (
        <details
          className="details notes-history"
          open={open}
          onToggle={(e) => setOpen(e.currentTarget.open)}
        >
          <summary>Другие записи · {total}</summary>
          {open && (
            <>
              {entries.slice(0, recordLimit).map((entry) =>
                entry.type === "record" ? (
                  <article
                    className="record-card"
                    data-record={entry.record.id}
                    data-kind={entry.record.kind}
                    key={entry.record.id}
                  >
                    <div className="record-head">
                      <h3>{entry.record.name || "Без названия"}</h3>
                    </div>
                    <div className="record-meta">
                      <span>{kindLabel(entry.record.kind)}</span>
                      <span>
                        {new Date(entry.record.at).toLocaleDateString("ru")}
                      </span>
                    </div>
                    <div className="record-body">
                      {entry.record.status && (
                        <p>
                          <span className="record-label">Статус:</span>
                          {" "}
                          {entry.record.status}
                        </p>
                      )}
                      {entry.record.description && (
                        <p>{entry.record.description}</p>
                      )}
                      {entry.record.obligations && (
                        <p>
                          <span className="record-label">Обязательства:</span>
                          {" "}
                          {entry.record.obligations}
                        </p>
                      )}
                      {entry.record.reward && (
                        <p>
                          <span className="record-label">Награда и связи:</span>
                          {" "}
                          {entry.record.reward}
                        </p>
                      )}
                      {entry.record.result && (
                        <p>
                          <span className="record-label">Результат:</span>
                          {" "}
                          {entry.record.result}
                        </p>
                      )}
                      {extraFields(entry.record).map((x) => (
                        <p key={x.key}>
                          <span className="record-label">{x.key}:</span>
                          {" "}
                          {x.text}
                        </p>
                      ))}
                    </div>
                  </article>
                ) : (
                  <article
                    className="record-card"
                    data-ruling={entry.ruling.id}
                    key={entry.ruling.id}
                  >
                    <div className="record-head">
                      <h3>{entry.ruling.field}</h3>
                    </div>
                    <div className="record-body">
                      <p>{entry.ruling.reason}</p>
                    </div>
                    <div className="record-meta">
                      <span>Решение Рефери</span>
                      <span>
                        {new Date(entry.ruling.at).toLocaleDateString("ru")}
                      </span>
                    </div>
                  </article>
                ),
              )}
              {total > recordLimit && (
                <button
                  onClick={() => setRecordLimit((n) => n + 100)}
                >
                  Показать ещё 100
                </button>
              )}
            </>
          )}
        </details>
      )}
    </Section>
  );
}
