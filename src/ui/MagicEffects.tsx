import { useEffect, useRef, useState } from "react";
import {
  addMagicEffect,
  removeMagicEffect,
  type MagicEffect,
} from "../engine/magic";
import { Field, Section, type ScreenProps } from "./shared";

export const EFFECT_HISTORY_PAGE = 50;
export interface EffectDraft {
  name: string;
  target: string;
  notes: string;
}
export function emptyEffectDraft(): EffectDraft {
  return { name: "", target: "", notes: "" };
}
export function effectDraftError(draft: EffectDraft): string {
  return draft.name.trim() ? "" : "Укажите название воздействия.";
}
/** Adds one complete record; an empty name is rejected without touching the sheet. */
export function applyEffectDraft(
  c: Parameters<typeof addMagicEffect>[0],
  draft: EffectDraft,
): string | null {
  if (effectDraftError(draft)) return null;
  const id = addMagicEffect(c, draft.name.trim());
  const effect = c.magic.effects.find((x) => x.id === id)!;
  effect.target = draft.target.trim();
  effect.notes = draft.notes;
  return id;
}
export function historyPage<T>(
  items: T[],
  limit = EFFECT_HISTORY_PAGE,
): T[] {
  return items.slice(0, limit);
}

/** The single effects list on the main sheet. Only the selected row opens its fields. */
export function ActiveEffects({
  c,
  change,
  creating = false,
  onCreatingChange,
  initialEndedOpen = false,
}: Pick<ScreenProps, "c" | "change"> & {
  notice?: ScreenProps["notice"];
  creating?: boolean;
  onCreatingChange?: (creating: boolean) => void;
  /** Kept for callers outside the main sheet; empty state still renders nothing. */
  showWhenEmpty?: boolean;
  /** Controls the initial state of the history disclosure. */
  initialEndedOpen?: boolean;
}) {
  const [editingId, setEditingId] = useState("");
  const [endedOpen, setEndedOpen] = useState(initialEndedOpen);
  const [endedLimit, setEndedLimit] = useState(EFFECT_HISTORY_PAGE);
  const [draftName, setDraftName] = useState("");
  const [draftTarget, setDraftTarget] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [draftError, setDraftError] = useState("");
  const draftRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (creating) return;
    setDraftName("");
    setDraftTarget("");
    setDraftNotes("");
    setDraftError("");
    setEditingId("");
  }, [creating]);
  // После нажатия «Добавить воздействие» фокус сразу в поле названия, форма
  // прокручивается в область просмотра.
  useEffect(() => {
    if (creating) draftRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [creating]);
  const effects = c.magic.effects;
  const active = effects.filter((e) => e.active);
  const inactive = effects.filter((e) => !e.active);
  const update = (id: string, patch: Partial<MagicEffect>) =>
    change((d) => {
      const entry = d.magic.effects.find((x) => x.id === id);
      if (entry) Object.assign(entry, patch);
    });
  const remove = (id: string) => {
    change((d) => removeMagicEffect(d, id));
    if (editingId === id) setEditingId("");
  };
  const row = (e: MagicEffect, history: boolean) => (
    <article
      key={e.id}
      className={history ? "active-effect ended-effect" : "active-effect"}
      data-effect={e.id}
    >
      {editingId === e.id ? (
        <>
          <div className="fields two">
            <Field
              label="Название воздействия"
              value={e.name}
              onChange={(s) => update(e.id, { name: s })}
            />
            <Field
              label="Цель"
              value={e.target}
              onChange={(s) => update(e.id, { target: s })}
            />
          </div>
          <Field
            label="Сведения: условия, срок, поддержание и напоминания"
            value={e.notes}
            multiline
            onChange={(s) => update(e.id, { notes: s })}
          />
          <div className="toolbar effect-actions">
            <button onClick={() => setEditingId("")}>Готово</button>
            {history ? (
              <button
                onClick={() => {
                  update(e.id, { active: true });
                  setEditingId("");
                }}
              >
                Вернуть в действующие
              </button>
            ) : (
              <button
                onClick={() => {
                  update(e.id, { active: false });
                  setEditingId("");
                }}
              >
                Завершить
              </button>
            )}
            <button onClick={() => remove(e.id)}>Удалить запись воздействия</button>
          </div>
        </>
      ) : (
        <>
          <div className="active-effect-summary">
            <h3>{e.name}</h3>
            {e.target && <span className="effect-target">Цель: {e.target}</span>}
            {e.notes && (
              <p
                className={
                  history ? "effect-note ended-note" : "effect-note"
                }
              >
                {e.notes}
              </p>
            )}
          </div>
          <div className="toolbar effect-actions">
            <button onClick={() => setEditingId(e.id)}>Изменить</button>
            {history ? (
              <>
                <button onClick={() => update(e.id, { active: true })}>
                  Вернуть в действующие
                </button>
                <button onClick={() => remove(e.id)}>
                  Удалить запись воздействия
                </button>
              </>
            ) : (
              <button onClick={() => update(e.id, { active: false })}>
                Завершить
              </button>
            )}
          </div>
        </>
      )}
    </article>
  );
  const saveDraft = () => {
    const draft = { name: draftName, target: draftTarget, notes: draftNotes };
    const error = effectDraftError(draft);
    if (error) {
      setDraftError(error);
      return;
    }
    change((d) => {
      applyEffectDraft(d, draft);
    });
    setDraftName("");
    setDraftTarget("");
    setDraftNotes("");
    setDraftError("");
    onCreatingChange?.(false);
  };
  const cancelDraft = () => {
    setDraftName("");
    setDraftTarget("");
    setDraftNotes("");
    setDraftError("");
    onCreatingChange?.(false);
  };
  return (
    <Section
      title="Действующие воздействия"
      aside={
        !creating ? (
          <button
            className="text-button"
            onClick={() => onCreatingChange?.(true)}
          >
            Добавить воздействие
          </button>
        ) : undefined
      }
    >
      {!active.length && !creating && (
        <p className="empty">Действующих воздействий нет.</p>
      )}
      {active.map((e) => row(e, false))}
      {creating && (
        <div ref={draftRef} className="active-effect active-effect-draft">
          <div className="fields two">
            <Field
              label="Название воздействия"
              value={draftName}
              onChange={(s) => {
                setDraftName(s);
                if (draftError) setDraftError("");
              }}
            />
            <Field
              label="Цель"
              value={draftTarget}
              onChange={setDraftTarget}
            />
          </div>
          <Field
            label="Сведения: условия, срок, поддержание и напоминания"
            value={draftNotes}
            multiline
            onChange={setDraftNotes}
          />
          {draftError && (
            <p className="hint" role="alert">
              {draftError}
            </p>
          )}
          <div className="toolbar effect-actions">
            <button onClick={saveDraft}>Сохранить воздействие</button>
            <button onClick={cancelDraft}>Отмена</button>
          </div>
        </div>
      )}
      {inactive.length > 0 && (
        <details
          onToggle={(event) => setEndedOpen(event.currentTarget.open)}
        >
          <summary>Завершённые воздействия · {inactive.length}</summary>
          {endedOpen && (
            <>
              {historyPage(inactive, endedLimit).map((e) => row(e, true))}
              {inactive.length > endedLimit && (
                <button onClick={() => setEndedLimit((n) => n + 50)}>
                  Показать ещё 50
                </button>
              )}
            </>
          )}
        </details>
      )}
    </Section>
  );
}
