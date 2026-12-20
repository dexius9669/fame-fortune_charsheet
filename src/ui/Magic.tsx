import { ActiveEffects } from "./MagicEffects";
import { formulaText, roundText } from "./text";
import { useState } from "react";
import { catalogs, groupNames, spellById, type Spell } from "../data";
import {
  makeRecord,
  recordRuling,
  type Character,
} from "../model/character";
import { fmtDays } from "../engine/core";
import { hasSorcery } from "../engine/magic-items";
import { educationResult, makeStudy } from "../engine/education";
import {
  addStrainIncrease,
  arts,
  enchantmentUsage,
  formulaLearningErrors,
  knownSpells,
  maintenanceCostNote,
  maintenanceReference,
  permanentConsecrationCost,
  personalFormulaCosts,
  recordEnchantment,
  recordPermanentConsecration,
  setEnchantmentActive,
  setEnchantmentExcluded,
  starterFormulas,
  strainLimit,
  syncArts,
  type PersonalFormulaMode,
} from "../engine/magic";
import {
  Check,
  Errors,
  Field,
  Num,
  Rule,
  Section,
  Select,
  type ScreenProps,
} from "./shared";

function spellModesText(s: Spell) {
  return s.modes
    .map(
      (x) =>
        `${x.cost} Напр. · ${roundText(x.rounds)}${
          x.save ? ` · спасбросок ${x.save}+` : " · без спасброска"
        }`,
    )
    .join(" / ");
}

function personalModeText(m: PersonalFormulaMode) {
  const timing = `${roundText(m.rounds)}${
    m.save ? ` · спасбросок ${m.save}+` : " · без спасброска"
  }`;
  if (m.cost === null)
    return `${m.base} Напр. (недоступно на выбранном пути) · ${timing}`;
  const base =
    m.multiplier && m.multiplier !== 1
      ? ` (базовая ${m.base} × ${m.multiplier})`
      : "";
  return `${m.cost} Напр.${base} · ${timing}`;
}

function SpellReference({ spell, c }: { spell: Spell; c?: Character }) {
  const support = maintenanceReference(spell);
  const personal = c ? personalFormulaCosts(c, spell) : null;
  const note = c ? maintenanceCostNote(c, spell) : "";
  return (
    <>
      <p className="micro">
        {groupNames[spell.group]} · {spell.distance} · {spell.duration}
      </p>
      {personal ? (
        <p>
          Личная стоимость и время сотворения:{" "}
          {personal.map((m) => personalModeText(m)).join(" / ")}.
        </p>
      ) : (
        <p>Базовые стоимость и время сотворения: {spellModesText(spell)}.</p>
      )}
      {support && (
        <p className="hint">
          <b>Стоимость поддержания (справочно):</b> базовая стоимость —{" "}
          {support.replace(/\*\*/g, "")}
        </p>
      )}
      {note && <p className="hint">{note}</p>}
      <Rule title="Описание формулы" body={spell.body} />
    </>
  );
}

