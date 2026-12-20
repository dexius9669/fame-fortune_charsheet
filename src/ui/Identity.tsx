import { TraitRollHistory } from "./TraitRollHistory";
import { monthText } from "./text";
import {
  origins,
  physicalTraits,
  traits,
  traitNames,
  type Origin,
} from "../model/character";
import {
  ageLossRequired,
  ageRow,
  doubleAge,
  educationBudget,
  fmtDays,
  permanentScores,
  quality,
  rolledTraits,
  rollOrigin,
  rollTraits,
  strengthTrainingDays,
  sum,
} from "../engine/core";
import { scores } from "../engine/equipment";
import { changeTrait } from "../engine/character";
import { Check, Field, Num, Section, Select, type ScreenProps } from "./shared";

export function Identity({ c, change }: ScreenProps) {
  const edit = (key: keyof typeof c.identity, value: string) =>
    change((d) => {
      d.identity[key] = value;
    });
  const current = scores(c),
    permanent = permanentScores(c),
    creation = c.mode === "creation";
  return (
    <>
      <Section title={creation ? "Черты и имя" : "Общие сведения"}>
        <div className="fields two">
          <Field
            label="Имя персонажа"
            value={c.identity.name}
            onChange={(s) => edit("name", s)}
          />
          <Field
            label="Игрок"
            value={c.identity.player}
            onChange={(s) => edit("player", s)}
          />
          <Field
            label="Народ"
            value={c.identity.people}
            onChange={(s) => edit("people", s)}
          />
          <Field
            label="Сообщество"
            value={c.identity.community}
            onChange={(s) => edit("community", s)}
          />
          <Field
            label="Место происхождения"
            value={c.identity.originPlace}
            onChange={(s) => edit("originPlace", s)}
          />
          <Field
            label="Родной язык"
            value={c.identity.nativeLanguage}
            onChange={(s) => edit("nativeLanguage", s)}
          />
        </div>
        {creation && (
          <div className="toolbar">
            <button
              className="primary"
              disabled={rolledTraits(c).length > 0}
              onClick={() => change((d) => rollTraits(d))}
            >
              Бросить все Черты · 7 × 2к6
            </button>
            <Check
              label="Ручной режим всего создания по решению Рефери"
              value={c.generation.manual}
              onChange={(v) =>
                change((d) => {
                  d.generation.manual = v;
                })
              }
            />
          </div>
        )}
        {c.generation.manual && (
          <Field
            label="Примечание к ручному вводу (необязательно)"
            value={c.generation.manualReason}
            onChange={(s) =>
              change((d) => {
                d.generation.manualReason = s;
              })
            }
          />
        )}
        <div className="table-scroll">
          <table className="trait-table">
            <thead>
              <tr>
                <th>Черта</th>

                <th>Исходное значение</th>
                {!creation && (
                  <>
                    <th>Постоянное изменение</th>
                    <th>Временное изменение</th>
                  </>
                )}
                <th>Текущая</th>
                <th>Характеристика</th>
              </tr>
            </thead>
            <tbody>
              {traits.map((t) => (
                <tr key={t}>
                  <th>{traitNames[t]}</th>
                  <td>
                    <Num
                      label={traitNames[t]}
                      value={c.traits.base[t]}
                      min={c.generation.manual ? 0 : 2}
                      max={c.generation.manual ? 999 : 12}
                      onChange={(n) =>
                        change((d) => {
                          d.traits.base[t] = n;
                        })
                      }
                      disabled={creation && !c.generation.manual}
                    />
                  </td>
                  {!creation && (
                    <>
                      <td>
                        <Num
                          label={`Постоянное изменение: ${traitNames[t]}`}
                          value={c.traits.permanent[t]}
                          step="any"
                          onChange={(n) => change((d) => changeTrait(d, t, n))}
                        />
                      </td>
                      <td>
                        <Num
                          label={`Временное изменение: ${traitNames[t]}`}
                          value={c.traits.temporary[t]}
                          step="any"
                          onChange={(n) =>
                            change((d) => {
                              d.traits.temporary[t] = n;
                            })
                          }
                        />
                      </td>
                    </>
                  )}
                  <td className="numeric">
                    <strong>{current[t]}</strong>
                  </td>
                  <td>
                    {quality(current[t])}
                    {c.traits.ageLoss[t] > 0 && (
                      <small>
                        Возраст −{c.traits.ageLoss[t]}; постоянная{" "}
                        {permanent[t]}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <TraitRollHistory c={c} />
        <p className="hint">
          Исходные броски сохраняются отдельно. Числовые поправки Черт
          применяются только там, где их прямо задают правила.
          {(c.generation.strengthTraining?.levels ?? 0) > 0 &&
            ` Включая начальную тренировку Силы +${c.generation.strengthTraining!.levels} (${fmtDays(strengthTrainingDays(c))}).`}
        </p>
      </Section>
      <details className="section details" open={!creation}>
        <summary>Внешность, характер и предыстория</summary>
        <div className="fields two">
          <Field
            label="Внешнее описание"
            value={c.identity.description}
            onChange={(s) => edit("description", s)}
            multiline
          />
          <Field
            label="Характер"
            value={c.identity.personality}
            onChange={(s) => edit("personality", s)}
            multiline
          />
          <Field
            label="Предыстория"
            value={c.identity.background}
            onChange={(s) => edit("background", s)}
            multiline
          />
          <Field
            label="В чём откровенно плох"
            value={c.identity.weakness}
            onChange={(s) => edit("weakness", s)}
            multiline
          />
        </div>
      </details>
      {!creation && <OriginScreen c={c} change={change} notice={() => {}} />}
    </>
  );
}
export function OriginScreen({ c, change }: ScreenProps) {
  const row = ageRow(c.age),
    budget = educationBudget(c),
    required = ageLossRequired(c),
    allocated = sum(physicalTraits.map((t) => c.traits.ageLoss[t]));
  return (
    <Section title="Происхождение и возраст">
      {c.mode === "creation" && (
        <div className="toolbar">
          <button
            className="primary"
            disabled={!!c.generation.originRoll}
            onClick={() => change((d) => rollOrigin(d))}
          >
            Определить происхождение и возраст
          </button>
          <button
            disabled={
              c.generation.doubled ||
              (!c.generation.ageRoll && !c.generation.manual)
            }
            onClick={() => change((d) => doubleAge(d))}
          >
            Удвоить возраст один раз
          </button>
        </div>
      )}
      <div className="fields two">
        <Select
          label="Социальное происхождение"
          value={c.generation.origin}
          options={Object.entries(origins).map(([value, x]) => ({
            value,
            label: `${x.name} · ${monthText(x.months)}`,
          }))}
          onChange={(s) =>
            change((d) => {
              d.generation.origin = s as Origin;
            })
          }
          disabled={c.mode === "creation" && !c.generation.manual}
        />
        <Num
          label="Возраст, лет"
          value={c.age}
          min={0}
          step="any"
          disabled={c.mode === "creation" && !c.generation.manual}
          onChange={(n) =>
            change((d) => {
              d.age = n;
              if (d.mode === "creation")
                d.generation.baseAge = d.generation.doubled ? n / 2 : n;
            })
          }
        />
        {c.mode === "creation" && (
          <Num
            label="Время, когда обучение было невозможно, дней"
            value={c.generation.unavailableDays}
            min={0}
            onChange={(n) =>
              change((d) => {
                d.generation.unavailableDays = n;
              })
            }
          />
        )}
      </div>
      <p>
        {c.generation.originRoll && (
          <>Происхождение: {c.generation.originRoll.join(" + ")}. </>
        )}
        {c.generation.ageRoll && (
          <>
            Возраст: {c.generation.ageRoll.join(" + ")} + 18 ={" "}
            {c.generation.baseAge};{" "}
            {c.generation.doubled ? "возраст удвоен." : "без удвоения."}
          </>
        )}
      </p>
      {c.mode === "creation" && (
        <div className="ledger">
          <span>
            По происхождению <b>{fmtDays(budget.social)}</b>
          </span>
          <span>
            За возраст <b>+{fmtDays(budget.ageBonus)}</b>
          </span>
          <span>
            Доступно <b>{fmtDays(budget.total)}</b>
          </span>
        </div>
      )}
      {!row && (
        <p className="warning">
          Возраст вне таблицы 20–69: дальнейшее старение и его последствия
          определяет Рефери.
        </p>
      )}
      <h3>
        Возрастные потери: {allocated} из {required}
      </h3>
      <div className="fields three">
        {physicalTraits.map((t) => (
          <Num
            key={t}
            label={`Потеря: ${traitNames[t]}`}
            value={c.traits.ageLoss[t]}
            min={0}
            max={Math.max(0, c.traits.base[t] + c.traits.permanent[t] - 2)}
            onChange={(n) =>
              change((d) => {
                d.traits.ageLoss[t] = n;
              })
            }
          />
        ))}
      </div>
      <p className="hint">
        Указана суммарная потеря для текущего возраста. При переходе в новую
        возрастную строку распределяется только разница; строки не складываются.
      </p>
    </Section>
  );
}
