import { useState } from "react";
import { addMagicEffect, removeMagicEffect } from "../engine/magic";
import { Check, Field, Section, type ScreenProps } from "./shared";

/** A plain editable list. The table, not the sheet, resolves ongoing effects. */
export function ActiveEffects({
  c,
  change,
  showWhenEmpty = false,
}: ScreenProps & { showWhenEmpty?: boolean }) {
  const [endedOpen, setEndedOpen] = useState(false);
  const [endedLimit, setEndedLimit] = useState(50);
  const effects = c.magic.effects;
  if (!showWhenEmpty && !effects.length) return null;
  const active = effects.filter((e) => e.active);
  const inactive = effects.filter((e) => !e.active);
  const row = (e: (typeof effects)[number]) => (
    <article key={e.id} className="active-effect" data-effect={e.id}>
      <div className="fields two">
        <Field
          label="Название воздействия"
          value={e.name}
          onChange={(s) =>
            change((d) => {
              d.magic.effects.find((x) => x.id === e.id)!.name = s;
            })
          }
        />
        <Field
          label="Цель"
          value={e.target}
          onChange={(s) =>
            change((d) => {
              const entry = d.magic.effects.find((x) => x.id === e.id)!;
              entry.target = s;
            })
          }
        />
      </div>
      <Field
        label="Сведения: условия, срок, поддержание и напоминания"
        value={e.notes}
        multiline
        onChange={(s) =>
          change((d) => {
            d.magic.effects.find((x) => x.id === e.id)!.notes = s;
          })
        }
      />
      <Check
        label="Воздействие действует"
        value={e.active}
        onChange={(v) =>
          change((d) => {
            d.magic.effects.find((x) => x.id === e.id)!.active = v;
          })
        }
      />
      <button onClick={() => change((d) => removeMagicEffect(d, e.id))}>
        Удалить запись воздействия
      </button>
    </article>
  );
  return (
    <Section
      title="Действующие воздействия"
      aside={
        <button onClick={() => change((d) => addMagicEffect(d))}>
          Добавить воздействие
        </button>
      }
    >
      {!effects.length && (
        <p className="empty">
          Воздействий пока нет. Запишите название, цель и сведения; сроки,
          поддержание и последствия ведите вручную.
        </p>
      )}
      {active.map(row)}
      {!!inactive.length && (
        <details onToggle={(event) => setEndedOpen(event.currentTarget.open)}>
          <summary>Завершённые воздействия · {inactive.length}</summary>
          {endedOpen && (
            <>
              {inactive.slice(0, endedLimit).map(row)}
              {inactive.length > endedLimit && (
                <button onClick={() => setEndedLimit((n) => n + 50)}>
                  Показать ещё 50 воздействий
                </button>
              )}
            </>
          )}
        </details>
      )}
    </Section>
  );
}