function AnimalPatron({ c, change }: Pick<ScreenProps, "c" | "change">) {
  if (!arts(c).length && !c.magic.animalPatron) return null;
  const patron = c.magic.animalPatron ?? {
    species: "",
    active: false,
    activity: "",
    obligations: "",
    abilities: "",
    call: "",
    loss: "",
    notes: "",
    refereeException: "",
  };
  const update = (patch: Partial<typeof patron>) =>
    change((d) => {
      d.magic.animalPatron = {
        ...patron,
        ...(d.magic.animalPatron ?? {}),
        ...patch,
      };
    });
  return (
    <details className="section details">
      <summary>
        Покровители животных
        {patron.species.trim() ? ` · ${patron.species}` : " · не выбран"}
        {patron.active ? " · союз действует" : ""}
      </summary>
      <p className="hint">
        Необязательное соглашение Заклинателя (владеющего колдовством) с
        покровителем обыкновенных диких зверей, птиц или пресмыкающихся.
        Действующий союз даёт +1 к спасброскам против Чар.
        {!hasSorcery(c) &&
          " Без освоенного колдовства преимущество не применяется; исключение Рефери укажите явно."}{" "}
        Способности, Зов и последствия нарушения обязательств записываются
        вручную; броски и превращения движок не разыгрывает.
      </p>
      <div className="fields two">
        <Field
          label="Вид покровителя"
          value={patron.species}
          onChange={(s) => update({ species: s })}
        />
        <Field
          label="Активность и обычаи вида"
          value={patron.activity}
          onChange={(s) => update({ activity: s })}
        />
      </div>
      <Check
        label="Союз действует: +1 к спасброскам против Чар"
        value={patron.active}
        onChange={(v) => update({ active: v })}
      />
      {patron.active && (
        <button onClick={() => update({ active: false })}>
          Союз разорван · отметить прекращение
        </button>
      )}
      {patron.active && !patron.species.trim() && (
        <p className="warning">Укажите вид покровителя для действующего союза.</p>
      )}
      {patron.active && !hasSorcery(c) && !patron.refereeException.trim() && (
        <p className="warning">
          Преимущество союза доступно Заклинателю; без колдовства нужен явно
          записанный допуск Рефери.
        </p>
      )}
      <Field
        label="Исключение Рефери (только если союз согласован без колдовства)"
        value={patron.refereeException}
        multiline
        onChange={(s) => update({ refereeException: s })}
      />
      <Field
        label="Обязательства перед покровителем"
        value={patron.obligations}
        multiline
        onChange={(s) => update({ obligations: s })}
      />
      <Field
        label="Способности, облик и язык животных"
        value={patron.abilities}
        multiline
        onChange={(s) => update({ abilities: s })}
      />
      <div className="fields two">
        <Field
          label="Записи Зова (2 Напряжения за раунд)"
          value={patron.call}
          multiline
          onChange={(s) => update({ call: s })}
        />
        <Field
          label="Потеря союза и восстановление"
          value={patron.loss}
          multiline
          onChange={(s) => update({ loss: s })}
        />
      </div>
      <Field
        label="Заметки о покровителе"
        value={patron.notes}
        multiline
        onChange={(s) => update({ notes: s })}
      />
    </details>
  );
}

