import { useState } from "react";
import type { DurationKind } from "../engine/magic-items";
import {
  advanceTime,
  assistanceAvailable,
  endEncounter,
  endMagicEffect,
  ensurePreparationEffect,
  payMaintenance,
  resolveMagicEffect,
  strainLimit,
  type MagicEffect,
} from "../engine/magic";
import { activeItems } from "../engine/equipment";
import { dayText, hourText, minuteText, numberText, roundText } from "./text";
import { Field, Num, Rule, Section, Select, type ScreenProps } from "./shared";
export function effectDurationText(e: MagicEffect) {
  const n = Math.max(0, e.remaining ?? 0);
  return e.durationKind === "rounds"
    ? roundText(n)
    : e.durationKind === "minutes"
      ? minuteText(n)
      : e.durationKind === "hours"
        ? hourText(n)
        : e.durationKind === "days"
          ? dayText(n)
          : ({
              encounter: "до конца схватки",
              concentration: "пока сохраняется сосредоточение",
              condition: "пока выполняется условие",
              permanent: "постоянное воздействие",
              instant: "мгновенное воздействие",
            }[e.durationKind ?? "condition"] ?? "по описанию");
}
function EffectRow({ c, change, e }: ScreenProps & { e: MagicEffect }) {
  const [result, setResult] = useState(""),
    [kind, setKind] = useState<DurationKind>(e.durationKind ?? "condition"),
    [amount, setAmount] = useState(e.remaining ?? 1),
    [support, setSupport] = useState("");
  return (
    <article className="active-effect" data-effect={e.id}>
      <h3>{e.name}</h3>
      <p>
        {e.target || "Цель не указана"} ·{" "}
        {e.status === "pending"
          ? "Ожидает разрешения результата"
          : e.active
            ? `Осталось: ${effectDurationText(e)}`
            : e.status === "resisted"
              ? "Не подействовало"
              : `Воздействие окончено${e.result ? ": " + e.result : ""}`}
      </p>
      {e.active &&
        e.maintenancePerRound !== undefined &&
        e.maintenancePerRound > 0 && (
          <p>
            Поддержание: {e.maintenancePerRound} Напряжения за раунд · Свободно:{" "}
            {numberText(Math.max(0, strainLimit(c) - c.magic.strain))}.
          </p>
        )}
      {e.active && !e.sourceItemId && e.baseCost > 0 && (
        <div className="maintenance">
          <p>
            Суточная стоимость поддержания: {e.baseCost}. Следующая оплата:{" "}
            {hourText(e.nextDueHour)}. При совпадении сроков сначала отдых,
            затем поддержание, затем новые добровольные расходы.
          </p>
          <Select
            label={`Помощь предмета при поддержании: ${e.name}`}
            value={support}
            onChange={setSupport}
            options={[
              { value: "", label: "Только собственное Напряжение" },
              ...activeItems(c)
                .filter(
                  (x) =>
                    assistanceAvailable(c, x) > 0 &&
                    Number.isFinite(assistanceAvailable(c, x)) &&
                    (x.magic.effectId || x.name) !== "Луна",
                )
                .map((x) => ({
                  value: x.id,
                  label: `${x.name} · доступно ${assistanceAvailable(c, x)}`,
                })),
            ]}
          />
          <button
            disabled={c.magic.timeHours < e.nextDueHour}
            onClick={() => change((d) => payMaintenance(d, e.id, support))}
          >
            Оплатить поддержание
          </button>
        </div>
      )}
      <details>
        <summary>Подробнее · условия и результат</summary>
        <Rule title="Описание воздействия" body={e.notes} />
        <Field
          label={`Результат: ${e.name}`}
          value={e.status === "pending" ? result : (e.result ?? "")}
          multiline
          onChange={(s) =>
            e.status === "pending"
              ? setResult(s)
              : change((d) => {
                  d.magic.effects.find((x) => x.id === e.id)!.result = s;
                })
          }
        />
        {e.status === "pending" && (
          <>
            <Select
              label={`Вид продолжительности: ${e.name}`}
              value={kind}
              onChange={(s) => setKind(s as DurationKind)}
              options={[
                ["rounds", "Раунды"],
                ["minutes", "Минуты"],
                ["hours", "Часы"],
                ["days", "Дни"],
                ["encounter", "До конца схватки"],
                ["concentration", "Сосредоточение"],
                ["condition", "По условию из описания"],
                ["permanent", "Постоянно"],
                ["instant", "Мгновенно"],
              ].map(([value, label]) => ({ value, label }))}
            />
            {["rounds", "minutes", "hours", "days"].includes(kind) && (
              <Num
                label={`Продолжительность: ${e.name}`}
                min={0}
                step="any"
                value={amount}
                onChange={setAmount}
              />
            )}
            <p className="micro">
              Уточняйте срок только по описанию выбранного свойства и решению
              Рефери.
            </p>
          </>
        )}
      </details>
      {e.status === "pending" && (
        <div className="toolbar">
          <button
            onClick={() =>
              change((d) =>
                resolveMagicEffect(d, e.id, true, result, {
                  kind,
                  amount: ["rounds", "minutes", "hours", "days"].includes(kind)
                    ? amount
                    : undefined,
                }),
              )
            }
          >
            Зафиксировать применение
          </button>
          <button
            onClick={() =>
              change((d) => resolveMagicEffect(d, e.id, false, result))
            }
          >
            Не подействовало / спасбросок успешен
          </button>
        </div>
      )}
      {e.active && (
        <button
          onClick={() =>
            change((d) =>
              endMagicEffect(
                d,
                e.id,
                e.canEnd
                  ? "Воздействие прекращено"
                  : "Окончание отмечено по правилам или решению Рефери",
              ),
            )
          }
        >
          {e.canEnd
            ? "Прекратить воздействие"
            : "Отметить окончание воздействия"}
        </button>
      )}
    </article>
  );
}
export function ActiveEffects(
  props: ScreenProps & { source?: "items" | "spells" },
) {
  const { c, change, source = "spells" } = props;
  const effects = c.magic.effects.filter((e) =>
    source === "items" ? !!e.sourceItemId : !e.sourceItemId,
  ),
    active = effects.filter((e) => e.active || e.status === "pending"),
    ended = effects.filter((e) => !e.active && e.status !== "pending"),
    oldPrep =
      source === "spells" &&
      c.magic.preparation?.status === "Завершено" &&
      !c.magic.preparation.effectCreated &&
      c.magic.preparation.formulaId;
  if (!effects.length && !oldPrep) return null;
  const content = (
    <>
      {oldPrep && (
        <button onClick={() => change((d) => ensurePreparationEffect(d))}>
          Записать результат завершённого сотворения
        </button>
      )}
      {active.map((e) => (
        <EffectRow {...props} key={e.id} e={e} />
      ))}
      {ended.length > 0 && (
        <details>
          <summary>Окончившиеся воздействия · {ended.length}</summary>
          {ended.map((e) => (
            <EffectRow {...props} key={e.id} e={e} />
          ))}
        </details>
      )}
      <details>
        <summary>Учёт игрового времени</summary>
        <p className="micro">
          Время всех воздействий продвигается совместно. Раунды подготовки
          отмечаются отдельно и сами по себе не списывают время действующих
          эффектов. Время браузера не используется.
        </p>
        <div className="toolbar">
          <button onClick={() => change((d) => advanceTime(d, 1 / 600))}>
            Учесть игровой раунд
          </button>
          <button onClick={() => change((d) => advanceTime(d, 1 / 60))}>
            Учесть игровую минуту
          </button>
          <button onClick={() => change((d) => endEncounter(d))}>
            Отметить конец схватки
          </button>
        </div>
      </details>
    </>
  );
  return source === "items" ? (
    <div className="item-effects">
      <h3>Действующие воздействия предметов</h3>
      {content}
    </div>
  ) : (
    <Section title="Действующие Чары">{content}</Section>
  );
}
