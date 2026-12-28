import { AppliedItemProperties } from "./AppliedItemProperties";
import { ActiveEffects } from "./MagicEffects";
import { useState, type ReactNode } from "react";
import { traits, traitNames } from "../model/character";
import { fatigueState, plus, weakenedActive, woundLimit } from "../engine/core";
import {
  addWounds,
  healWounds,
  healthStatus,
  scores,
  woundsWouldKill,
} from "../engine/equipment";
import { arts } from "../engine/magic";
import { Identity } from "./Identity";
import { Checks } from "./Checks";
import { combatConditions, Derived, Health } from "./Sheet";
import { Armament } from "./Armament";
import { Errors, Section, type ScreenProps } from "./shared";
import { characterWarnings } from "../engine/character";
import { SheetSupplies } from "./SheetSupplies";
import { SheetEducation } from "./SheetEducation";
import { SheetNotes } from "./SheetNotes";
import { numberText } from "./text";

/** Инлайн-редактор в раскрывающейся секции: содержимое монтируется только при открытии. */
function InlineDetails({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="section details"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{title}</summary>
      {open && children}
    </details>
  );
}

export function Overview(
  props: ScreenProps & { openInventory: () => void; openMagic?: boolean },
) {
  const { c, change, notice, openInventory, openMagic } = props;
  const [conditionId, setConditionId] = useState("");
  const [creatingEffect, setCreatingEffect] = useState(false);
  const values = scores(c);
  const activeConditions = c.vitals.conditions.filter((x) => x.active);
  const fixedConditions = combatConditions.filter((x) => c.combat[x.key]);
  const fatigue = ["Отдохнувший", "Утомлённый", "Изнурённый"][fatigueState(c)];
  const state = healthStatus(c),
    limit = woundLimit(c);
  const lethalWound = state !== "Погиб" && woundsWouldKill(c, 1);
  const hasStrainLimit = arts(c).length > 0;

  return (
    <>
      <section className="trait-section" aria-labelledby="traits-heading">
        <div className="section-heading">
          <h2 id="traits-heading">Черты</h2>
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

      {/* Редактор Черты и общих сведений инлайн: модалы на листе больше нет. */}
      <InlineDetails title="Черты и общие сведения">
        <Identity {...props} />
      </InlineDetails>

      <AppliedItemProperties {...props} />

      <Section title="Состояние">
        <div className="state-row">
          <p className="state-line" role="status">
            <strong>{state}</strong>
            <span>
              · Ранения {numberText(c.vitals.wounds)} / {numberText(limit)}
            </span>
            <span>· {fatigue}</span>
            {state !== "Погиб" && weakenedActive(c) && (
              <span>
                · Ослаблен: −2 к применимым действиям и спасброскам. Действует
                последним в фазе. Скорость не выше половины.
              </span>
            )}
          </p>
          <div
            className="context-actions"
            role="group"
            aria-label="Действия состояния"
          >
            <button
              className="danger-button"
              disabled={state === "Погиб"}
              aria-describedby={lethalWound ? "wound-lethal-hint" : undefined}
              onClick={() => change((d) => addWounds(d, 1))}
            >
              Ранение +1
            </button>
            {lethalWound && (
              <span id="wound-lethal-hint" className="visually-hidden">
                Следующее ранение приведёт к гибели персонажа.
              </span>
            )}
            <button
              disabled={c.vitals.wounds === 0 || state === "Погиб"}
              onClick={() => change((d) => healWounds(d, 1))}
            >
              Лечение −1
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
                {x.blocksMagic ? " · магия недоступна" : ""}
                <button
                  className="text-button"
                  aria-label={`Изменить состояние: ${x.name}`}
                  aria-expanded={conditionId === x.id}
                  aria-controls="special-conditions"
                  onClick={() => setConditionId(x.id)}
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

      <SheetEducation {...props} openMagic={openMagic} />

      {/* Состояния и отдых — инлайн-секции листа: выбор разновидности и модалы убраны. */}
      <Health
        {...props}
        view="conditions"
        conditionId={conditionId}
        onEditingDone={() => setConditionId("")}
      />
      <Health {...props} view="rest" />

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
        <SheetSupplies c={c} change={change} notice={notice} />
      </Section>

      <Errors errors={characterWarnings(c)} title="Условия снаряжения" />

      <ActiveEffects
        {...props}
        creating={creatingEffect}
        onCreatingChange={setCreatingEffect}
      />
      <SheetNotes {...props} />
      <details className="section details">
        <summary>Биография</summary>
        <p>{c.identity.background || "Предыстория пока не записана."}</p>
      </details>

      <InlineDetails
        title={
          hasStrainLimit
            ? "Изменения пределов по решению Рефери"
            : "Изменение предела ранений по решению Рефери"
        }
      >
        <Derived {...props} />
      </InlineDetails>
    </>
  );
}
