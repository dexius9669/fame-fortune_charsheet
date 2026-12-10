import { useState } from "react";
import { traits, traitNames } from "../model/character";
import { fatigueState, modifiers, plus, weakened } from "../engine/core";
import { attackProfile } from "../engine/combat";
import { educationResult } from "../engine/education";
import {
  addWounds,
  defense,
  healWounds,
  healthStatus,
  itemDefinition,
  useWeapon,
  ammunitionType,
  containerType,
  containerCount,
  containerCapacity,
  fillContainer,
  spendAmmunition,
  setWater,
  consumeSupply,
  owned,
  scores,
  type DefenseContext,
} from "../engine/equipment";
import { arts, knownSpells } from "../engine/magic";
import { Identity } from "./Identity";
import { Combat, Derived, Health } from "./Sheet";
import { Errors, Modal, Section, type ScreenProps } from "./shared";
import { LogisticsSummary } from "./Inventory";
import { characterWarnings } from "../engine/character";

const supplies = new Set([
  "torches",
  "oil",
  "ration",
  "ration-tinned",
  "waterskin",
  "arrows",
  "bolts",
  "stones",
  "javelins",
]);
export function Overview(
  props: ScreenProps & { openMagic: () => void; openInventory: () => void },
) {
  const { c, change, openMagic, openInventory } = props;
  const [editor, setEditor] = useState(""),
    [context, setContext] = useState<DefenseContext>("melee");
  const values = scores(c),
    education = educationResult(c),
    protection = defense(c, context);
  const weapons = owned(c).filter(
    (x) => itemDefinition(x).category === "weapon" && x.location === "self",
  );
  const stock = c.items.filter(
    (x) =>
      x.location === "self" &&
      ["owned", "used"].includes(x.status) &&
      supplies.has(itemDefinition(x).id),
  );
  const activeConditions = c.vitals.conditions.filter((x) => x.active),
    state = modifiers(c);
  const professions = education.entries
    .filter((x) => x.complete && x.course.category === "Профессии")
    .map((x) => x.course.name);
  return (
    <>
      <div className="play-heading">
        <p>
          {professions.join(" · ") || "Искатель приключений"} · {c.age} лет
        </p>
        <button className="text-button" onClick={() => setEditor("identity")}>
          Изменить общие сведения
        </button>
      </div>
      <div className="trait-ribbon">
        {traits.map((t) => (
          <div key={t}>
            <small>{traitNames[t]}</small>
            <b>{values[t]}</b>
          </div>
        ))}
      </div>
      <div className="play-actions" aria-label="Быстрые действия">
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
        <button onClick={() => setEditor("health")}>Состояние и отдых</button>
        <button onClick={openInventory}>Экипировать / предметы</button>
        {arts(c).length > 0 && (
          <button onClick={openMagic}>
            Применить формулу · {knownSpells(c).length}
          </button>
        )}
      </div>
      <Section
        title="Состояние"
        aside={
          <button className="text-button" onClick={() => setEditor("health")}>
            Добавить состояние
          </button>
        }
      >
        <p>
          {healthStatus(c)} ·{" "}
          {["Отдохнувший", "Утомлённый", "Изнурённый"][fatigueState(c)]}
          {weakened(c)
            ? " · Ослаблен: −2 к применимым действиям, скорость не быстрее половины"
            : ""}
        </p>
        {activeConditions.length > 0 && (
          <ul className="active-conditions">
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
        {state.physical !== 0 && (
          <p className="warning">
            Текущая поправка к физическим действиям: {plus(state.physical)}. Уже
            учтена в Броске Атаки.
          </p>
        )}
      </Section>
      <Section
        title="Оружие"
        aside={
          <button className="text-button" onClick={() => setEditor("combat")}>
            Подробнее о бое
          </button>
        }
      >
        <p className="hint">
          Бросок Атаки: 2к6 + поправка, успех на 8+. Боевые свойства зависят от
          оружия и подготовки.
        </p>
        <div className="play-weapons">
          {weapons.map((x) => {
            const p = attackProfile(c, x),
              def = itemDefinition(x);
            return (
              <article className="play-weapon" key={x.id}>
                <div>
                  <h3>
                    {x.name}
                    {x.primary ? " · основное" : ""}
                    {(
                      c.combat.activeWeaponId === undefined
                        ? x.primary
                        : c.combat.activeWeaponId === x.id
                    )
                      ? " · используется"
                      : ""}
                  </h3>
                  <small>
                    {def.twoHanded || x.hands === "two"
                      ? "Двуручный хват"
                      : "Одноручный хват"}
                    {p.advantages
                      ? " · особые преимущества доступны"
                      : " · особые преимущества ограничены"}
                  </small>
                </div>
                <div>
                  <b>
                    {p.canAttack
                      ? `БА ${plus(p.modifier)}`
                      : "Уточните профиль / состояние"}
                  </b>
                  <small>
                    {p.wounds
                      ? `${p.wounds} ранений при обычном попадании`
                      : "Приём без ранений"}
                  </small>
                </div>
                {(c.combat.activeWeaponId === undefined
                  ? !x.primary
                  : c.combat.activeWeaponId !== x.id) && (
                  <button
                    aria-label={`Использовать: ${x.name}`}
                    onClick={() => change((d) => useWeapon(d, x.id))}
                  >
                    Использовать
                  </button>
                )}
                {def.ranged && (
                  <button
                    aria-label={`Выстрелить: ${x.name}`}
                    disabled={
                      !c.items.some(
                        (v) =>
                          v.status === "owned" &&
                          v.quantity > 0 &&
                          v.location === "self" &&
                          ammunitionType(v) ===
                            (def.training === "crossbow"
                              ? "bolts"
                              : def.training === "sling"
                                ? "stones"
                                : "arrows"),
                      )
                    }
                    onClick={() =>
                      change((d) => {
                        useWeapon(d, x.id);
                        spendAmmunition(
                          d,
                          def.training === "crossbow"
                            ? "bolts"
                            : def.training === "sling"
                              ? "stones"
                              : "arrows",
                        );
                      })
                    }
                  >
                    Выстрелить
                  </button>
                )}
                <details>
                  <summary>Расчёт и свойства</summary>
                  <p>{p.detail}</p>
                  <p>{def.body}</p>
                </details>
              </article>
            );
          })}
        </div>
        {!weapons.length && (
          <p>
            Оружия при себе пока нет. Добавьте или экипируйте его в имуществе.
          </p>
        )}
      </Section>
      <Section title="Защита">
        <div
          className="filter-tabs"
          role="group"
          aria-label="Применимость защиты"
        >
          {(
            [
              ["melee", "Ближняя атака"],
              ["heavy", "Тяжёлое оружие"],
              ["ranged", "Стрельба"],
              ["piercing-close", "Бронебойное вблизи"],
              ["special-piercing", "Особое пробитие"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={context === id}
              onClick={() => setContext(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="defense-value">
          <b>
            {protection.right
              ? `Бросок Защиты ${plus(protection.modifier)}`
              : "Нет применимого Броска Защиты"}
          </b>
          {protection.right ? " · 2к6, успех на 9+" : ""}
        </p>
        <details>
          <summary>Условия и расчёт защиты</summary>
          <p>{protection.detail}</p>
          <p>
            Наибольшая применимая магическая прибавка к спасброску:{" "}
            {plus(protection.magicSave)}.
          </p>
        </details>
      </Section>
      <LogisticsSummary c={c} />
      {owned(c)
        .filter((x) => x.location === "self" && containerType(x))
        .map((x) => (
          <div className="supply-row" key={x.id}>
            <span>
              {x.name}: {containerCount(c, x.id)}/{containerCapacity(x)}
            </span>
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
              Пополнить {containerType(x) === "arrows" ? "колчан" : "чехол"}
            </button>
            <button onClick={openInventory}>Переложить / источники</button>
          </div>
        ))}
      {stock.length > 0 && (
        <Section title="Припасы под рукой">
          <div className="supplies-list">
            {stock.map((x) => {
              const water = itemDefinition(x).id === "waterskin",
                available =
                  x.quantity > 0 && x.status === "owned" && (!water || x.full);
              return (
                <div key={x.id} className="supply-row">
                  <span>
                    <b>{x.name}</b>
                    <small>
                      {water
                        ? x.full
                          ? `Полных: ${x.quantity}`
                          : `Пустых: ${x.quantity}`
                        : `Осталось единиц: ${x.quantity}${x.containerId ? " · в ёмкости" : " · личный запас"}`}
                    </small>
                  </span>
                  <div className="toolbar">
                    <button
                      disabled={!available}
                      aria-label={`Израсходовать: ${x.name}`}
                      onClick={() => change((d) => consumeSupply(d, x.id))}
                    >
                      {water ? "Выпить" : "−1"}
                    </button>
                    <button
                      aria-label={`Пополнить: ${x.name}`}
                      onClick={() =>
                        change((d) => {
                          const item = d.items.find((v) => v.id === x.id)!;
                          if (water) setWater(d, item.id, 1);
                          else {
                            item.quantity++;
                            item.status = "owned";
                          }
                        })
                      }
                    >
                      {water ? "Наполнить" : "+1"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="micro">
            Пополнение фиксирует полученные припасы. Покупки и их стоимость
            учитываются в имуществе.
          </p>
        </Section>
      )}
      <Errors errors={characterWarnings(c)} title="Условия снаряжения" />
      <details className="section details">
        <summary>Знания, биография и заметки</summary>
        <p>{c.identity.background || "Предыстория пока не записана."}</p>
        <p>
          {education.entries
            .map((x) => x.course.name + (x.complete ? "" : " (не завершено)"))
            .join(" · ") || "Курсы не выбраны"}
        </p>
        <p>{c.identity.notes}</p>
        <button onClick={() => setEditor("identity")}>
          Изменить Черты и биографию
        </button>
        <button onClick={() => setEditor("derived")}>
          Расчёты и особые изменения пределов
        </button>
      </details>
      {editor && (
        <Modal
          title={
            {
              health: "Состояние, ранения и отдых",
              combat: "Боевые показатели и условия",
              identity: "Черты и общие сведения",
              derived: "Расчёты и решения Рефери",
            }[editor] ?? editor
          }
          close={() => setEditor("")}
        >
          {editor === "health" && <Health {...props} />}
          {editor === "combat" && <Combat {...props} />}
          {editor === "identity" && <Identity {...props} />}
          {editor === "derived" && <Derived {...props} />}
        </Modal>
      )}
    </>
  );
}
