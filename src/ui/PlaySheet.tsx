import { MagicItems } from "./MagicItems";
import { ActiveEffects } from "./MagicEffects";
import { useState } from "react";
import { traits, traitNames } from "../model/character";
import { fatigueState, plus, weakened } from "../engine/core";
import {
  addWounds,
  ammunitionType,
  containerCapacity,
  containerCount,
  containerType,
  consumeSupply,
  fillContainer,
  healWounds,
  healthStatus,
  inventoryName,
  itemDefinition,
  owned,
  scores,
  setWater,
} from "../engine/equipment";
import { beginEncounter, endEncounter } from "../engine/magic";
import { Identity } from "./Identity";
import { Checks } from "./Checks";
import { combatConditions, Derived, Health } from "./Sheet";
import { Armament } from "./Armament";
import { Errors, Modal, Section, type ScreenProps } from "./shared";
import { LogisticsSummary } from "./inventory/LogisticsSummary";
import { characterWarnings } from "../engine/character";
import { ReceiveStockButton } from "./StockControls";

const supplies = new Set([
  "torches",
  "oil",
  "ration",
  "ration-tinned",
  "fodder",
  "waterskin",
  "arrows",
  "bolts",
  "stones",
  "javelins",
]);

export function Overview(props: ScreenProps & { openInventory: () => void }) {
  const { c, change, openInventory } = props;
  const [editor, setEditor] = useState("");
  const [conditionId, setConditionId] = useState("");
  const values = scores(c);
  const stock = c.items.filter(
    (x) =>
      x.location === "self" &&
      ["owned", "used"].includes(x.status) &&
      (supplies.has(itemDefinition(x).id) || !!ammunitionType(x)),
  );
  const containers = owned(c).filter(
    (x) => x.location === "self" && containerType(x),
  );
  const activeConditions = c.vitals.conditions.filter((x) => x.active);
  const fixedConditions = combatConditions.filter((x) => c.combat[x.key]);
  const fatigue = ["Отдохнувший", "Утомлённый", "Изнурённый"][fatigueState(c)];

  return (
    <>
      <section className="trait-section" aria-labelledby="traits-heading">
        <div className="section-heading">
          <h2 id="traits-heading">Черты</h2>
          <button
            className="text-button"
            aria-label="Изменить Черты и общие сведения"
            onClick={() => setEditor("identity")}
          >
            Изменить
          </button>
        </div>
        <dl className="trait-table">
          {traits.map((t) => (
            <div className="trait-cell" key={t}>
              <dt className="trait-name">{traitNames[t]}</dt>
              <dd className="trait-value">{values[t]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Section
        title="Состояние"
        aside={
          <button
            className="text-button"
            onClick={() => {
              setConditionId("");
              setEditor("conditions");
            }}
          >
            Добавить состояние
          </button>
        }
      >
        <div className="state-row">
          <p className="state-line">
            <strong>{healthStatus(c)}</strong>
            <span>· {fatigue}</span>
            {weakened(c) && (
              <span>
                · Ослаблен: −2 к применимым действиям, скорость не быстрее
                половины
              </span>
            )}
          </p>
          <div className="context-actions" aria-label="Действия состояния">
            <button
              className="danger-button"
              onClick={() => change((d) => addWounds(d, 1))}
            >
              Ранение +1
            </button>
            <button
              disabled={c.vitals.wounds === 0 || healthStatus(c) === "Погиб"}
              onClick={() => change((d) => healWounds(d, 1))}
            >
              Лечение −1
            </button>
            <button onClick={() => setEditor("rest")}>Отдых и усталость</button>
            <button
              onClick={() =>
                change((d) =>
                  c.combat.inEncounter === true
                    ? endEncounter(d)
                    : beginEncounter(d),
                )
              }
            >
              {c.combat.inEncounter === true
                ? "Завершить схватку"
                : "Начать схватку"}
            </button>
          </div>
        </div>
        {(activeConditions.length > 0 || fixedConditions.length > 0) && (
          <ul className="active-conditions">
            {fixedConditions.map((x) => (
              <li key={x.key}>
                <b>{x.name}</b>
                <button
                  className="text-button"
                  aria-label={`Завершить состояние: ${x.name}`}
                  onClick={() =>
                    change((d) => {
                      d.combat[x.key] = false;
                    })
                  }
                >
                  Завершить
                </button>
              </li>
            ))}
            {activeConditions.map((x) => (
              <li key={x.id}>
                <b>{x.name}</b>
                {x.notes ? `: ${x.notes}` : ""}
                {x.action ? ` · действия ${plus(x.action)}` : ""}
                {x.physical ? ` · физические ${plus(x.physical)}` : ""}
                {x.defense ? ` · защита ${plus(x.defense)}` : ""}
                {x.speed < 1 ? ` · скорость ×${x.speed}` : ""}
                {x.blocksMagic ? " · подготовка магии недоступна" : ""}
                <button
                  className="text-button"
                  aria-label={`Изменить состояние: ${x.name}`}
                  onClick={() => {
                    setConditionId(x.id);
                    setEditor("conditions");
                  }}
                >
                  Изменить
                </button>
                <button
                  className="text-button"
                  aria-label={`Завершить состояние: ${x.name}`}
                  onClick={() =>
                    change((d) => {
                      d.vitals.conditions.find((v) => v.id === x.id)!.active =
                        false;
                    })
                  }
                >
                  Завершить
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Armament {...props} />

      <Checks c={c} />

      <Section
        title="Припасы"
        aside={
          <button className="text-button" onClick={openInventory}>
            Всё имущество
          </button>
        }
      >
        {containers.length > 0 && (
          <div className="supplies-list">
            {containers.map((x) => (
              <div className="supply-row" key={x.id}>
                <span className="supply-name">
                  <b>{x.name}</b>
                  <small>
                    {containerType(x) === "arrows" ? "стрелы" : "болты"}
                  </small>
                </span>
                <span className="supply-controls">
                  <b className="item-qty">
                    {containerCount(c, x.id)}/{containerCapacity(x)}
                  </b>
                  <button
                    disabled={
                      containerCount(c, x.id) >= containerCapacity(x) ||
                      !owned(c).some(
                        (v) =>
                          v.location === "self" &&
                          !v.containerId &&
                          ammunitionType(v) === containerType(x),
                      )
                    }
                    onClick={() => change((d) => fillContainer(d, x.id))}
                  >
                    Наполнить
                  </button>
                </span>
                <button className="text-button" onClick={openInventory}>
                  Переложить
                </button>
              </div>
            ))}
          </div>
        )}
        {stock.length > 0 ? (
          <div className="supplies-list">
            {stock.map((x) => {
              const water = itemDefinition(x).id === "waterskin",
                available =
                  x.quantity > 0 && x.status === "owned" && (!water || x.full),
                kind =
                  ammunitionType(x) === "bolts"
                    ? "болт"
                    : ammunitionType(x) === "arrows"
                      ? "стрела"
                      : inventoryName(x);
              return (
                <div className="supply-row" key={x.id}>
                  <span className="supply-name">
                    <b>{x.name}</b>
                    <small>
                      {water
                        ? x.full
                          ? "Полный"
                          : "Пустой"
                        : x.containerId
                          ? "в ёмкости"
                          : "при себе"}
                    </small>
                  </span>
                  <span className="supply-controls">
                    <button
                      aria-label={
                        water
                          ? "Выпить воду из бурдюка"
                          : `Израсходовать: ${kind}`
                      }
                      disabled={!available}
                      onClick={() => change((d) => consumeSupply(d, x.id))}
                    >
                      −
                    </button>
                    <b className="item-qty">{x.quantity}</b>
                    {water ? (
                      <button
                        aria-label="Наполнить бурдюк"
                        onClick={() => change((d) => setWater(d, x.id, 1))}
                      >
                        +
                      </button>
                    ) : (
                      <ReceiveStockButton c={c} change={change} id={x.id} />
                    )}
                  </span>
                  <button className="text-button" onClick={openInventory}>
                    Переложить
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          !containers.length && (
            <p className="empty">
              Припасов при себе нет. Запас воды, пищи и боеприпасов ведётся в
              имуществе.
            </p>
          )
        )}
        <p className="micro">
          «+» фиксирует фактически полученный предмет, а не покупку. Стоимость
          покупок учитывается в имуществе.
        </p>
      </Section>

      <LogisticsSummary c={c} />
      <Errors errors={characterWarnings(c)} title="Условия снаряжения" />

      <MagicItems {...props} />
      <ActiveEffects {...props} />
      <details className="section details">
        <summary>Биография и заметки</summary>
        <p>{c.identity.background || "Предыстория пока не записана."}</p>
        <p>{c.identity.notes}</p>
        <div className="toolbar">
          <button onClick={() => setEditor("identity")}>
            Изменить Черты и биографию
          </button>
          <button onClick={() => setEditor("derived")}>
            Особые изменения пределов
          </button>
        </div>
      </details>

      {editor && (
        <Modal
          title={
            {
              rest: "Отдых и усталость",
              conditions: conditionId
                ? "Изменить состояние"
                : "Добавить состояние",
              identity: "Черты и общие сведения",
              derived: "Изменения пределов по решению Рефери",
            }[editor] ?? editor
          }
          close={() => setEditor("")}
        >
          {editor === "rest" && <Health {...props} view="rest" />}
          {editor === "conditions" && (
            <Health {...props} view="conditions" conditionId={conditionId} />
          )}
          {editor === "identity" && <Identity {...props} />}
          {editor === "derived" && <Derived {...props} />}
        </Modal>
      )}
    </>
  );
}
