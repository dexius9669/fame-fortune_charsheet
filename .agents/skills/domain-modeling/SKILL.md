---
name: domain-modeling
description: 'Build and sharpen a project''s domain model: challenge terms, stress-test scenarios, update the glossary section of the configured context.md, record ADRs. Use when discussing codebase terminology, sharpening ubiquitous language, or recording/editing an ADR.'
---

# Domain Modeling

Actively build and sharpen the project's domain model as you design. This is the *active* discipline: challenging terms, inventing edge-case scenarios, and writing the glossary and decisions down the moment they crystallise. (Merely *reading* the glossary for vocabulary is not this skill: that's a one-line habit any skill can do. This skill is for when you're changing the model, not just consuming it.)

## File structure (this base)

The glossary is NOT a standalone `CONTEXT.md`. It is a section inside `context.md`:

```
context.md   ← glossary lives under `## Shared Language`
docs/adr/         ← ADRs: 0001-event-sourced-orders.md, ...
```

Create structure lazily: only when you have something to write. If the `## Shared Language` section does not exist in context.md, create it when the first term is resolved. If `docs/adr/` does not exist, create it when the first ADR is needed. The rest of context.md is owned by `scan-project`/`dev` — this skill only touches `## Shared Language` and ADR files.

## During the session

### Challenge against the glossary

When the user uses a term that conflicts with the existing language in the glossary section of `context.md`, call it out immediately. "Your glossary defines 'cancellation' as X, but you seem to mean Y. Which is it?"

### Sharpen fuzzy language

When the user uses vague or overloaded terms, propose a precise canonical term. "You're saying 'account': do you mean the Customer or the User? Those are different things."

### Discuss concrete scenarios

When domain relationships are being discussed, stress-test them with specific scenarios. Invent scenarios that probe edge cases and force the user to be precise about the boundaries between concepts.

### Cross-reference with code

When the user states how something works, check whether the code agrees. If you find a contradiction, surface it: "Your code cancels entire Orders, but you just said partial cancellation is possible. Which is right?"

### Update CONTEXT.md inline

When a term is resolved, update the glossary section of `context.md` right there. Don't batch these up: capture them as they happen. Format: one entry per term — the term in bold, a one-sentence definition, then aliases to avoid.

The glossary section must be devoid of implementation details: it is a glossary and nothing else — not a spec, not a scratch pad. Implementation decisions go to ADRs or the OpenSpec change folder.

### Offer ADRs sparingly

Only offer to create an ADR when all three are true:

1. **Hard to reverse**: the cost of changing your mind later is meaningful
2. **Surprising without context**: a future reader will wonder "why did they do it this way?"
3. **The result of a real trade-off**: there were genuine alternatives and you picked one for specific reasons

If any of the three is missing, skip the ADR. Use the format from the section below.

## ADR-формат (docs/adr/, сокращённо)

`# N. <решение>` · **Status**: proposed/accepted/superseded by M · **Context**: проблема и силы · **Decision**: выбранное и почему (1-2 альтернативы — почему нет) · **Consequences**: что становится проще/сложнее. Одна страница; superseded-ADR не удаляются.

## Glossary-формат (context.md → Shared Language)

Таблица/список: **Термин** — определение одной фразой + _Avoid_: синонимы, которые запрещаем. Термины согласованы с кодом (semantic-markup: имена = глоссарий). Новые термины — через ADR или SA-сессию, не попутно.
