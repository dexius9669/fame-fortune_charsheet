import { AppliedItemProperties } from "./AppliedItemProperties";
import { ActiveEffects } from "./MagicEffects";
import { useState } from "react";
import { traits, traitNames } from "../model/character";
import { fatigueState, plus, weakenedActive, woundLimit } from "../engine/core";
import {
  addWounds,
  healWounds,
  healthStatus,
  scores,
  woundsWouldKill,
} from "../engine/equipment";
import { Identity } from "./Identity";
import { Checks } from "./Checks";
import { combatConditions, Derived, Health } from "./Sheet";
import { Armament } from "./Armament";
import { Errors, Modal, Section, type ScreenProps } from "./shared";
import { characterWarnings } from "../engine/character";
import { SheetSupplies } from "./SheetSupplies";
import { SheetEducation } from "./SheetEducation";
import { SheetNotes } from "./SheetNotes";
import { numberText } from "./text";

export function Overview(
  props: ScreenProps & { openInventory: () => void; openMagic?: boolean },
) {
  const { c, change, notice, openInventory, openMagic } = props;
  const [editor, setEditor] = useState("");
  const [conditionId, setConditionId] = useState("");
  const [creatingEffect, setCreatingEffect] = useState(false);
  const [confirmingWound, setConfirmingWound] = useState(false);
  const values = scores(c);
  const activeConditions = c.vitals.conditions.filter((x) => x.active);
  const fixedConditions = combatConditions.filter((x) => c.combat[x.key]);
  const fatigue = ["Отдохнувший", "Утомлённый", "Изнурённый"][fatigueState(c)];
  const state = healthStatus(c),
    limit = woundLimit(c);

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

      <AppliedItemProperties {...props} />

      <SheetEducation {...props} openMagic={openMagic} />

      <Section
        title="Состояние"
        aside={
          <div className="section-actions">
            <button
              className="text-button"
              onClick={() => {
                setConditionId("");
                setEditor("conditions");
              }}
            >
              Добавить состояние
            </button>
            <button
              className="text-button"
              onClick={() => setCreatingEffect(true)}
            >
              Добавить воздействие
            </button>
          </div>
        }
      >
        <div className="state-row">
          <p className="state-line">
            <strong>{state}</strong>
            <span>
              · Ранения {numberText(c.vitals.wounds)} / {numberText(limit)}
            </span>
            <span>· {fatigue}</span>
            {state !== "Погиб" && weakenedActive(c) && (
              <span>
                · Ослаблен: −2 к применимым действиям, скорость не быстрее
                половины
              </span>
            )}
          </p>
          <div className="context-actions" aria-label="Действия состояния">
            <button
              className="danger-button"
              disabled={state === "Погиб"}
              onClick={() => {
                // Подтверждение нужно только для нажатия, которое приведёт к гибели.
                if (woundsWouldKill(c, 1)) setConfirmingWound(true);
                else change((d) => addWounds(d, 1));
              }}
            >
              Ранение +1
            </button>
            <button
              disabled={c.vitals.wounds === 0 || state === "Погиб"}
              onClick={() => change((d) => healWounds(d, 1))}
            >
              Лечение −1
            </button>
            <button onClick={() => setEditor("rest")}>Отдых и усталость</button>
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
      {confirmingWound && (
        <DeathConfirm
          wounds={c.vitals.wounds}
          limit={limit}
          cancel={() => setConfirmingWound(false)}
          confirm={() => {
            change((d) => addWounds(d, 1));
            setConfirmingWound(false);
          }}
        />
      )}
    </>
  );
}

/** Гибель подтверждают только тогда, когда нажатие действительно её вызовет. */
export function DeathConfirm({
  wounds,
  limit,
  confirm,
  cancel,
}: {
  wounds: number;
  limit: number;
  confirm: () => void;
  cancel: () => void;
}) {
  return (
    <Modal title="Последнее ранение" close={cancel}>
      <p>
        Ранения {numberText(wounds)} / {numberText(limit)}. После этого нажатия
        Персонаж погибнет; обычное лечение не возвращает погибшего к жизни.
      </p>
      <p className="hint">
        Если ранение введено по ошибке, выберите «Отмена»: лист не изменится.
      </p>
      <div className="toolbar">
        <button className="danger-button" onClick={confirm}>
          Записать ранение
        </button>
        <button onClick={cancel}>Отмена</button>
      </div>
    </Modal>
  );
}
