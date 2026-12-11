import { useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Character } from "../model/character";

export interface ScreenProps {
  c: Character;
  change: (fn: (draft: Character) => void) => void;
  notice: (text: string) => void;
}
export function Field({
  label,
  value,
  onChange,
  multiline = false,
  placeholder = "",
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  multiline?: boolean;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {multiline ? (
        <textarea
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
        />
      )}
    </label>
  );
}
export function Num({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number | string;
  disabled?: boolean;
}) {
  const [raw, setRaw] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setRaw(String(value));
  }, [value]);
  return (
    <label className="field number">
      <span>{label}</span>
      <input
        type="number"
        inputMode={step === 1 ? "numeric" : "decimal"}
        value={raw}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(e) => {
          setRaw(e.target.value);
          if (
            e.target.value !== "" &&
            e.currentTarget.checkValidity() &&
            Number.isFinite(Number(e.target.value))
          )
            onChange(Number(e.target.value));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          focused.current = false;
          if (
            raw !== "" &&
            e.currentTarget.checkValidity() &&
            Number.isFinite(Number(raw))
          )
            onChange(Number(raw));
          else {
            setRaw(String(value));
            e.currentTarget.reportValidity();
          }
        }}
      />
    </label>
  );
}
export function Select({
  label,
  ariaLabel,
  value,
  onChange,
  options,
  disabled = false,
}: {
  label: string;
  ariaLabel?: string;
  value: string;
  onChange: (s: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select
        aria-label={ariaLabel ?? label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      >
        {options.map((x) => (
          <option key={x.value} value={x.value}>
            {x.label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Check({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: boolean;
  onChange: (b: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
      />
      <span>{label}</span>
    </label>
  );
}
export function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="section">
      <div className="section-heading">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
/** Open the rules reference directly on the named article. */
export function openReference(title: string) {
  window.dispatchEvent(new CustomEvent("psiu:reference", { detail: title }));
}

export function ReferenceButton({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <button className="text-button" onClick={() => openReference(title)}>
      {children}
    </button>
  );
}

export function Markdown({ children }: { children: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}
export function Rule({
  title,
  body,
}: {
  title: string;
  body: string;
  line?: number;
}) {
  return (
    <details className="rule">
      <summary>{title}</summary>
      <Markdown>{body}</Markdown>
    </details>
  );
}
export function Errors({
  errors,
  title = "Проверьте перед продолжением",
}: {
  errors: string[];
  title?: string;
}) {
  if (!errors.length) return null;
  return (
    <div className="warning">
      <strong>{title}</strong>
      <ul>
        {errors.map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </ul>
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-heading">
        <h2>{title}</h2>
        <button onClick={close} aria-label="Закрыть диалог">
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
export const options = (values: string[]) =>
  values.map((value) => ({ value, label: value }));

export function Help({
  term,
  children,
}: {
  term: string;
  children: ReactNode;
}) {
  return (
    <details className="term-help">
      <summary aria-label={`Что означает: ${term}`}>{term}</summary>
      <p>{children}</p>
    </details>
  );
}
