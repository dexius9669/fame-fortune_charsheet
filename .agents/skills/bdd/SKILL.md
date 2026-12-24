---
name: bdd
description: 'Behavior-driven development: executable Gherkin scenarios generated 1:1 from spec acceptance tags (@ac-* из spec.yaml / vendored .spec-среза; LEGACY v2: OpenSpec spec deltas), with thin step definitions (Karate for REST/Kotlin, Cucumber-JVM optional, Playwright-BDD for React/TS). Use when the user asks for BDD scenarios, feature files, executable specs for a change, or when qa Code mode automates scenarios.'
---

# BDD: Executable Scenarios from Specs

The spec (spec.yaml acceptance tags / vendored `.spec/<id>/<phase>/spec.yaml`) is the single source of truth for behavior. This skill turns acceptance criteria into executable Gherkin scenarios — the spec becomes runnable documentation.

## Core Rule: AC-tag → Scenario, 1:1

Every `acceptance[].tag` (`@ac-*`) in the spec slice MUST map to exactly one Gherkin `Scenario:` carrying the **same tag** (keep tag+name in sync when specs change). The story (`stories[].id`/title) maps to the `Feature:`. No free-form scenarios: if behavior is not in the spec, the spec gets updated first (via SA/sa-skill flow), then the feature.

```text
.spec/<id>/<phase>/spec.yaml
  stories[].acceptance[].tag: '@ac-transit-currency-account'
          ↓ 1:1 by tag
src/test/resources/features/cft-account-processing.feature   (backend)
e2e/features/<capability>.feature                             (frontend)
```

Mapping of spec bullets to Gherkin steps:

| Spec bullet | Gherkin |
|---|---|
| **Предусловия** / Preconditions | `Given` |
| **WHEN** ... | `When` |
| **THEN** / **AND** (assertions) | `Then` / `And` |
| background shared by all scenarios in the capability | `Background:` |

Tag every scenario with the capability id for traceability: `@cft-account-processing`. Scenarios planned by the `qa` skill are the draft; the feature file is the automation.

## Stack Guidance

**Backend (Kotlin/Spring, REST):** prefer **Karate** — reads close to the spec, minimal glue:

```cucumber
Feature: Обработка счетов из ЦФТ @cft-account-processing
  Background:
    * url baseUrl

  Scenario: Транзитный валютный счёт
    Given def transit = read('payloads/transit-cny.json')
    When topic 'cft_abs_accounts_legal' receives transit
    Then waitUntil(karate.sleep(5000)) db.accounts_row(transit.accountNumber).account_type_code == 'TRANSIT_ACCOUNT'
    And db.accounts_row(transit.accountNumber).main_account == transit.productOptions.mainAccount
    And kafka.snapshot_events_for(transit.accountNumber) == []
```

Use **Cucumber-JVM** only when business people author scenarios themselves (plain-language steps, `cucumber-java8`).
Temporal workflows and Kafka-internal flows: do NOT force BDD — keep JUnit + Testcontainers integration tests there (step layers over workflows are unstable).

**Frontend (React/TS):** `playwright-bdd` (Gherkin → Playwright) or cucumber-js. Steps drive real UI through playwright MCP-friendly selectors (data-testid).

## Step Discipline

- **Thin steps**: step definitions contain NO business logic — only orchestration (call page object / API client / DB probe). Logic lives in page objects, karate files, test utilities.
- One step definition per phrase; reuse via layers, not copy-paste.
- No sleeps as synchronization: use waitUntil/polling probes.
- Features are code: they live in the repo, get reviewed, and fail the build.

## Gates

- qa Code mode gate (P2.3): every spec `Scenario:` has a same-named Gherkin scenario in the repo — before test code is written.
- verifier checks: feature↔spec name parity for touched capabilities; thin steps (no business logic in step defs); `@<capability>` tags present.
- CI runs feature suites with the integration profile (Testcontainers).
- Canon lint: `python3 .agents/skills/bdd/scripts/check_features.py src/bdd/resources/features` — language header, keyword whitelist, scenario tags, no tech details in Then steps.
- Traceability green-run mode: `traceability.py <repo> <change-id> --cucumber build/reports/cucumber/cucumber.json` — a scenario counts only when its cucumber run is green.

## Execution Wiring (gradle, proven pattern)

**Source set + tasks** (per service; convention-plugin extraction after pilot):

```kotlin
val bdd by sourceSets.creating
configurations {
    named("bddImplementation") { extendsFrom(configurations.testImplementation.get()) }
    named("bddRuntimeOnly") { extendsFrom(configurations.testRuntimeOnly.get()) }
}
dependencies {
    "bddImplementation"(sourceSets.main.get().output)
    "bddImplementation"(sourceSets.test.get().output)
    "bddImplementation"("io.cucumber:cucumber-java8:7.20.1")
    "bddImplementation"("io.cucumber:cucumber-junit-platform-engine:7.20.1")
}
tasks.registering/Test: bddTest (cucumber.features=classpath:features, glue, json report, maxParallelForks=1 for time-skipping) + bddDryRun (cucumber.execution.dry-run=true → undefined-step backlog).
```

**Gotchas found in production (each cost hours — respect them):**
1. Do NOT put `useJUnitPlatform { includeTags(...) }` in `tasks.withType<Test>` — it silently filters cucumber scenarios to zero tests. Scope tag filters to named tasks (`test`, `strongTest`).
2. Corporate nexus may not proxy `io.cucumber` — resolve via env-gated `mavenCentral()` (`BDD_MAVEN_CENTRAL=1`) locally; CI needs the group whitelisted (add job commented until then).
3. Prefer a **manual composition root** (`BddWorld`) over `@SpringBootTest` cucumber-spring: PG testcontainer + Liquibase + real beans + mockk senders with real `SendResult` futures (mockk relaxed for `SendResult` NPEs on JDK21).
4. Steps get their dependencies from `BddWorld` (object singleton), scenario isolation via `Before { truncate tables; clear captures }` — fresh state without Spring context cache.
5. If a JUnit tag filter project-wide exists (`@EnabledIfSystemProperty` on `@UnitTest`) — the bdd task must NOT inherit it (same root cause as pitest jvmArgs).

**Agent loop (Dev):** start from `./gradlew bddDryRun` → undefined steps are the backlog → one scenario at a time: stub step (PendingStepException) → red unit test (tdd) → minimal implementation → scenario green → commit `s-<slug>: <step>`. Budget: ≤3 iterations per step, ≤8 per scenario; on stop write findings to IMPL_NOTES.md instead of bypassing gates.

## Anti-Patterns

- Writing features that assert implementation details (SQL shapes, internal calls) instead of observable behavior.
- Duplicating spec text into features with drifted names — the 1:1 name rule exists so `grep` can audit parity.
- Big-bang conversion of legacy tests: new capabilities first, hot modules next, snowball.
