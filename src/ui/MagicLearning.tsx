import { useState } from "react";
import { catalogs, groupNames, spellById } from "../data";
import { recordRuling } from "../model/character";
import { fmtDays } from "../engine/core";
import {
  arts,
  formulaLearningStatus,
  knownSpells,
  startFormulaStudy,
} from "../engine/magic";
import {
  Check,
  Field,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import { FormulaCard } from "./FormulaCard";

export function MagicLearning({
  c,
  change,
  onStartSorcery,
  sorceryAvailable = false,
}: ScreenProps & {
  onStartSorcery?: () => void;
  sorceryAvailable?: boolean;
}) {
  const [query, setQuery] = useState(""),
    [group, setGroup] = useState("common"),
    [showKnown, setShowKnown] = useState(false),
    [manualReasons, setManualReasons] = useState<Record<string, string>>({});
  const known = knownSpells(c);
  const hasArts = arts(c).length > 0;
  const sorceryTaken = c.education.some((x) => x.courseId === "sorcery");
  const sorceryPending = c.education.some(
    (x) => x.courseId === "sorcery" && !x.completed,
  );
  const selectable = catalogs.spells.filter(
    (x) =>
      (!group || x.group === group) &&
      (!query || x.name.toLowerCase().includes(query.toLowerCase())) &&
      (!showKnown || known.includes(x.id)),
  );
  return (
    <Section title="Сверхъестественное обучение">
      {!hasArts && (
        <div className="warning">
          <p>
            Сверхъестественные искусства ещё не освоены. Для первого освоения
            нужен Ум 10. Завершите курс «Заклинатель» или настройте обучение
            искусству фэйри ниже.
          </p>
          {onStartSorcery && !sorceryTaken && (
            <button
              disabled={!sorceryAvailable}
              onClick={onStartSorcery}
            >
              Перейти к курсу «Заклинатель»
            </button>
          )}
          {sorceryPending && (
            <p className="hint">
              Курс «Заклинатель» уже начат — завершите его в блоке «Образование»
              на листе персонажа.
            </p>
          )}
        </div>
      )}
      <p className="hint">
        Колдовской путь определяет доступность и множитель стоимости Чар.
        Время подготовки и спасбросок остаются базовыми.
      </p>
      <div className="fields two">
        <Select
          label="Колдовской путь"
          value={c.magic.path}
          onChange={(s) =>
            change((d) => {
              d.magic.path = s as typeof d.magic.path;
            })
          }
          options={[
            { value: "undecided", label: "Пока не определён" },
            { value: "independent", label: "Независимый" },
            { value: "light", label: "Свет" },
            { value: "dark", label: "Тьма" },
          ]}
        />
        {c.magic.path === "independent" && (
          <Select
            label="Дополнительная традиция независимого пути"
            value={c.magic.additional}
            onChange={(s) =>
              change((d) => {
                d.magic.additional = s as typeof d.magic.additional;
              })
            }
            options={[
              { value: "", label: "Не выбрана" },
              { value: "light", label: "Свет" },
              { value: "dark", label: "Тьма" },
            ]}
          />
        )}
      </div>
      <p className="hint">
        Общие Чары стоят обычно. Особые для Света и Тьмы стоят вдвое.
        Независимый путь может освоить одну из традиций Света или Тьмы с
        двойным Напряжением.
      </p>
      <details className="details">
        <summary>Человеческое обучение искусству фэйри</summary>
        <div className="fields two">
          <Select
            label="Народная традиция фэйри"
            value={c.magic.tradition}
            onChange={(s) =>
              change((d) => {
                d.magic.tradition = s;
              })
            }
            options={[
              { value: "", label: "Выберите традицию" },
              ...catalogs.traditions.map((x) => ({
                value: x.id,
                label: x.name,
              })),
            ]}
          />
          <Select
            label="Основание доступа человека"
            value={c.magic.access}
            onChange={(s) =>
              change((d) => {
                d.magic.access = s as typeof d.magic.access;
              })
            }
            options={[
              {
                value: "ordinary",
                label: "Обычное обучение: 3 Песни / 4 Руны",
              },
              {
                value: "raised",
                label: "Воспитание фэйри: 10 Песен / 5 Рун",
              },
              {
                value: "druid",
                label:
                  "Посвящение в друидскую традицию: 6 Песен / все допустимые Руны",
              },
            ]}
          />
          <Field
            label="Язык традиции фэйри"
            value={c.magic.faeLanguage}
            onChange={(s) =>
              change((d) => {
                d.magic.faeLanguage = s;
              })
            }
          />
          <Field
            label="Наставник сверхъестественного искусства"
            value={c.magic.mentor}
            onChange={(s) =>
              change((d) => {
                d.magic.mentor = s;
              })
            }
          />
        </div>
        <Check
          label="Предыстория, язык и соответствующая музыкальная или ремесленная подготовка согласованы"
          value={c.magic.prerequisitesConfirmed}
          onChange={(v) =>
            change((d) => {
              d.magic.prerequisitesConfirmed = v;
            })
          }
        />
        <p className="hint">
          Каждая Песня или Руна человеку стоит месяц непрерывного обучения без
          поправки Ума. Песни и Руны изучаются в независимых последовательностях.
          Посвящение учитывают отдельным согласованным курсом.
        </p>
      </details>
      <h3>Каталог Чар, Песен и Рун · обучение</h3>
      <div className="fields two">
        <Field
          label="Поиск магической формулы"
          value={query}
          onChange={setQuery}
        />
        <Select
          label="Группа магических формул"
          value={group}
          onChange={setGroup}
          options={[
            { value: "", label: `Все ${catalogs.spells.length} формул` },
            ...Object.entries(groupNames).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
      </div>
      <Check
        label="Только известные формулы"
        value={showKnown}
        onChange={setShowKnown}
      />
      <div className="spell-list">
        {selectable.map((s) => {
          const status = formulaLearningStatus(c, s);
          const reason = manualReasons[s.id] ?? "";
          return (
            <FormulaCard
              key={s.id}
              spell={s}
              badges={
                <>
                  {status.learned && <b className="badge">изучено</b>}
                  {status.pending && <b className="badge">обучение</b>}
                </>
              }
            >
              {!status.learned && status.errors.length > 0 && (
                <p className="hint">{status.errors.join(" ")}</p>
              )}
              {!status.learned && (
                <div className="toolbar">
                  <button
                    disabled={!status.available}
                    onClick={() =>
                      change((d) => {
                        const spell = spellById[s.id];
                        startFormulaStudy(d, spell);
                      })
                    }
                  >
                    Начать изучение · {fmtDays(status.days)}
                  </button>
                </div>
              )}
              {c.generation.manual && !status.learned && (
                <div className="toolbar">
                  <Field
                    label={`Основание внесения: ${s.name}`}
                    value={reason}
                    onChange={(value) =>
                      setManualReasons((prev) => ({
                        ...prev,
                        [s.id]: value,
                      }))
                    }
                  />
                  <button
                    disabled={!reason.trim()}
                    onClick={() => {
                      change((d) => {
                        const text = reason.trim();
                        if (!text)
                          throw new Error(
                            "Укажите основание ручного внесения изученной формулы.",
                          );
                        recordRuling(
                          d,
                          "Изученная формула: " + s.name,
                          text,
                        );
                        if (!d.magic.known.includes(s.id))
                          d.magic.known.push(s.id);
                      });
                      setManualReasons((prev) => ({ ...prev, [s.id]: "" }));
                    }}
                  >
                    Внести изученную ранее
                  </button>
                </div>
              )}
            </FormulaCard>
          );
        })}
      </div>
      {!selectable.length && (
        <p className="empty">Формул по этим условиям нет. Измените поиск или фильтр.</p>
      )}
    </Section>
  );
}
