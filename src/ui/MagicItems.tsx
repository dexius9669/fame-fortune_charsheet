import { useState } from "react";
import type { Item } from "../model/character";
import { spellById } from "../data";
import {
  activeItems,
  canEquip,
  equip,
  itemDefinition,
  owned,
} from "../engine/equipment";
import {
  hasSorcery,
  amuletActions,
  linkedItemDescription,
  savingBonus,
  type SaveContext,
  itemProperties,
  magicDefinition,
  passiveDescription,
  refusesVoluntaryRemoval,
  releaseGreenTalisman,
} from "../engine/magic-items";
import {
  activateTalisman,
  applyAmuletProperty,
  activateRenewable,
  advancePreparation,
  arts,
  assistanceAvailable,
  interruptCast,
  itemPool,
  rechargeWard,
  stopItemEffect,
  strainLimit,
  triggerWard,
  useScroll,
} from "../engine/magic";
import {
  Check,
  Field,
  Rule,
  Section,
  Select,
  type ScreenProps,
} from "./shared";
import { roundText } from "./text";
import { ActiveEffects } from "./MagicEffects";
export function MagicItemCard({
  c,
  change,
  item,
  edit,
}: ScreenProps & { item: Item; edit?: React.ReactNode }) {
  const [chosen, setChosen] = useState(""),
    [target, setTarget] = useState(""),
    [releaseReason, setReleaseReason] = useState("");
  const definition = magicDefinition(item),
    properties = itemProperties(c, item),
    amuletChoices = amuletActions(c, item),
    property = properties.find((x) => x.id === chosen) ?? properties[0],
    p = item.magic,
    type = definition?.category ?? itemDefinition(item).category,
    available =
      item.location === "self" && item.status === "owned" && item.quantity > 0,
    hasPool =
      p.poolKind !== "none" || p.usesMax > 0 || p.gift === "Меч заклинаний";
  const full = definition?.body || p.notes || item.custom?.body || "",
    brief = full.split(/\n\s*\n/)[0];
  const worn = activeItems(c).some((x) => x.id === item.id),
    passive = passiveDescription(c, item);
  return (
    <article className="magic-item-card" data-magic-item={item.id}>
      <h3>{item.name}</h3>
      <p className="item-status">
        {type === "amulet"
          ? "Амулет · постоянное действие"
          : p.useKind === "talisman"
            ? "Талисман · требует пробуждения"
            : p.useKind === "scroll"
              ? "Свиток"
              : p.useKind === "potion"
                ? "Зелье"
                : p.gift || "Магический предмет"}
        {worn ? " · носится" : ""}
        {!available ? " · у другого носильщика или в хранилище" : ""}
      </p>
      {passive ? <p>{passive}</p> : brief && <p>{brief}</p>}
      {p.effectId === "Колокольчики" && (
        <Check
          label="Атакующее существо владеет магией"
          value={!!c.combat.attackerHasMagic}
          onChange={(v) =>
            change((d) => {
              d.combat.attackerHasMagic = v;
            })
          }
        />
      )}
      {canEquip(item) && (
        <button
          disabled={!available || (worn && refusesVoluntaryRemoval(c, item))}
          onClick={() =>
            change((d) => {
              equip(d, item.id, !worn);
              if (worn) stopItemEffect(d, item.id, "Предмет снят");
            })
          }
        >
          {worn
            ? "Снять"
            : type === "amulet"
              ? "Носить амулет"
              : p.useKind === "talisman"
                ? "Носить талисман"
                : "Использовать предмет"}
        </button>
      )}
      {worn && refusesVoluntaryRemoval(c, item) && (
        <details>
          <summary>Принудительное снятие · решение Рефери</summary>
          <Field
            label="Основание принудительного снятия"
            value={releaseReason}
            onChange={setReleaseReason}
          />
          <button
            disabled={!releaseReason.trim()}
            onClick={() =>
              change((d) => releaseGreenTalisman(d, item.id, releaseReason))
            }
          >
            Снять по решению Рефери
          </button>
        </details>
      )}
      {p.useKind === "talisman" &&
        available &&
        properties.some((x) => x.requiresContext) && (
          <Select
            label="Контекст применения талисмана"
            value=""
            onChange={(value) => {
              if (value)
                change((d) => {
                  d.combat.inEncounter = value === "encounter";
                });
            }}
            options={[
              { value: "", label: "Укажите контекст применения" },
              { value: "outside", label: "Вне схватки" },
              { value: "encounter", label: "Схватка идёт" },
            ]}
          />
        )}
      <details>
        <summary>Подробнее · полные свойства</summary>
        <Rule
          title="Свойства и ограничения по правилам"
          body={linkedItemDescription(item, property)}
          line={definition?.line ?? item.custom?.line}
        />
        {p.notes && p.notes !== full && (
          <Rule title="Сохранённые свойства предмета" body={p.notes} />
        )}
        <p>{item.notes}</p>
        {(p.B !== 0 ||
          p.M !== 0 ||
          p.intelligence > 0 ||
          p.will !== 0 ||
          p.gift ||
          p.affiliation ||
          p.ban ||
          p.purpose) && (
          <dl className="magic-parameters">
            {(p.B !== 0 || p.M !== 0) && (
              <>
                <dt>Б / М</dt>
                <dd>
                  {p.B} / {p.M}
                </dd>
              </>
            )}
            {p.gift && (
              <>
                <dt>Дар</dt>
                <dd>{p.gift}</dd>
              </>
            )}
            {(p.intelligence > 0 || p.will !== 0) && (
              <>
                <dt>Интеллект / Воля</dt>
                <dd>
                  {p.intelligence} / {p.will}
                </dd>
              </>
            )}
            {p.affiliation && (
              <>
                <dt>Принадлежность</dt>
                <dd>{p.affiliation}</dd>
              </>
            )}
            {p.ban && (
              <>
                <dt>Запрет</dt>
                <dd>{p.ban}</dd>
              </>
            )}
            {p.purpose && (
              <>
                <dt>Предназначение</dt>
                <dd>{p.purpose}</dd>
              </>
            )}
          </dl>
        )}
        {hasPool && (
          <p>
            {p.poolKind !== "none" || p.gift === "Меч заклинаний"
              ? `Отдельный запас Напряжения: ${p.poolUsed} / ${itemPool(c, item)}. Доступно: ${assistanceAvailable(c, item)}.`
              : `Применений с фиксированным поглощением: ${p.usesLeft} / ${p.usesMax}. Поглощение: ${p.absorbs}.`}{" "}
            Восстановление — после полноценного отдыха, если описание не
            устанавливает иное.
          </p>
        )}
        {p.formulaIds.length > 0 && (
          <p>
            Заключённые формулы:{" "}
            {p.formulaIds.map((id) => spellById[id]?.name ?? id).join(", ")}
          </p>
        )}
        {type === "armor" && p.M !== 0 && (
          <p>
            М защиты от Чар: {p.M}. Применимость физического БЗ определяется
            доспехом.
          </p>
        )}
        {p.useKind === "potion" && (
          <p>Эффект и продолжительность — по полному описанию.</p>
        )}
      </details>
      {c.mode === "campaign" && amuletChoices.length > 0 && (
        <details>
          <summary>Применить свойство амулета</summary>
          <Select
            label="Свойство амулета"
            ariaLabel={`Свойство амулета: ${item.name}`}
            value={
              amuletChoices.some((x) => x.id === chosen)
                ? chosen
                : amuletChoices[0].id
            }
            onChange={setChosen}
            options={amuletChoices.map((x) => ({ value: x.id, label: x.name }))}
          />
          <Field label="Цель свойства" value={target} onChange={setTarget} />
          <p className="hint">
            Условия, время применения и сопротивление — в полном описании.
            Результат подтверждается отдельно с учётом решения Рефери.
          </p>
          <button
            disabled={!available || !worn}
            onClick={() =>
              change((d) =>
                applyAmuletProperty(
                  d,
                  item.id,
                  amuletChoices.find((x) => x.id === chosen)?.id ??
                    amuletChoices[0].id,
                  target,
                ),
              )
            }
          >
            Записать применение свойства
          </button>
        </details>
      )}
      {c.mode === "campaign" &&
        p.useKind === "talisman" &&
        properties.length > 0 && (
          <details className="magic-activation">
            <summary>Пробудить талисман</summary>
            <Select
              label="Свойство талисмана"
              ariaLabel={`Свойство талисмана: ${item.name}`}
              value={property?.id ?? ""}
              onChange={setChosen}
              options={properties.map((x) => ({ value: x.id, label: x.name }))}
            />
            <Field label="Цель" value={target} onChange={setTarget} />
            <p className="hint">
              Три раунда сосредоточения. Воздействие возникает после подготовки;
              сопротивление и исключения разрешает Рефери. Одновременно
              действует один пробуждённый талисман.
            </p>
            <div className="toolbar">
              <button
                disabled={
                  !available ||
                  !property ||
                  c.magic.preparation?.status === "preparing"
                }
                onClick={() =>
                  change((d) =>
                    activateTalisman(d, item.id, property.id, false, target),
                  )
                }
              >
                Пробудить · 3 раунда
              </button>
              {hasSorcery(c) && (
                <button
                  disabled={
                    !available ||
                    !property ||
                    c.magic.preparation?.status === "preparing" ||
                    c.magic.strain + 2 > strainLimit(c)
                  }
                  onClick={() =>
                    change((d) =>
                      activateTalisman(d, item.id, property.id, true, target),
                    )
                  }
                >
                  Пробудить · 1 раунд и 2 Напряжения
                </button>
              )}
            </div>
          </details>
        )}
      {c.mode === "campaign" && (
        <div className="toolbar">
          {p.activeMode && (
            <button onClick={() => change((d) => stopItemEffect(d, item.id))}>
              Прекратить воздействие
            </button>
          )}
          {p.useKind === "scroll" &&
            p.formulaIds.map((id) => (
              <button
                key={id}
                disabled={
                  !available || !arts(c).some((x) => x.id === "sorcery")
                }
                onClick={() =>
                  change((d) =>
                    useScroll(
                      d,
                      item.id,
                      id,
                      p.formulaModes[id] ?? spellById[id].modes[0].cost,
                    ),
                  )
                }
              >
                Прочесть свиток: {spellById[id]?.name}
              </button>
            ))}
          {p.useKind === "renewable" &&
            p.formulaIds.map((id) => (
              <button
                key={id}
                disabled={!available}
                onClick={() =>
                  change((d) =>
                    activateRenewable(
                      d,
                      item.id,
                      id,
                      p.formulaModes[id] ?? spellById[id].modes[0].cost,
                    ),
                  )
                }
              >
                Активировать: {spellById[id]?.name} · 1 действие
              </button>
            ))}
          {p.useKind === "ward" && (
            <>
              <button
                disabled={!available || p.usesLeft < 1}
                onClick={() => change((d) => triggerWard(d, item.id))}
              >
                Учесть срабатывание охранного узора
              </button>
              <button
                disabled={!available || p.usesLeft > 0 || !arts(c).length}
                onClick={() => change((d) => rechargeWard(d, item.id))}
              >
                Возобновить узор · 1 Напряжение и 1 действие
              </button>
            </>
          )}
          {p.useKind === "potion" && (
            <button
              disabled={!available}
              onClick={() =>
                change((d) => {
                  const x = d.items.find((x) => x.id === item.id)!;
                  x.quantity--;
                  if (x.quantity <= 0) x.status = "used";
                })
              }
            >
              Выпить одну дозу · без собственного Напряжения
            </button>
          )}
        </div>
      )}
      {edit && (
        <details className="magic-advanced">
          <summary>Расширенное редактирование · по решению Рефери</summary>
          {edit}
        </details>
      )}
    </article>
  );
}
export function MagicItems(props: ScreenProps) {
  const c = props.c;
  const items = owned(props.c).filter((x) => x.magic.enchanted);
  const prep = props.c.magic.preparation;
  if (!items.length) return null;
  return (
    <Section title="Магические предметы">
      {prep?.itemId && (
        <div className="preparation">
          <h3>
            {props.c.items.find((x) => x.id === prep.itemId)?.name}:{" "}
            {prep.status === "preparing" ? "подготовка" : prep.status}
          </h3>
          <p>
            Осталось {roundText(prep.remaining)} · Цель:{" "}
            {prep.applicationTarget || prep.target || "не указана"}
          </p>
          {prep.status === "preparing" && (
            <div className="toolbar">
              <button
                onClick={() => props.change((d) => advancePreparation(d))}
              >
                Завершить раунд подготовки
              </button>
              <button onClick={() => props.change((d) => interruptCast(d))}>
                Попадание / прерывание
              </button>
              <button
                onClick={() =>
                  props.change((d) => interruptCast(d, "Отменено добровольно"))
                }
              >
                Отменить подготовку
              </button>
            </div>
          )}
        </div>
      )}
      <details>
        <summary>Спасброски и невосприимчивость носителя</summary>
        {(
          [
            ["general", "Прочие спасброски"],
            ["magic", "Чары"],
            ["dark-disaster", "Бедствия Тьмы"],
            ["lightning", "Молния"],
            ["weather", "Дождь, Ветер и магические бури"],
            ["poison", "Яд"],
            ["curse", "Проклятия и Порча"],
            ["soul", "Похищение души"],
            ["fear", "Страх"],
            ["madness", "Магическое Безумие"],
            ["illusion", "Обман восприятия"],
          ] as [SaveContext, string][]
        ).map(([context, label]) => {
          const save = savingBonus(c, context);
          return save.immune || save.bonus ? (
            <p key={context}>
              {label}: {save.immune ? "невосприимчивость" : `+${save.bonus}`}
            </p>
          ) : null;
        })}
        <p className="hint">
          Наибольшая применимая магическая прибавка; остальные поправки и
          исключения определяются правилами. Топаз не отменяет проверок
          Рассудка.
        </p>
      </details>
      {items.map((item) => (
        <MagicItemCard key={item.id} {...props} item={item} />
      ))}
      <ActiveEffects {...props} source="items" />
    </Section>
  );
}
