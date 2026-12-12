import { useCallback, useEffect, useState } from "react";
import type { RuleSection } from "../../data";
import { Field, Modal, Rule } from "../shared";

export function useRulesReference() {
  const [reference, setReference] = useState(false);
  const [search, setSearch] = useState("");
  const [ruleSections, setRuleSections] = useState<RuleSection[] | null>(null);
  const [referenceError, setReferenceError] = useState("");
  const loadReference = useCallback(() => {
    setReferenceError("");
    void import("../../data/sections.json")
      .then((module) => setRuleSections(module.default))
      .catch(() =>
        setReferenceError(
          "Не удалось загрузить справочник. Проверьте соединение и повторите загрузку.",
        ),
      );
  }, []);
  useEffect(() => {
    if (reference && !ruleSections) loadReference();
  }, [reference, ruleSections, loadReference]);
  useEffect(() => {
    const open = (event: Event) => {
      setSearch((event as CustomEvent<string>).detail);
      setReference(true);
    };
    window.addEventListener("psiu:reference", open);
    return () => window.removeEventListener("psiu:reference", open);
  }, []);
  const refs = (ruleSections ?? []).filter(
    (x) =>
      x.depth >= 3 &&
      x.body &&
      (!search || x.title.toLowerCase().includes(search.toLowerCase())),
  );
  return {
    isOpen: reference,
    show: () => setReference(true),
    close: () => setReference(false),
    search,
    setSearch,
    ruleSections,
    referenceError,
    loadReference,
    refs,
  };
}

export function RulesReferenceDialog({
  reference,
}: {
  reference: ReturnType<typeof useRulesReference>;
}) {
  const {
    isOpen,
    close,
    search,
    setSearch,
    ruleSections,
    referenceError,
    loadReference,
    refs,
  } = reference;
  if (!isOpen) return null;
  return (
    <Modal title="Справочник правил 3.3.16" close={close}>
      <Field label="Поиск раздела правил" value={search} onChange={setSearch} />
      {!ruleSections && (
        <p role="status">{referenceError || "Загрузка справочника…"}</p>
      )}
      {referenceError && (
        <button onClick={loadReference}>Повторить загрузку справочника</button>
      )}
      {refs.map((x) => (
        <Rule key={x.line} title={x.title} body={x.body} line={x.line} />
      ))}
    </Modal>
  );
}
