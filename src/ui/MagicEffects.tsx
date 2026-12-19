import { useState } from "react";
import { preparationStatus } from "../model/preparation";
import { preparationStatusText } from "../presentation/preparation";
import { magicDefinition, type DurationKind } from "../engine/magic-items";
import {
  advanceTime,
  assistanceAvailable,
  endMagicEffect,
  maintenanceCost,
  maintenanceNextCost,
  maintenanceSupport,
  planMaintenance,
  declineMaintenance,
  payMaintenance,
  pendingMagicEvents,
  resolveMagicEffect,
  recordEmeraldProfit,
  resolveResistance,
  restoreMindControl,
  setUndeadControlCount,
  releaseUndeadTarget,
  reviewLegacyEffect,
  reviewLegacyPreparation,
  type MagicEffect,
} from "../engine/magic";
import { spellById } from "../data";
import { count, dayText, hourText, minuteText, roundText } from "./text";
import {
  Check,
  Field,
  Num,
  Rule,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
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
function until(hours: number) {
  const n = Math.max(0, hours);
  return n >= 24
    ? dayText(n / 24)
    : n >= 1
      ? hourText(n)
      : n >= 1 / 60
        ? minuteText(n * 60)
        : roundText(n * 600);
}
const durations = [
  ["rounds", "Раунды"],
  ["minutes", "Минуты"],
  ["hours", "Часы"],
  ["days", "Дни"],
  ["encounter", "До конца схватки"],
  ["concentration", "Сосредоточение"],
  ["condition", "По условию из описания"],
  ["permanent", "Постоянно"],
  ["instant", "Мгновенно"],
].map(([value, label]) => ({ value, label }));
function EffectRow({ c, change, e }: ScreenProps & { e: MagicEffect }) {
  const controlledElsewhere = new Set(
    c.magic.effects
      .filter(
        (x) =>
          x.id !== e.id &&
          spellById[x.formulaId]?.name === "Управление мёртвыми" &&
          (x.active ||
            ["active", "pending", "due", "suspended"].includes(x.status ?? "")),
      )
      .flatMap((x) => (x.undeadTargets ?? []).map((t) => t.animationEffectId))
      .filter((x): x is string => !!x),
  );
  const legacyAnimationCandidates = c.magic.effects.filter(
    (x) =>
      x.id !== e.id &&
      spellById[x.formulaId]?.name === "Оживление мёртвых" &&
      (x.active || x.status === "active") &&
      !controlledElsewhere.has(x.id),
  );
  const legacyAnimationHint =
    e.animationEffectId &&
    legacyAnimationCandidates.some((x) => x.id === e.animationEffectId)
      ? [e.animationEffectId]
      : [];
  const [result, setResult] = useState(""),
    [profit, setProfit] = useState(0),
    [kind, setKind] = useState<DurationKind>(e.durationKind ?? "condition"),
    [amount, setAmount] = useState(e.remaining ?? 0),
    [support, setSupport] = useState(e.maintenance?.supportId ?? ""),
    [distance, setDistance] = useState(0),
    [confirmed, setConfirmed] = useState(false),
    [reason, setReason] = useState(""),
    [age, setAge] = useState(0),
    [due, setDue] = useState(
      Math.max(0, (e.nextDueHour ?? c.magic.timeHours) - c.magic.timeHours),
    ),
    [saveDue, setSaveDue] = useState(0),
    [link, setLink] = useState<"active" | "suspended" | "broken">("suspended"),
    [application, setApplication] = useState<"combat" | "sails">("combat"),
    [failures, setFailures] = useState(0),
    [permanent, setPermanent] = useState(false),
    [legacyAnimationIds, setLegacyAnimationIds] =
      useState<string[]>(legacyAnimationHint),
    [undeadCount, setUndeadCount] = useState(e.targetCount ?? 1);
  const formula = spellById[e.formulaId];
  const formulaName = formula?.name;
  const sourceItem = c.items.find((x) => x.id === e.sourceItemId);
  const referenceBody =
    formula?.body ?? (sourceItem && magicDefinition(sourceItem)?.body) ?? e.notes;
  const isMind = formulaName === "Подчинение разума",
    hasResistance = isMind || formulaName === "Преследование",
    isWind = ["Ветер", "Песня Ветра"].includes(formulaName ?? "");
  const m = e.maintenance,
    cost = maintenanceCost(c, e),
    nextCost = maintenanceNextCost(c, e),
    needsReview = !!e.reviewRequired?.length;
  const live = e.active || e.status === "due" || e.status === "suspended";
  const helpers = maintenanceSupport(c, e),
    selectedSupport = helpers.some((x) => x.id === support) ? support : "";
  const competing =
    c.magic.effects.filter(
      (x) =>
        x.maintenance &&
        (x.active || x.status === "due") &&
        x.nextDueHour === e.nextDueHour,
    ).length > 1;
  return (
    <article className="active-effect" data-effect={e.id}>
      <h3>{e.name}</h3>
      <p>Цель: {e.target || "Не указана"}.</p>
      <p>
        {needsReview
          ? "Старая запись требует уточнения по решению Рефери."
          : e.status === "pending"
            ? "Ожидает разрешения результата"
            : e.status === "due"
              ? "Наступил срок оплаты. Продвижение времени остановлено; воздействие ожидает решения."
              : e.linkState === "suspended"
                ? "Власть приостановлена. Цель действует свободно."
                : e.linkState === "broken"
                  ? "Связь окончательно разрушена."
                  : e.active
                    ? e.linkState === "active"
                      ? `Власть действует${e.resistance?.permanent ? ". Подчинение постоянное, поддержание обязательно" : ""}.`
                      : `Осталось: ${effectDurationText(e)}`
                    : e.status === "resisted"
                      ? "Не подействовало"
                      : `Воздействие окончено${e.result ? ": " + e.result : ""}`}
      </p>
      {!needsReview && live && m && formulaName === "Управление мёртвыми" && (
        <>
          {e.undeadTargets?.some((x) => x.animationEffectId) ? (
            <div className="undead-targets">
              {e.undeadTargets.map((t) => {
                const animation = c.magic.effects.find(
                  (x) => x.id === t.animationEffectId,
                );
                return (
                  <p key={t.id}>
                    {animation?.target || "Мертвец"} · запись{" "}
                    {t.animationEffectId?.slice(0, 8) ?? t.id.slice(0, 8)} ·
                    оплата через {until(t.nextDueHour - c.magic.timeHours)}{" "}
                    <button
                      className="text-button"
                      onClick={() =>
                        change((d) =>
                          releaseUndeadTarget(d, e.id, t.id, "Мертвец отпущен"),
                        )
                      }
                    >
                      Отпустить
                    </button>
                  </p>
                );
              })}
            </div>
          ) : (
            <Num
              label={`Мертвецов под контролем: ${e.target || e.name} (0 — отпустить всех)`}
              min={0}
              max={1000}
              value={e.targetCount ?? m.cost}
              onChange={(n) => change((d) => setUndeadControlCount(d, e.id, n))}
            />
          )}
        </>
      )}
      {!needsReview && live && m && (
        <div className="maintenance">
          <p>
            Поддержание:{" "}
            {cost === null
              ? "формула недоступна"
              : count(cost, "Напряжение", "Напряжения", "Напряжений")}{" "}
            {m.intervalHours === 24
              ? "каждые 24 часа"
              : m.intervalHours === 1
                ? "за каждый последующий час"
                : "за каждый раунд"}
            .
            {nextCost !== cost &&
              nextCost !== null &&
              ` Сумма ближайшего платежа: ${count(nextCost, "Напряжение", "Напряжения", "Напряжений")}.`}
            {e.status !== "suspended" &&
              ` Следующая оплата: ${m.pending ? "сейчас" : "через " + until(e.nextDueHour - c.magic.timeHours)}.`}
          </p>
          {e.status !== "suspended" && (
            <>
              {helpers.length > 0 && (
                <Select
                  label="Помощь предмета"
                  ariaLabel={`Помощь предмета при поддержании: ${e.name}`}
                  value={selectedSupport}
                  onChange={setSupport}
                  options={[
                    { value: "", label: "Только собственное Напряжение" },
                    ...helpers.map((x) => ({
                      value: x.id,
                      label: `${x.name} · доступно ${assistanceAvailable(c, x)}`,
                    })),
                  ]}
                />
              )}
              <Select
                label="Поддержание"
                ariaLabel={`Выбор поддержания: ${e.target}`}
                value={m.choice}
                onChange={(v) =>
                  change((d) =>
                    planMaintenance(
                      d,
                      e.id,
                      v as "ask" | "continue" | "stop",
                      selectedSupport,
                      m.order,
                    ),
                  )
                }
                options={[
                  {
                    value: "ask",
                    label: "Остановить время и запросить решение",
                  },
                  {
                    value: "continue",
                    label: "Поддерживать при наступлении срока",
                  },
                  { value: "stop", label: "Отказаться при наступлении срока" },
                ]}
              />
              {competing && (
                <Num
                  label="Очередность оплаты"
                  min={1}
                  value={(m.order ?? 0) + 1}
                  onChange={(n) =>
                    change((d) =>
                      planMaintenance(
                        d,
                        e.id,
                        m.choice,
                        selectedSupport,
                        n - 1,
                      ),
                    )
                  }
                />
              )}
              {m.choice === "continue" && helpers.length > 0 && (
                <button
                  onClick={() =>
                    change((d) =>
                      planMaintenance(
                        d,
                        e.id,
                        "continue",
                        selectedSupport,
                        m.order,
                      ),
                    )
                  }
                >
                  Сохранить помощь предмета
                </button>
              )}
              {m.pending && (
                <button
                  onClick={() =>
                    change((d) => payMaintenance(d, e.id, selectedSupport))
                  }
                >
                  Оплатить поддержание
                </button>
              )}
              <button
                onClick={() => change((d) => declineMaintenance(d, e.id))}
              >
                Отказаться от поддержания
              </button>
            </>
          )}
        </div>
      )}
      {!needsReview &&
        e.resistance &&
        !e.resistance.permanent &&
        e.linkState !== "broken" &&
        live && (
          <div className="resistance">
            <p>
              Следующая проверка сопротивления:{" "}
              {e.resistance.pending
                ? "сейчас"
                : "через " +
                  until(e.resistance.nextDueHour - c.magic.timeHours)}
              . Засчитано провалов: {e.resistance.failures}.
            </p>
            {e.resistance.pending && (
              <div className="toolbar">
                <button
                  onClick={() =>
                    change((d) => resolveResistance(d, e.id, true, result))
                  }
                >
                  Спасбросок успешен · разрушить связь
                </button>
                <button
                  onClick={() =>
                    change((d) => resolveResistance(d, e.id, false, result))
                  }
                >
                  Спасбросок провален
                </button>
              </div>
            )}
          </div>
        )}
      {!needsReview && e.linkState === "suspended" && (
        <div className="restoration">
          <p>
            Восстановление: 5 Напряжения, два раунда, расстояние до 48 м.
            Применяется множитель колдовской традиции.
          </p>
          {helpers.length > 0 && (
            <Select
              label="Помощь предмета"
              ariaLabel={`Помощь предмета при восстановлении: ${e.target}`}
              value={selectedSupport}
              onChange={setSupport}
              options={[
                { value: "", label: "Только собственное Напряжение" },
                ...helpers.map((x) => ({
                  value: x.id,
                  label: `${x.name} · доступно ${assistanceAvailable(c, x)}`,
                })),
              ]}
            />
          )}
          <Num
            label="Расстояние до цели"
            value={distance}
            min={0}
            max={48}
            onChange={setDistance}
          />
          <Check
            label="Цель и расстояние подтверждены Рефери"
            value={confirmed}
            onChange={setConfirmed}
          />
          <button
            disabled={!confirmed || !!e.resistance?.pending}
            onClick={() =>
              change((d) =>
                restoreMindControl(
                  d,
                  e.id,
                  distance,
                  confirmed,
                  selectedSupport,
                ),
              )
            }
          >
            Начать восстановление власти
          </button>
        </div>
      )}
      <details>
        <summary>Подробнее · условия и результат</summary>
        <Rule title="Описание воздействия" body={referenceBody} />
        {e.notes && e.notes !== referenceBody && (
          <Rule title="Заметки воздействия" body={e.notes} />
        )}
        <Field
          label="Результат"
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
        {(e.status === "pending" || needsReview) && (
          <>
            <Select
              label="Вид продолжительности"
              ariaLabel={`Вид продолжительности: ${e.name}`}
              value={kind}
              onChange={(s) => setKind(s as DurationKind)}
              options={durations}
            />
            {["rounds", "minutes", "hours", "days"].includes(kind) && (
              <Num
                label="Продолжительность"
                min={0}
                step="any"
                value={amount}
                onChange={setAmount}
              />
            )}
          </>
        )}
        {needsReview && (
          <>
            <p>
              {e.reviewRequired?.join(" ")} Исходные сведения сохранены; импорт
              не меняет расходы Напряжения.
            </p>
            <Field
              label="Основание уточнения старого воздействия"
              value={reason}
              onChange={setReason}
            />
            <Num
              label="Прошло часов с возникновения"
              min={0}
              max={c.magic.timeHours}
              value={age}
              onChange={setAge}
            />
            {isWind && (
              <Select
                label="Применение формулы"
                value={application}
                onChange={(v) => setApplication(v as "combat" | "sails")}
                options={[
                  { value: "combat", label: "В схватке" },
                  { value: "sails", label: "Для парусов" },
                ]}
              />
            )}
            {(isMind ||
              isWind ||
              !!e.maintenancePerRound ||
              formulaName === "Управление мёртвыми") && (
              <Num
                label="Часов до следующей оплаты"
                value={due}
                min={0}
                step="any"
                onChange={setDue}
              />
            )}
            {formulaName === "Управление мёртвыми" && (
              <>
                <p className="hint">
                  Выберите конкретные записи «Оживления мёртвых», которые
                  подчиняет контроль. Прежняя связь показана только как
                  подсказка и требует подтверждения.
                </p>
                {e.animationEffectId && !legacyAnimationHint.length && (
                  <p className="hint">
                    Прежняя запись связи недоступна; выберите записи вручную.
                  </p>
                )}
                {legacyAnimationCandidates.map((animation) => (
                  <Check
                    key={animation.id}
                    label={`${animation.target || "Мертвец"} · запись ${animation.id.slice(0, 8)}${animation.id === e.animationEffectId ? " · прежняя подсказка" : ""}`}
                    value={legacyAnimationIds.includes(animation.id)}
                    onChange={(v) =>
                      setLegacyAnimationIds(
                        v
                          ? [...legacyAnimationIds, animation.id]
                          : legacyAnimationIds.filter(
                              (id) => id !== animation.id,
                            ),
                      )
                    }
                  />
                ))}
                {!legacyAnimationIds.length && (
                  <Num
                    label="Мертвецов без привязанной записи оживления"
                    value={undeadCount}
                    min={1}
                    max={1000}
                    onChange={setUndeadCount}
                  />
                )}
              </>
            )}
            {hasResistance && (
              <>
                {isMind && (
                  <Select
                    label="Состояние прежней связи"
                    value={link}
                    onChange={(v) => setLink(v as typeof link)}
                    options={[
                      { value: "active", label: "Власть действует" },
                      { value: "suspended", label: "Власть приостановлена" },
                      { value: "broken", label: "Связь разрушена" },
                    ]}
                  />
                )}
                <Num
                  label="Часов до следующего спасброска"
                  min={0}
                  value={saveDue}
                  onChange={setSaveDue}
                />
                <Num
                  label="Засчитанные провалы спасбросков"
                  min={0}
                  value={failures}
                  onChange={setFailures}
                />
                <Check
                  label="Постоянное подчинение подтверждено Рефери"
                  value={permanent}
                  onChange={setPermanent}
                />
              </>
            )}
            <button
              disabled={!reason.trim()}
              onClick={() =>
                change((d) =>
                  reviewLegacyEffect(d, e.id, reason, {
                    kind,
                    remaining: ["rounds", "minutes", "hours", "days"].includes(
                      kind,
                    )
                      ? amount
                      : undefined,
                    onsetHour: Math.max(0, d.magic.timeHours - age),
                    nextDueHour: d.magic.timeHours + due,
                    nextSaveHour: d.magic.timeHours + saveDue,
                    application,
                    linkState: link,
                    failures,
                    permanent,
                    undeadCount:
                      formulaName === "Управление мёртвыми" &&
                      !legacyAnimationIds.length
                        ? undeadCount
                        : undefined,
                    animationIds:
                      formulaName === "Управление мёртвыми"
                        ? legacyAnimationIds
                        : undefined,
                  }),
                )
              }
            >
              Уточнить старое воздействие
            </button>
          </>
        )}
      </details>
      {e.status === "pending" && e.property === "profit" && e.sourceItemId && (
        <Num
          label="Дополнительная прибыль Изумруда, серебряные"
          value={profit}
          min={0}
          onChange={setProfit}
        />
      )}
      {e.status === "pending" && !needsReview && (
        <div className="toolbar">
          <button
            onClick={() =>
              change((d) =>
                e.property === "profit" && e.sourceItemId
                  ? recordEmeraldProfit(d, e.id, profit, result)
                  : resolveMagicEffect(d, e.id, true, result, {
                      kind,
                      amount: ["rounds", "minutes", "hours", "days"].includes(
                        kind,
                      )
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
      {(e.active || e.status === "suspended" || e.status === "due") && (
        <button
          onClick={() =>
            change((d) =>
              endMagicEffect(
                d,
                e.id,
                e.linkState
                  ? "Связь окончательно разрушена: " +
                      (result ||
                        "по решению Рефери; Снятие чар, Рассеивание магии или оберег")
                  : "Воздействие прекращено",
              ),
            )
          }
        >
          {e.linkState
            ? "Отметить окончательное разрушение связи"
            : e.canEnd
              ? "Прекратить воздействие"
              : "Отметить окончание воздействия"}
        </button>
      )}
    </article>
  );
}
function LegacyPreparation({ c, change }: ScreenProps) {
  const [reason, setReason] = useState(""),
    [amount, setAmount] = useState(0),
    [kind, setKind] = useState<DurationKind>("minutes"),
    [decision, setDecision] = useState<"" | "interrupted" | "cancelled">("");
  const unknown =
    preparationStatus(c.magic.preparation)?.reason === "unknown-status";
  if (unknown)
    return (
      <details>
        <summary>Уточнить старую подготовку · решение Рефери</summary>
        <p>{preparationStatusText(c.magic.preparation)}.</p>
        <p>
          Уточните окончание этой записи. Напряжение, предметы, оставшееся время
          и журнал воздействий сохранятся.
        </p>
        <Select
          label="Состояние прежней подготовки"
          value={decision}
          onChange={(v) => setDecision(v as typeof decision)}
          options={[
            { value: "", label: "Выберите состояние" },
            { value: "interrupted", label: "Подготовка была прервана" },
            { value: "cancelled", label: "Подготовка была отменена" },
          ]}
        />
        <Field
          label="Основание решения Рефери"
          value={reason}
          onChange={setReason}
        />
        <button
          disabled={!reason.trim() || !decision}
          onClick={() =>
            change((d) =>
              reviewLegacyPreparation(
                d,
                reason,
                undefined,
                undefined,
                decision || undefined,
              ),
            )
          }
        >
          Зафиксировать состояние записи
        </button>
      </details>
    );
  return (
    <details>
      <summary>Уточнить старую подготовку · решение Рефери</summary>
      <p>
        Старое сохранение не доказывает момент завершения и обычный способ
        сотворения. Подтвердите их и оставшийся срок. Напряжение сохранится.
      </p>
      <Field
        label="Основание: подтверждено обычное сотворение"
        value={reason}
        onChange={setReason}
      />
      <Select
        label="Единица оставшейся продолжительности"
        value={kind}
        onChange={(v) => setKind(v as DurationKind)}
        options={durations}
      />
      <Num
        label="Осталось времени по решению Рефери"
        value={amount}
        min={0}
        onChange={setAmount}
      />
      <button
        disabled={!reason.trim()}
        onClick={() =>
          change((d) => reviewLegacyPreparation(d, reason, amount, kind))
        }
      >
        Подтвердить старое обычное сотворение
      </button>
    </details>
  );
}
export function ActiveEffects(props: ScreenProps) {
  const { c, change } = props;
  const [endedOpen, setEndedOpen] = useState(false);
  const [endedLimit, setEndedLimit] = useState(50);
  const effects = c.magic.effects,
    active = effects.filter(
      (e) =>
        e.active || ["pending", "suspended", "due"].includes(e.status ?? ""),
    ),
    activeSet = new Set(active),
    ended = effects.filter((e) => !activeSet.has(e)),
    oldPrep = c.magic.preparation?.reviewRequired;
  if (!effects.length && !oldPrep) return null;
  const content = (
    <>
      {oldPrep && <LegacyPreparation {...props} />}
      {pendingMagicEvents(c).length > 0 && (
        <p role="status">
          Продвижение времени остановлено до разрешения результата, оплаты или
          спасброска.
        </p>
      )}
      {active.map((e) => (
        <EffectRow {...props} key={e.id} e={e} />
      ))}
      {!!ended.length && (
        <details onToggle={(event) => setEndedOpen(event.currentTarget.open)}>
          <summary>Окончившиеся воздействия · {ended.length}</summary>
          {endedOpen && (
            <>
              {ended.slice(0, endedLimit).map((e) => (
                <EffectRow {...props} key={e.id} e={e} />
              ))}
              {ended.length > endedLimit && (
                <button onClick={() => setEndedLimit((n) => n + 50)}>
                  Показать ещё 50 воздействий
                </button>
              )}
            </>
          )}
        </details>
      )}
      <details>
        <summary>Учёт игрового времени</summary>
        <div className="toolbar">
          <button onClick={() => change((d) => advanceTime(d, 1 / 600))}>
            Учесть игровой раунд
          </button>
          <button onClick={() => change((d) => advanceTime(d, 1 / 60))}>
            Учесть игровую минуту
          </button>
          <button onClick={() => change((d) => advanceTime(d, 1))}>
            Учесть игровой час
          </button>
          <button onClick={() => change((d) => advanceTime(d, 24))}>
            Учесть игровые сутки
          </button>
        </div>
      </details>
    </>
  );
  return <Section title="Действующие воздействия">{content}</Section>;
}
