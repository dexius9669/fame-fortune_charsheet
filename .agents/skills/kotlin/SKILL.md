---
name: kotlin
description: 'Kotlin/JVM backend guidance. Use for Kotlin, Gradle, Spring Boot, Kafka, Temporal, Testcontainers, detekt. Triggers: kotlin, котлин, spring, gradle, jvm, java backend.'
---

# Kotlin Backend

Use this skill when the task touches Kotlin/JVM code, especially Spring Boot services.

## Project Discovery

- Detect build system first: `settings.gradle.kts`, `build.gradle.kts`, `gradle.properties`, `gradlew`; Maven only if `pom.xml` exists.
- Detect framework and integrations from build files, `src/main/resources/application*.yml`, package layout, migrations, OpenAPI/AsyncAPI specs, Docker Compose, and tests.
- Treat `src/main/kotlin` and `src/test/kotlin` as primary code trees; generated code is usually under `build/generated/**`, `modules/**/build/generated/**`, or directories named `generated`.
- Do not read protected env files; use `application*.yml`, examples/templates, deployment values, and env var names referenced by code.

## Implementation Rules

- Prefer idiomatic Kotlin: immutable `val`, null-safety instead of `!!`, expression style where it improves clarity, small functions only when they remove real duplication.
- Preserve existing project style for package layout, annotations, transaction boundaries, test framework, mocks, and assertion library.
- For Spring Boot changes, check bean lifecycle, configuration binding, profiles, transaction boundaries, controller advice, validation, serialization, and actuator/observability impact.
- For persistence changes, check migrations, repository queries, indexes, transaction isolation, optimistic locking, nullable columns, enum mapping, and backward compatibility with existing data.
- For Kafka/message handlers, check idempotency, retry/DLQ behavior, header validation, ordering assumptions, schema compatibility, and duplicate processing.
- For Temporal workflows, keep workflow code deterministic; do not add direct time, random, network, DB, or Spring calls inside workflows. Put side effects in activities.
- For coroutines/reactive code, avoid blocking calls on event-loop/dispatcher-sensitive paths; preserve structured concurrency and cancellation semantics.
- Do not silence checks: fix the cause. If a suppression is unavoidable, use the narrowest one (`@Suppress("RuleName")` on the declaration), put the reason in a comment next to it and report it in the hand-off.

## Tests And Verification

- Prefer the project wrapper: `./gradlew test`, `./gradlew check`, or the narrowest relevant task such as `./gradlew test --tests "fully.qualified.TestName"`.
- Use `@UnitTest` and the `test` Gradle task only when the target project defines them; otherwise use its local unit-test annotation and task.
- Use `@IntegrationTest` and the `strongTest` Gradle task only when the target project defines them; otherwise use its local integration-test annotation and task.
- For Spring integration tests, expect Testcontainers/Docker Compose dependencies; if Docker is unavailable, report the limitation and still run compile/unit checks when possible.
- When changing generated clients/specs, identify the generator task and avoid hand-editing generated output unless the repo convention explicitly does so.
- Use // GIVEN, // WHEN, // THEN.

## Platform Conventions (WB products-integrations; from ved-go-project-template cross-pollination)

### Testcontainers: локальный Docker Desktop и Docker в CI

One setup must work in both (`CI_TMPL_DIND_FOR_TESTS_ENABLED` runs the same tests
against a sibling Docker daemon):

- Never set `HostIP: "127.0.0.1"` on port bindings — laptop-fine, CI-stuck
  (job waits on `docker:<port>`, port bound to daemon loopback).
- Pull images by Docker Hub short names (`postgres:17-alpine`,
  `redpandadata/redpanda:v24.3.8`, `temporalio/temporal:1.8.2`,
  `jaegertracing/all-in-one:1.57.0`); private registries may time out on runners.
- Kafka/Redpanda advertised listeners must equal the host the test dials
  (`TESTCONTAINERS_HOST_OVERRIDE`, else `127.0.0.1`); advertising loopback in DinD
  makes metadata point at the job container, not the broker.
- If `Host` is `localhost`/`::1`, rewrite to `127.0.0.1` before dialing
  (macOS gRPC/DNS tries IPv6 which Docker Desktop did not publish).
- No laptop-only skips that leave CI broken and no CI-only skips that leave local broken.

### Forbidden clients (ArchUnit rule pattern)

Raw outbound HTTP constructions are forbidden in feature code; all calls go through
the project's central client factory/config (tracing, timeouts, peer service name):

- Banned in business code: direct `RestTemplate(...)`, `WebClient.builder()...build()`,
  `HttpClient.newHttpClient()`, `URL(...).openStream()` outside the shared factory package.
- Enforce with an ArchUnit test (like Go template's `forbidden_test.go`): scan
  business packages, allow only the factory package to construct clients.
- New protocol/transport: extend the factory first, then use it.

### Business metrics convention

`business_operation_total{namespace, operation, result}` — one deferred/proxied
observation per service method (Micrometer Counter), `result=success|business_error`.
No manual increments scattered across code; service layer only. Dashboard/alert
wiring lives in the team's Grafana GitOps (see skill add-business-metric for the pattern).

### Migration discipline (Flyway)

Applied migration files are immutable — Flyway checksum mismatch fails startup.
Never edit an applied `V__`/`R__` file; add a new timestamped migration. Editing
instead of adding is a deploy blocker, exactly like the Go template's goose hash.

### Per-repo AGENTS.md

Each service repo should carry a short AGENTS.md (~30 lines): infra contracts
(vault paths, kafka clusters/topics, temporal namespace/host), known pitfalls,
stand map and check commands — in the service `context.md`; fill per-service, keep it contract-only, no prose.

## Review Checklist

- Nullability and default values are explicit at API/config/database boundaries.
- Public REST/OpenAPI, Kafka, and Temporal contracts remain compatible or are versioned/migrated.
- Error handling maps domain failures to stable responses/events; no swallowed exceptions or empty `catch` blocks.
- Tests cover the changed behavior at the correct level: unit for pure logic, slice/integration for persistence/HTTP/messaging/workflow behavior.
- Gradle changes do not introduce unnecessary global plugins, dependency version drift, or cache-hostile task configuration.
