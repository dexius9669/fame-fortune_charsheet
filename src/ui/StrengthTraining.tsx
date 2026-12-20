import {
  creationEducationReady,
  fmtDays,
  strengthTrainingDays,
  strengthTrainingLevels,
  strengthTrainingStart,
  traitTrainingDays,
} from "../engine/core";
import { changeStrengthTraining } from "../engine/character";
import type { ScreenProps } from "./shared";

export function StrengthTraining({
  c,
  change,
  compact = false,
}: Pick<ScreenProps, "c" | "change"> & { compact?: boolean }) {
  const stored = c.generation.strengthTraining;
  const legacyCampaign =
    c.mode === "campaign" &&
    !!stored &&
    stored.levels > 0 &&
    stored.startStrength === undefined;
  const base =
    c.mode === "campaign" && stored?.startStrength !== undefined
      ? stored.startStrength
      : strengthTrainingStart(c);
  const levels = strengthTrainingLevels(c);
  const current = base + levels;
  const spent = strengthTrainingDays(c);
  const next = current < 12 ? traitTrainingDays(current) : null;
  const doubled = c.generation.doubled;
  const ready = creationEducationReady(c);
  return (
    <div className={`strength-training${compact ? " compact" : ""}`}>
      <h3>Повышение Силы за счёт начального образования</h3>
      <p>
        {legacyCampaign ? (
          <>
            Начальная тренировка Силы: +{levels} за {fmtDays(spent)}; исходная
            Сила в старой записи не зафиксирована.
          </>
        ) : (
          <>
            Сила: <b>{base}</b>
            {levels > 0 && (
              <>
                {" "}
                → <b>{current}</b> (+{levels}; {fmtDays(spent)})
              </>
            )}
            .
          </>
        )}
      </p>
      {c.mode === "creation" ? (
        <>
          <div className="stepper-row">
            <span>
              Повышения: <b>{levels}</b>
            </span>
            <div className="stepper">
              <button
                aria-label="Отменить одно повышение Силы"
                disabled={levels <= 0}
                onClick={() => change((d) => changeStrengthTraining(d, -1))}
              >
                −
              </button>
              <span>{levels}</span>
              <button
                aria-label="Повысить Силу за счёт образования"
                disabled={levels >= 12 - base || !!doubled || !ready}
                onClick={() => change((d) => changeStrengthTraining(d, 1))}
              >
                +
              </button>
            </div>
            {levels > 0 && (
              <button
                className="text-button"
                onClick={() => change((d) => changeStrengthTraining(d, -levels))}
              >
                Отменить все повышения
              </button>
            )}
          </div>
          {!ready ? (
            <p className="hint">
              Пока происхождение и возраст не определены, повышение Силы
              недоступно.
            </p>
          ) : doubled ? (
            <p className="hint">
              Возраст удвоен: начальное образование на повышение Силы не
              расходуется.
            </p>
          ) : current >= 12 ? (
            <p className="hint">
              Достигнут естественный предел Силы 12; дальнейшее обычное
              повышение невозможно.
            </p>
          ) : (
            <p className="hint">
              Следующее повышение: {next === null ? "—" : fmtDays(next)} (Сила{" "}
              {current} → {current + 1}). Расходуется из начального образования
              до расчёта производных показателей.
            </p>
          )}
          <p className="micro">
            Повышение Силы оплачивается временем начального образования;
            отмена возвращает это время. При удвоении возраста недоступно.
          </p>
        </>
      ) : (
        <p className="hint">
          {levels > 0
            ? `Начальная тренировка Силы: +${levels} за ${fmtDays(spent)}. Она сохранена и не изменяется после завершения создания.`
            : "Начальное образование на повышение Силы не расходовалось."}
        </p>
      )}
    </div>
  );
}
