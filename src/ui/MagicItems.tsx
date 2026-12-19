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
  amuletActions,
  itemProperties,
  magicDefinition,
  passiveDescription,
  refusesVoluntaryRemoval,
  releaseGreenTalisman,
  linkedItemDescription,
} from "../engine/magic-items";
import {
  addMagicEffect,
  assistanceAvailable,
  itemPool,
  weaponDedicationSummary,
} from "../engine/magic";
import {
  Field,
  Rule,
  Section,
  Select,
  type ScreenProps,
} from "./shared";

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
    choices = properties.length ? properties : amuletChoices,
    chosenProperty =
      choices.find((x) => x.id === chosen) ?? choices[0],
    p = item.magic,
    type = definition?.category ?? itemDefinition(item).category,
    available =
      item.location === "self" && item.status === "owned" && item.quantity > 0,
    separatePool =
      p.poolKind !== "none" ||
      p.gift === "Меч заклинаний" ||
      (p.effectId === "Жёлтый" && p.activeMode === "yellow"),
    hasPool = separatePool || p.usesMax > 0;
  const full = definition?.body || p.notes || item.custom?.body || "",
    brief = full.split(/\n\s*\n/)[0],
    dedication = weaponDedicationSummary(item);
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
      {canEquip(item) && (
        <button
          disabled={!available || (worn && refusesVoluntaryRemoval(c, item))}
          onClick={() =>
            change((d) => {
              equip(d, item.id, !worn);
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
      {full && <Rule title="Полное описание" body={full} />}
      {(p.B !== 0 ||
        p.M !== 0 ||
        p.attack !== 0 ||
        p.defense !== 0 ||
        p.save !== 0 ||
        p.grantsDefense ||
        p.intelligence > 0 ||
        p.will !== 0 ||
        p.gift ||
        p.affiliation ||
        p.ban ||
        p.purpose ||
        p.owner ||
        p.material ||
        hasPool ||
        p.formulaIds.length > 0 ||
        p.dedicationTarget ||
        p.household ||
        p.householdWater ||
        item.notes ||
        (p.notes && p.notes !== full)) && (
        <details>
          <summary>Особые свойства предмета</summary>
          {p.notes && p.notes !== full && (
            <Rule title="Сохранённые свойства предмета" body={p.notes} />
          )}
          <p>{item.notes}</p>
          {(p.B !== 0 ||
            p.M !== 0 ||
            p.attack !== 0 ||
            p.defense !== 0 ||
            p.save !== 0 ||
            p.intelligence > 0 ||
            p.will !== 0 ||
            p.gift ||
            p.affiliation ||
            p.ban ||
            p.purpose ||
            p.owner ||
            p.material) && (
            <dl className="magic-parameters">
              {p.B !== 0 && (
                <>
                  <dt>Б</dt>
                  <dd>{p.B}</dd>
                </>
              )}
              {p.M !== 0 && (
                <>
                  <dt>М</dt>
                  <dd>{p.M}</dd>
                </>
              )}
              {p.attack !== 0 && (
                <>
                  <dt>Прибавка к БА</dt>
                  <dd>{p.attack}</dd>
                </>
              )}
              {p.defense !== 0 && (
                <>
                  <dt>Прибавка к БЗ</dt>
                  <dd>{p.defense}</dd>
                </>
              )}
              {p.save !== 0 && (
                <>
                  <dt>Прибавка к спасброскам</dt>
                  <dd>{p.save}</dd>
                </>
              )}
              {p.gift && (
                <>
                  <dt>Дар</dt>
                  <dd>{p.gift}</dd>
                </>
              )}
              {p.intelligence > 0 && (
                <>
                  <dt>Интеллект</dt>
                  <dd>{p.intelligence}</dd>
                </>
              )}
              {p.will !== 0 && (
                <>
                  <dt>Воля</dt>
                  <dd>{p.will}</dd>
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
              {p.material && (
                <>
                  <dt>Материал</dt>
                  <dd>{p.material}</dd>
                </>
              )}
              {p.owner && (
                <>
                  <dt>Прежний владелец</dt>
                  <dd>{p.owner}</dd>
                </>
              )}
            </dl>
          )}
          {p.grantsDefense && <p>Самостоятельно даёт право на БЗ.</p>}
          {dedication.dedicated && (
            <p>
              Посвящение против «{dedication.target}»: Б +{dedication.favored};
              против остальных: Б +{dedication.other}. Годовой учёт:{" "}
              {dedication.annualCost}
              {" "}(обычная прибавка {dedication.baseAnnualCost}).
            </p>
          )}
          {!dedication.dedicated && dedication.baseB > 0 && (
            <p>Годовой учёт прибавки Б: {dedication.annualCost}.</p>
          )}
          {p.household && (
            <p>
              <b>Бытовое зачарование:</b> {p.household}
            </p>
          )}
          {itemDefinition(item).id === "waterskin" && p.householdWater && (
            <p>
              <b>Бытовое зачарование:</b> бурдюк вмещает два дневных запаса
              воды вместо одного.
            </p>
          )}
          {hasPool && (
            <p>
              {separatePool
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
        </details>
      )}
      {c.mode === "campaign" && choices.length > 0 && (
        <details>
          <summary>Свойства и применение · вручную</summary>
          <Select
            label="Активное свойство предмета (вручную)"
            value={
              choices.some((x) => x.id === p.activeMode) ? p.activeMode : ""
            }
            onChange={(v) =>
              change((d) => {
                d.items.find((x) => x.id === item.id)!.magic.activeMode = v;
              })
            }
            options={[
              { value: "", label: "Не отмечено" },
              ...choices.map((x) => ({
                value: x.id,
                label: x.name,
              })),
            ]}
          />
          <Select
            label="Свойство для записи воздействия"
            ariaLabel={`Свойство предмета: ${item.name}`}
            value={chosenProperty?.id ?? ""}
            onChange={setChosen}
            options={choices.map((x) => ({ value: x.id, label: x.name }))}
          />
          <Field label="Цель свойства" value={target} onChange={setTarget} />
          <p className="hint">
            Условия, время применения, сопротивление и окончание определяет
            Рефери. Запись ниже добавляет воздействие в простой список.
          </p>
          <button
            disabled={!available || !worn || !chosenProperty}
            onClick={() =>
              change((d) => {
                if (!chosenProperty) return;
                const id = addMagicEffect(
                  d,
                  item.name + " · " + chosenProperty.name,
                );
                const effect = d.magic.effects.find((x) => x.id === id)!;
                effect.target = target || "Не указана";
                effect.notes = linkedItemDescription(item, chosenProperty);
              })
            }
          >
            Записать воздействие вручную
          </button>
        </details>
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
  const items = owned(props.c).filter((x) => x.magic.enchanted);
  if (!items.length) return null;
  return (
    <Section title="Магические предметы">
      {items.map((item) => (
        <MagicItemCard key={item.id} {...props} item={item} />
      ))}
    </Section>
  );
}