export function Magic({ c, change }: ScreenProps) {
  const [query, setQuery] = useState(""),
    [group, setGroup] = useState("common"),
    [showKnown, setShowKnown] = useState(false),
    [increaseReason, setIncreaseReason] = useState("");
  const [enchantName, setEnchantName] = useState(""),
    [enchantCost, setEnchantCost] = useState(1),
    [enchantKind, setEnchantKind] = useState("item"),
    [enchantPattern, setEnchantPattern] = useState(""),
    [enchantDay, setEnchantDay] = useState(0),
    [enchantNotes, setEnchantNotes] = useState("");
  const [historicalMind, setHistoricalMind] = useState(10),
    [historicalLimit, setHistoricalLimit] = useState(3);
  const known = knownSpells(c),
    hasArts = arts(c),
    hasSorcery = hasArts.some((x) => x.id === "sorcery"),
    limit = strainLimit(c),
    initial = c.mode === "creation" && hasSorcery;
  const selectable = catalogs.spells.filter(
    (x) =>
      (!group || x.group === group) &&
      (!query || x.name.toLowerCase().includes(query.toLowerCase())) &&
      (!showKnown || known.includes(x.id)),
  );
  const starters = starterFormulas(c),
    chosenStarters = c.magic.known.filter(
      (x) => spellById[x]?.group === "common",
    ),
    education = educationResult(c);
  const usage = enchantmentUsage(c);
  const addFormula = (id: string) =>
    change((d) => {
      const spell = spellById[id],
        errors = formulaLearningErrors(d, spell);
      if (errors.length) throw new Error(errors[0]);
      if (d.mode === "creation" && !["song", "rune"].includes(spell.group))
        throw new Error(
          "В начале колдовское ученичество даёт только три Общие формулы. Остальные изучаются в кампании.",
        );
      const entry = makeStudy(d, "formula:" + id);
      entry.requirementsConfirmed = true;
      entry.mentor = d.magic.mentor;
      if (
        d.mode === "creation" &&
        entry.assignedDays > educationResult(d).remaining
      )
        throw new Error("Недостаточно начального образования.");
      d.education.push(entry);
      if (d.mode === "campaign" && entry.completed) syncArts(d);
    });
  return (
    <>
      <Section title="Сверхъестественные искусства">
        <p className="hint">
          Человеческое колдовство и искусство фэйри используют общее Напряжение.
          Предел рассчитывается автоматически; текущее Напряжение Игрок меняет
          вручную. Начальные пределы фиксируются при освоении каждого искусства.
        </p>
        <div className="ledger">
          <span>
            Напряжение{" "}
            <b>
              {c.magic.strain} / {limit}
            </b>
          </span>
          <span>
            Известно <b>{formulaText(known.length)}</b>
          </span>
          <span>
            <b>
              {hasArts
                .map((x) =>
                  x.id === "sorcery" ? "Колдовство" : "Искусство фэйри",
                )
                .join(" и ") || "Искусства пока не освоены"}
            </b>
          </span>
        </div>
        <Num
          label="Текущее Напряжение (изменяется вручную)"
          value={c.magic.strain}
          min={0}
          onChange={(n) =>
            change((d) => {
              d.magic.strain = n;
            })
          }
        />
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
          двойным Напряжением. Время подготовки и спасбросок сохраняются по
          базовой стоимости.
        </p>
        <details open={c.mode === "creation"}>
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
            поправки Ума. Песни и Руны изучаются в независимых
            последовательностях. Посвящение учитывают отдельным согласованным
            курсом.
          </p>
        </details>
        {initial && (
          <div className="starter-formulas">
            <h3>
              Три начальные Общие формулы · выбрано {chosenStarters.length} / 3
            </h3>
            <div className="fields two">
              {starters.map((x) => (
                <Check
                  key={x.id}
                  label={`${x.name} · от ${x.modes[0].cost}`}
                  value={c.magic.known.includes(x.id)}
                  disabled={
                    !c.magic.known.includes(x.id) && chosenStarters.length >= 3
                  }
                  onChange={(v) =>
                    change((d) => {
                      d.magic.known = v
                        ? [...d.magic.known, x.id]
                        : d.magic.known.filter((y) => y !== x.id);
                    })
                  }
                />
              ))}
            </div>
          </div>
        )}
        {c.mode === "campaign" && (
          <details>
            <summary>Повышения и исторически зафиксированные искусства</summary>
            <Field
              label="Завершённая магическая подготовка для повышения"
              value={increaseReason}
              onChange={setIncreaseReason}
            />
            <button
              disabled={!increaseReason.trim()}
              onClick={() =>
                change((d) => addStrainIncrease(d, increaseReason))
              }
            >
              Записать повышение +3
            </button>
            {c.magic.increases.map((x) => (
              <div key={x.id}>
                <p>
                  +{x.amount}: {x.reason}
                </p>
                <Check
                  label="Вступило в силу после полноценного отдыха (вручную)"
                  value={x.effective}
                  onChange={(v) =>
                    change((d) => {
                      const increase = d.magic.increases.find(
                        (y) => y.id === x.id,
                      )!;
                      increase.effective = v;
                    })
                  }
                />
              </div>
            ))}
            <div className="fields two">
              {c.magic.arts.map((art, i) => (
                <Num
                  key={art.id}
                  label={`Первоначальный предел: ${art.id === "sorcery" ? "колдовство" : "фэйри"}`}
                  value={art.initialLimit}
                  min={0}
                  onChange={(n) =>
                    change((d) => {
                      if (!increaseReason.trim())
                        throw new Error(
                          "Укажите основание изменения исторического предела.",
                        );
                      recordRuling(
                        d,
                        "Первоначальный Предел Напряжения",
                        increaseReason,
                      );
                      d.magic.arts[i].initialLimit = n;
                    })
                  }
                />
              ))}
            </div>
            <div className="fields two">
              <Num
                label="Ум при прежнем освоении искусства"
                value={historicalMind}
                min={0}
                onChange={setHistoricalMind}
              />
              <Num
                label="Прежний первоначальный Предел Напряжения"
                value={historicalLimit}
                min={0}
                onChange={setHistoricalLimit}
              />
            </div>
            {(["sorcery", "fae"] as const)
              .filter((id) => !c.magic.arts.some((x) => x.id === id))
              .map((id) => (
                <button
                  key={id}
                  disabled={!increaseReason.trim()}
                  onClick={() =>
                    change((d) => {
                      recordRuling(
                        d,
                        "Перенос ранее освоенного искусства",
                        increaseReason,
                      );
                      d.magic.arts.push({
                        id,
                        initialLimit: historicalLimit,
                        acquiredMind: historicalMind,
                        at: new Date().toISOString(),
                      });
                    })
                  }
                >
                  Внести ранее освоенное{" "}
                  {id === "sorcery" ? "колдовство" : "искусство фэйри"}
                </button>
              ))}
          </details>
        )}
      </Section>
      <AnimalPatron c={c} change={change} />
      {known.length > 0 && (
        <Section title="Изученные формулы">
          <p className="hint">
            Личная стоимость указана с учётом колдовского пути; время
            сотворения и спасбросок остаются базовыми. Само сотворение, цели и
            оплата разрешаются за столом.
          </p>
          {known.map((id) => {
            const spell = spellById[id];
            const personalSummary = personalFormulaCosts(c, spell)
              .map((m) =>
                m.cost === null ? "недоступно" : `${m.cost} Напр.`,
              )
              .join(" / ");
            return (
              <details key={id} className="spell">
                <summary>
                  <span>{spell.name}</span>
                  <small>{personalSummary}</small>
                </summary>
                <SpellReference spell={spell} c={c} />
              </details>
            );
          })}
        </Section>
      )}
      {c.mode === "campaign" && (
        <ActiveEffects c={c} change={change} notice={() => {}} showWhenEmpty />
      )}
      <details className="section details">
        <summary>Каталог Чар, Песен и Рун · обучение</summary>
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
            const learned = known.includes(s.id),
              issues = formulaLearningErrors(c, s),
              fae = ["song", "rune"].includes(s.group),
              pending = c.education.some(
                (x) => x.courseId === "formula:" + s.id && !x.completed,
              );
            return (
              <details key={s.id} className="spell">
                <summary>
                  <span>
                    {s.name}
                    {learned && <b className="badge">изучено</b>}
                    {pending && <b className="badge">обучение</b>}
                  </span>
                  <small>
                    базовая: {s.modes.map((x) => x.cost).join(" / ")} Напр.
                  </small>
                </summary>
                <SpellReference spell={s} />
                <div className="toolbar">
                  {!learned && (
                    <button
                      disabled={
                        pending ||
                        issues.length > 0 ||
                        (c.mode === "creation" && !fae)
                      }
                      onClick={() => addFormula(s.id)}
                    >
                      {c.mode === "creation"
                        ? "Включить в начальное образование · 1 месяц"
                        : `Начать изучение · ${fmtDays(s.group === "common" ? 14 : fae ? 30 : 28)}`}
                    </button>
                  )}
                  {c.mode === "campaign" && c.generation.manual && !learned && (
                    <button
                      onClick={() =>
                        change((d) => {
                          if (!increaseReason.trim())
                            throw new Error(
                              "Запишите основание ручного переноса изученной формулы в поле завершённой магической подготовки.",
                            );
                          recordRuling(
                            d,
                            "Изученная формула: " + s.name,
                            increaseReason,
                          );
                          d.magic.known.push(s.id);
                        })
                      }
                    >
                      Внести изученную ранее
                    </button>
                  )}
                </div>
                {!learned && issues.length > 0 && (
                  <p className="hint">{issues.join(" ")}</p>
                )}
              </details>
            );
          })}
        </div>
      </details>

      {hasArts.length > 0 && c.mode === "campaign" && (
        <>
          <details className="section details">
            <summary>Начертания и постоянные зачарования</summary>
            <div className="ledger">
              <span>
                Записи предметов (учёт вручную){" "}
                <b>
                  {usage.annual} / {limit}
                </b>
              </span>
              <span>
                Действующие фокусы и узоры{" "}
                <b>
                  {usage.focuses} / {limit}
                </b>
              </span>
            </div>
            <p className="hint">
              Годовой предел охватывает 365 дней личного времени. Работу можно
              вручную исключить из годовой суммы отметкой в записи; сама запись
              сохраняется.
            </p>
            <div className="fields two">
              <Field
                label="Название зачарования"
                value={enchantName}
                onChange={setEnchantName}
              />
              <Select
                label="Вид зачарования"
                value={enchantKind}
                onChange={setEnchantKind}
                options={[
                  {
                    value: "item",
                    label: "Зачарование предмета (годовой учёт)",
                  },
                  { value: "focus", label: "Постоянный фокус сооружения" },
                  { value: "ward", label: "Одноразовый охранный узор" },
                ]}
              />
              <Num
                label="Назначенная стоимость зачарования"
                value={enchantCost}
                min={1}
                onChange={setEnchantCost}
              />
              <Num
                label="День завершения (допустим 0)"
                value={enchantDay}
                min={0}
                onChange={setEnchantDay}
              />
              <Field
                label="Начертание и магические знаки"
                value={enchantPattern}
                onChange={setEnchantPattern}
              />
            </div>
            <Field
              label="Способ, условия, источник знаний и завершённый обряд"
              value={enchantNotes}
              multiline
              onChange={setEnchantNotes}
            />
            <button
              disabled={!enchantName.trim() || !enchantNotes.trim()}
              onClick={() =>
                change((d) =>
                  recordEnchantment(d, {
                    name: enchantName,
                    kind: enchantKind as "item" | "focus" | "ward",
                    cost: enchantCost,
                    completionDay: enchantDay,
                    notes: enchantNotes,
                    pattern: enchantPattern,
                  }),
                )
              }
            >
              Записать завершённое зачарование
            </button>
            <button
              onClick={() =>
                change((d) =>
                  recordPermanentConsecration(
                    d,
                    enchantName.trim(),
                    enchantNotes.trim(),
                  ),
                )
              }
            >
              Записать постоянное Освящение · {permanentConsecrationCost} Напряжения
            </button>
            <p className="hint">
              Постоянное Освящение записывается как зачарование предмета
              стоимостью {permanentConsecrationCost}; укажите место или предмет
              в названии и при необходимости добавьте заметку.
            </p>
            {c.magic.enchantments.map((x) => (
              <details key={x.id}>
                <summary>
                  {x.name} · {x.cost} · день {x.completionDay}
                  {x.pattern ? ` · ${x.pattern}` : ""}
                  {x.kind === "item" && x.excluded
                    ? " · исключено из годовой суммы"
                    : ""}
                </summary>
                <p>{x.notes}</p>
                {x.kind === "item" ? (
                  <>
                    <Check
                      label="Исключить из годовой суммы (запись сохраняется)"
                      value={x.excluded}
                      onChange={(v) =>
                        change((d) => setEnchantmentExcluded(d, x.id, v))
                      }
                    />
                    <p className="hint">
                      Прекращение или передача предмета не исключает годовую
                      запись раньше срока. Исключённая работа остаётся в
                      журнале.
                    </p>
                  </>
                ) : (
                  <>
                    <Check
                      label="Зачарование или заряд действует"
                      value={x.active}
                      onChange={(v) =>
                        change((d) => setEnchantmentActive(d, x.id, v))
                      }
                    />
                    <p className="hint">
                      Отметка «действует» учитывает постоянный фокус или
                      охранный узор в текущем пределе; на годовую сумму
                      предметов она не влияет.
                    </p>
                  </>
                )}
              </details>
            ))}
          </details>
          <details className="section details">
            <summary>Магические исследования · учёт прогресса</summary>
            <p className="hint">
              Условия, срок и стоимость согласуются с Рефери заранее; прогресс и
              результат Игрок отмечает вручную.
            </p>
            <button
              onClick={() =>
                change((d) => {
                  d.magic.methods.push(
                    makeRecord("research", "Новое исследование"),
                  );
                })
              }
            >
              Записать исследование или освоенный способ
            </button>
            {c.magic.methods.map((x) => (
              <article key={x.id} className="record">
                <Field
                  label="Название способа или исследования"
                  value={x.name}
                  onChange={(s) =>
                    change((d) => {
                      d.magic.methods.find((y) => y.id === x.id)!.name = s;
                    })
                  }
                />
                <Field
                  label="Согласованные цель, срок, стоимость и условия"
                  value={x.description}
                  multiline
                  onChange={(s) =>
                    change((d) => {
                      d.magic.methods.find((y) => y.id === x.id)!.description =
                        s;
                    })
                  }
                />
                <Field
                  label="Прогресс и статус исследования"
                  value={x.status}
                  onChange={(s) =>
                    change((d) => {
                      d.magic.methods.find((y) => y.id === x.id)!.status = s;
                    })
                  }
                />
                <Field
                  label="Результат и выводы исследования"
                  value={x.result}
                  multiline
                  onChange={(s) =>
                    change((d) => {
                      d.magic.methods.find((y) => y.id === x.id)!.result = s;
                    })
                  }
                />
                <button
                  onClick={() =>
                    change((d) => {
                      d.magic.methods = d.magic.methods.filter(
                        (y) => y.id !== x.id,
                      );
                    })
                  }
                >
                  Удалить запись исследования
                </button>
              </article>
            ))}
          </details>
        </>
      )}
      {c.mode === "creation" && education.remaining < 0 && (
        <Errors
          errors={[
            "Начальное магическое обучение превышает бюджет образования.",
          ]}
        />
      )}
    </>
  );
}
