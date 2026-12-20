import {
  formatInheritanceSilver,
  inheritanceItems,
  inheritanceItemsMissing,
  inheritanceMoney,
  rollInheritance,
} from "../engine/inheritance";
import {
  ageDetermined,
  ageLossRequired,
  sum,
} from "../engine/core";
import { physicalTraits, type Item } from "../model/character";
import { itemDefinition } from "../engine/equipment/items";
import { Field, Section, type ScreenProps } from "./shared";

function inheritedItemText(item: Item) {
  const category = itemDefinition(item)?.category;
  if (category === "weapon") {
    const parts = [item.name, `Б ${item.magic.B}`];
    if (item.magic.gift) parts.push(`дар «${item.magic.gift}»`);
    return parts.join(" · ");
  }
  if (category === "armor" || category === "shield")
    return `${item.name} · М ${item.magic.M}`;
  return item.name;
}

export function Inheritance(props: ScreenProps) {
  const { c, change } = props;
  const required = ageLossRequired(c),
    allocated = sum(physicalTraits.map((t) => c.traits.ageLoss[t]));
  if (
    !c.generation.doubled ||
    !ageDetermined(c) ||
    allocated !== required
  )
    return null;
  const inheritance = c.generation.inheritance;
  const waiting = !!inheritance.pending && !inheritance.resolution.trim();
  const resolved = !!inheritance.pending && !!inheritance.resolution.trim();
  const items = inheritanceItems(c);
  const money = inheritanceMoney(c);
  return (
    <Section title="Наследство">
      {!inheritance.checked && (
        <button
          className="primary"
          disabled={!c.generation.doubled}
          onClick={() => change((d) => rollInheritance(d))}
        >
          Проверить наследство
        </button>
      )}
      {inheritance.checked && (
        <>
          <h3>
            {inheritance.received
              ? "Наследство получено"
              : waiting
                ? "Требуется решение Рефери"
                : "Наследства нет"}
          </h3>
          {inheritance.received && (
            <>
              {(money > 0 || items.length > 0) && (
                <ul className="inheritance-summary">
                  {money > 0 && <li>{formatInheritanceSilver(money)}</li>}
                  {items.map((item) => (
                    <li key={item.id}>{inheritedItemText(item)}</li>
                  ))}
                </ul>
              )}
              {inheritanceItemsMissing(c) && <p>См. Снаряжение</p>}
              <div className="fields two">
                <Field
                  label="Прежний владелец"
                  value={inheritance.owner}
                  onChange={(s) =>
                    change((d) => {
                      d.generation.inheritance.owner = s;
                    })
                  }
                />
                <Field
                  label="Обстоятельства получения"
                  value={inheritance.circumstances}
                  multiline
                  onChange={(s) =>
                    change((d) => {
                      d.generation.inheritance.circumstances = s;
                    })
                  }
                />
              </div>
            </>
          )}
          {!inheritance.received && inheritance.pending && (
            <div className="warning">
              <p>
                {resolved ? "Решение Рефери записано" : inheritance.pending}
              </p>
              <Field
                label="Решение Рефери по исключению наследства"
                value={inheritance.resolution}
                multiline
                onChange={(s) =>
                  change((d) => {
                    d.generation.inheritance.resolution = s;
                  })
                }
              />
            </div>
          )}
        </>
      )}
    </Section>
  );
}
