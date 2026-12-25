---
name: semantic-markup
description: 'Semantic code markup: contract annotations (@Consumes/@Produces/@SpecRef/@Invariant) and KDoc/JSDoc sem-tags linking code to the glossary and spec capabilities (story из spec.yaml и срез .spec), so agents read context from the code itself. Use when writing or reviewing code changes, marking up touched files (snowball), or setting up markup conventions/ArchUnit enforcement.'
---

# Semantic Markup

Make the code carry its own context: which domain concept it implements, which contracts it touches, which spec it satisfies. Three levels:

| Level | Carrier | Property |
|---|---|---|
| Contracts | Kotlin annotations / TS decorators | greppable, refactor-safe, ArchUnit-enforceable |
| Narrative | KDoc/JSDoc `@sem.*` tags | context for the reader (human and agent) |
| Links | capability ids + glossary terms | code ↔ spec capabilities (`spec.yaml → stories[].id`, срез `.spec/`) ↔ glossary, both directions |

Mark only semantically significant elements: Kafka listeners/producers, Temporal workflows/activities, domain entities and invariants, state transitions, public REST endpoints, business mappers/validators. Do NOT mark getters, DTO plumbing, wiring, or generated code — dead markup rots the whole idea.

## Kotlin (backend)

Contract annotations (place once in a shared module or per-service `annotations/`):

```kotlin
@Target(AnnotationTarget.CLASS, AnnotationTarget.FUNCTION)
annotation class Consumes(val topic: String, val contract: String = "")

@Target(AnnotationTarget.CLASS, AnnotationTarget.FUNCTION)
annotation class Produces(val topic: String, val contract: String = "")

@Target(AnnotationTarget.CLASS)
annotation class SpecRef(val capability: String)

@Target(AnnotationTarget.FUNCTION, AnnotationTarget.PROPERTY, AnnotationTarget.CLASS)
annotation class Invariant(val description: String)
```

Usage (names MUST match glossary terms and story ids from `spec.yaml`):

```kotlin
@Consumes("cft_abs_accounts_legal", contract = "cft-account-processing")
@SpecRef("s-cft-account-processing")
class CftAccountChangedListener : KafkaObservableConsumer<AccountChangedEvent>() {
    /**
     * Точка входа фактических счетов ЮЛ из ЦФТ.
     * @sem.domain Фактура
     * @sem.emits CFT_UPDATED только для нетранзитных счетов
     * @sem.see requirements/<id>/spec.yaml#s-cft-account-processing
     */
    override fun receive(message: KafkaMessage<AccountChangedEvent>) { ... }
}

@Invariant("Один основной RKO_CUR-счёт на клиента (external_id = customer_id)")
data class Account(...)
```

## TypeScript (frontend)

JSDoc sem-tags on modules/components/hooks; domain types mirror glossary terms:

```ts
/**
 * @domain Фактура
 * @emits snapshot-refresh (legal_accounts_snapshot_events via API)
 * @spec s-cft-account-processing
 */
export function useCftAccounts() { ... }
```

## Conventions

- `@sem.domain` / `@domain` values MUST be exact terms from the glossary (`context.md → ## Shared Language`). New term → add to glossary first (domain-modeling).
- capability ids equal story ids from `spec.yaml` (`s-` + kebab-case).
- One annotation/tag line per fact; no essays in markup.
- Snowball rollout: every task marks the semantic elements it touches; retro-markup only for hot modules (Kafka/Temporal cores, domain entities).

## Enforcement (gradual)

```kotlin
// ArchUnit: every Kafka listener class carries @Consumes; every sender @Produces
@ArchTest
val kafkaMarkup = classes()
    .that().resideInAPackage("..kafka.listeners..")
    .should().beAnnotatedWith(Consumes::class.java)
```

Reverse audit (CI script): every story id of the slice has ≥1 `@SpecRef`/`@spec` hit in code:

```bash
for cap in $(python3 -c 'import sys,yaml; print(*[s["id"] for s in yaml.safe_load(open(sys.argv[1]))["stories"]])' .spec/<id>/<phase>/spec.yaml); do
  grep -rq "@SpecRef(\"$cap\")\|@spec $cap" src/ || echo "NO CODE REF: $cap"
done
```

Ladder: report-only → warn in CI → MR-blocking for files touched by the diff.

## Agent Queries Enabled

Markup turns grep into a semantic index — use it instead of guessing:

```bash
grep -rn '@Produces("account_status_events")' src/     # все издатели топика
grep -rn '@sem.domain Фактура' src/                    # все элементы термина
grep -rn '@SpecRef("s-cft-account-processing")' src/     # весь код возможности
```

## Anti-Patterns

- Marking everything (getters, DTOs) — signal dies in noise.
- Divergent naming vs glossary/specs — the 1:1 name rule is what makes the audit work.
- Markup that narrates implementation ("loops over list") instead of domain meaning.
- Stale `@sem.see` links after archive: links point to a story of the change; after archiving, update them when the code changes under a new change.
