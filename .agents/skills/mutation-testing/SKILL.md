---
name: mutation-testing
description: 'Mutation testing discipline: run pitest (Kotlin/JVM) or Stryker (TS) against the task diff, analyze survived mutants, and feed each survivor back into the tdd loop as a missing test. Use when the user asks for mutation analysis/тестирование, before MR on business logic, or after a tdd cycle is green.'
---

# Mutation Testing

Unit tests prove code works on the paths you thought of; mutations prove tests fail when code breaks. Run this after `tdd` is green and before MR on business logic.

## Tools & Commands

**Backend (Kotlin/Gradle):** pitest

```kotlin
// build.gradle.kts
plugins { id("info.solidsoft.pitest") version "1.15.0" }
pitest {
    junit5PluginVersion = "1.2.1"
    targetClasses = ["ru.wbbank.<service>.*"]
    mutators = ["DEFAULTS", "STRONGER"]
    mutationThreshold = 85            // project override → context.md
    outputFormats = ["XML", "HTML"]
}
```

```bash
./gradlew pitest                                  # full
./gradlew pitest -PtargetClasses=ru.wb..Changed*  # narrow to task diff when supported by setup
```

**Frontend (TS):** Stryker (`@stryker-mutator/core` + vitest/jest runner), `npx stryker run`, threshold in `stryker.conf.json`.

## Scope

- Mutate **business logic touched by the task** (domain services, mappers with business rules, validators, workflow activities), not everything.
- Exclude (document in pitest/stryker config): pure DI wiring, configuration classes, generated code (`*Generated*`, openapi-generated), trivial DTOs, test fixtures.
- Default threshold 85; the project may override in `context.md → Tech Stack & Commands`.

## The Loop

1. Run the tool, open the report (HTML for humans, XML for you).
2. Classify results:
   - **no coverage** — code path untested → write a test (tdd red first);
   - **SURVIVED** — a mutant is alive: a test SHOULD have caught it and did not;
   - **TIMED_OUT / MEMORY_ERROR** — treat as killed (equivalent-mutant suspects only when provably so).
3. For each SURVIVED mutant:
   a. Read the mutated line and state the observable behavior it changed (one sentence).
   b. If the behavior is specified (spec scenario / requirement) → missing test: write it via `tdd` (red on intentionally-broken variant if practical, then green on real code).
   c. If the behavior is unspecified → do not guess: either it is an equivalent mutant (document why), or the spec has a gap (report to SA/qa; do not add tests for unspecified behavior silently).
4. Re-run until threshold met or all survivors are classified as equivalent-with-rationale.
5. Report: score, killed/survived/no-coverage counts, tests added, equivalents documented.

## CI / MR Gate

- MR includes the mutation summary line: `mutation score 87% (killed 41/47, survived 4 → 3 tests added, 1 equivalent documented)`.
- Gate: score ≥ threshold for changed classes; regressions below the branch baseline block the MR (escalation: warn first release, block next).

## Anti-Patterns

- Chasing 100%: equivalent mutants and unreachable branches make it a waste; classify and move on.
- Writing assertion-free tests just to kill mutants (tautologies) — the `tdd` skill anti-patterns apply.
- Running full-repo mutation nightly and ignoring it: analyze the diff scope in the loop, full-repo only as a metric trend.
