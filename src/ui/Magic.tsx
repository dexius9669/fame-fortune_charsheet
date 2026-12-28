import { useState } from "react";
import {
  makeRecord,
  recordRuling,
  type Character,
} from "../model/character";
import { hasSorcery } from "../engine/magic-items";
import {
  addStrainIncrease,
  arts,
  enchantmentUsage,
  knownSpells,
  permanentConsecrationCost,
  recordEnchantment,
  recordPermanentConsecration,
  setEnchantmentActive,
  setEnchantmentExcluded,
  strainLimit,
} from "../engine/magic";
import {
  Check,
  Field,
  Num,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import { FormulaCard } from "./FormulaCard";
import { spellById } from "../data";

type Patron = NonNullable<Character["magic"]["animalPatron"]>;
const blankPatron: Patron = {
  species: "",
  active: false,
  notes: "",
  refereeException: "",
};

function pathSummary(c: Character) {
  if (c.magic.path === "undecided")
    return "Колдовской путь: пока не определён.";
  if (c.magic.path === "independent") {
    const extra = c.magic.additional
      ? ` · дополнительная традиция: ${c.magic.additional === "light" ? "Свет" : "Тьма"}`
      : " · дополнительная традиция не выбрана";
    return `Колдовской путь: Независимый${extra}.`;
  }
  return `Колдовской путь: ${c.magic.path === "light" ? "Свет" : "Тьма"} · особые формулы ×2.`;
}

function AnimalPatron({
  c,
  change,
}: Pick<ScreenProps, "c" | "change">) {
  if (!arts(c).length && !c.magic.animalPatron) return null;
  const patron = c.magic.animalPatron ?? blankPatron;
  const update = (patch: Partial<Patron>) =>
    change((d) => {
      const current = d.magic.animalPatron ?? blankPatron;
      d.magic.animalPatron = {
        ...current,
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
        Необязательное соглашение Заклинателя с покровителем обыкновенных диких
        зверей, птиц или пресмыкающихся. Действующий союз даёт +1 к спасброскам
        против Чар.
      </p>
      <Field
        label="Вид покровителя"
        value={patron.species}
        onChange={(s) => update({ species: s })}
      />
      <Check
        label="Союз действует: +1 к спасброскам против Чар"
        value={patron.active}
        onChange={(v) => update({ active: v })}
      />
      {patron.active && !patron.species.trim() && (
        <p className="warning">Укажите вид покровителя для действующего союза.</p>
      )}
      {patron.active && !hasSorcery(c) && !patron.refereeException?.trim() && (
        <p className="warning">
          Преимущество союза доступно Заклинателю; без колдовства нужен явно
          записанный допуск Рефери в редком исправлении листа.
        </p>
      )}
      <Field
        label="Заметка о покровителе"
        value={patron.notes}
        multiline
        onChange={(s) => update({ notes: s })}
      />
    </details>
  );
}

export function Magic({
  c,
  change,
  openEducation,
}: ScreenProps & { openEducation?: () => void }) {
  const [knownQuery, setKnownQuery] = useState("");
  const [promotionReason, setPromotionReason] = useState("");
  const [fixReason, setFixReason] = useState("");
  const [historicalMind, setHistoricalMind] = useState(10),
    [historicalLimit, setHistoricalLimit] = useState(3);
  const [refereeDraft, setRefereeDraft] = useState(
    () => c.magic.animalPatron?.refereeException ?? "",
  );
  const [enchantName, setEnchantName] = useState(""),
    [enchantCost, setEnchantCost] = useState(1),
    [enchantKind, setEnchantKind] = useState("item"),
    [enchantPattern, setEnchantPattern] = useState(""),
    [enchantDay, setEnchantDay] = useState(0),
    [enchantNotes, setEnchantNotes] = useState("");
  if (c.mode !== "campaign") return null;
  const known = knownSpells(c),
    limit = strainLimit(c),
    usage = enchantmentUsage(c);
  const query = knownQuery.trim().toLowerCase();
  const visibleKnown = query
    ? known.filter((id) =>
        spellById[id].name.toLowerCase().includes(query),
      )
    : known;
  return (
    <>
      <Section
        title="Изученные формулы"
        aside={
          <div className="toolbar">
            <span className="hint">{pathSummary(c)}</span>
            <button
              disabled={!openEducation}
              onClick={() => openEducation?.()}
            >
              Обучение
            </button>
          </div>
        }
      >
        <p className="hint">
          Личная стоимость указана с учётом колдовского пути; время сотворения
          и спасбросок остаются базовыми.
        </p>
        {known.length > 5 && (
          <Field
            label="Поиск по изученным формулам"
            value={knownQuery}
            onChange={setKnownQuery}
          />
        )}
        {visibleKnown.map((id) => (
          <FormulaCard key={id} spell={spellById[id]} c={c} personal />
        ))}
        {!known.length && (
          <p className="hint">
            Изученных формул пока нет. Настройте путь и обучение в блоке
            «Образование» на листе персонажа.
          </p>
        )}
        {known.length > 0 && !visibleKnown.length && (
          <p className="empty">Изученных формул по этому поиску нет.</p>
        )}
      </Section>
      <AnimalPatron c={c} change={change} />
      <Section title="Повышения">
        <p className="hint">
          Завершённая магическая подготовка даёт повышение Предела Напряжения
          на +3; оно вступает в силу после полноценного отдыха.
        </p>
        <Field
          label="Завершённая магическая подготовка для повышения"
          value={promotionReason}
          onChange={setPromotionReason}
        />
        <button
          disabled={!promotionReason.trim()}
          onClick={() =>
            change((d) => addStrainIncrease(d, promotionReason))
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
      </Section>
      <details className="section details">
        <summary>Редкое исправление листа · решение Рефери</summary>
        <p className="hint">
          Каждое изменение ниже записывает решение Рефери в журнал и требует
          основания.
        </p>
        <Field
          label="Основание решения Рефери"
          value={fixReason}
          onChange={setFixReason}
        />
        <div className="fields two">
          {c.magic.arts.map((art, i) => (
            <Num
              key={art.id}
              label={`Первоначальный предел: ${art.id === "sorcery" ? "колдовство" : "фэйри"}`}
              value={art.initialLimit}
              min={0}
              disabled={!fixReason.trim()}
              onChange={(n) =>
                change((d) => {
                  if (!fixReason.trim())
                    throw new Error("Укажите основание решения Рефери.");
                  recordRuling(
                    d,
                    "Первоначальный Предел Напряжения",
                    fixReason,
                  );
                  d.magic.arts[i].initialLimit = n;
                })
              }
            />
          ))}
        </div>
        {c.generation.manual && (
          <>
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
                  disabled={!fixReason.trim()}
                  onClick={() =>
                    change((d) => {
                      if (!fixReason.trim())
                        throw new Error("Укажите основание решения Рефери.");
                      recordRuling(
                        d,
                        "Перенос ранее освоенного искусства",
                        fixReason,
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
          </>
        )}
        <Field
          label="Исключение Рефери для покровителя (союз без колдовства)"
          value={refereeDraft}
          multiline
          onChange={setRefereeDraft}
        />
        <button
          disabled={!fixReason.trim()}
          onClick={() =>
            change((d) => {
              if (!fixReason.trim())
                throw new Error("Укажите основание решения Рефери.");
              recordRuling(
                d,
                "Исключение Рефери для покровителя",
                fixReason,
              );
              const current = d.magic.animalPatron ?? blankPatron;
              d.magic.animalPatron = {
                ...current,
                refereeException: refereeDraft.trim(),
              };
            })
          }
        >
          Записать исключение Рефери для покровителя
        </button>
      </details>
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
          disabled={enchantKind === "ward" || !enchantName.trim()}
          onClick={() =>
            change((d) =>
              recordPermanentConsecration(
                d,
                enchantName.trim(),
                enchantNotes.trim(),
                enchantKind === "focus" ? "focus" : "item",
                enchantDay,
              ),
            )
          }
        >
          Записать постоянное Освящение · {permanentConsecrationCost} Напряжения
        </button>
        <p className="hint">
          Для постоянного Освящения укажите носитель и день завершения. Предмет
          занимает {permanentConsecrationCost} в годовом пределе на 365 суток,
          сооружение — столько же в пределе фокусов до прекращения. Запишите
          работу один раз кнопкой Освящения.
        </p>
        {!c.magic.enchantments.length && (
          <p className="hint">
            Записей зачарований пока нет. Добавьте завершённое зачарование
            формой выше.
          </p>
        )}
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
                  Прекращение или передача предмета не исключает годовую запись
                  раньше срока. Исключённая работа остаётся в журнале.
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
                  Отметка «действует» учитывает постоянный фокус или охранный
                  узор в текущем пределе; на годовую сумму предметов она не
                  влияет.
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
              const record = makeRecord("research", "Новое исследование");
              record.status = "";
              record.description = "";
              d.magic.methods.push(record);
            })
          }
        >
          Записать исследование или освоенный способ
        </button>
        {!c.magic.methods.length && (
          <p className="hint">
            Записей исследований пока нет. Добавьте исследование или освоенный
            способ.
          </p>
        )}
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
              label="Прогресс и результат"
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
  );
}
