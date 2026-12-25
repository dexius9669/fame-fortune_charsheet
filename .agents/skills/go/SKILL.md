---
name: go
description: 'Go backend guidance for WB services (ved-go-project-template pattern): Spring-to-Go mental map, feature-first layout, sqlc+Goose, Huma OpenAPI-first, Watermill outbox, Temporal, go-kit kafka, otelauto tracing B3+W3C, Testcontainers DinD. Use for Go, golang, sqlc, goose, huma, watermill, go-kit. Triggers: go, golang, sqlc, goose, huma.'
---

# Go Backend (ved-go-project-template pattern)

(credit: VED team / roks.mihail). Новый Go-сервис = клон шаблона, не новая структура.

## Spring → Go mental map (для команды с JVM-бэкграундом)

| Spring | Здесь | Примечание |
|---|---|---|
| `@SpringBootApplication` | `cmd/<svc>/main.go` | тонкий entrypoint |
| bootstrap | `internal/app` | миграции, пул, otel, запуск HTTP/outbox/Temporal/Kafka |
| `@Configuration`/`@Bean` | `internal/configuration` | ручной wiring, без component scan |
| `@ConfigurationProperties` | `internal/config` | TOML + env/Vault |
| `@RestController` | `internal/<feature>/controller.go` | Huma-типы = OpenAPI-контракт |
| `@Service` | `internal/<feature>/service.go` | бизнес-правила, транзакции |
| `@Repository` | `internal/<feature>/repository.go` | тонкая обёртка над sqlc |
| Flyway/Liquibase | Goose (`internal/database/migrations`) | hash применённых, advisory lock |
| MyBatis/jOOQ | sqlc (`db/queries` → generated) | типизированные запросы |
| Transactional outbox | `internal/outbox` | Watermill SQL Pub/Sub |

## Layout (feature-first)

- Один фича-пакет `internal/<feature>/{controller,service,repository,model}.go` (+`worker.go` для outbox-событий).
- `internal/server` тонкий: mux, probes `/tech/state`, `/metrics`, swagger.
- Хендлеры НЕ трогают sqlc/pgx напрямую — только через service.
- Interfaces только на границах (тесты/несколько реализаций) — не `IFoo`/`FooImpl` на каждый тип.
- Controllers экспонируют `Register(api huma.API)`, wiring в `internal/configuration`.

## Правила реализации

- Исходящие HTTP/gRPC — ТОЛЬКО через `internal/clients.Factory` (`factory.HTTP(peer)`),
  всегда передавать входящий `ctx` (продолжение trace). Запрет: `http.Get`,
  `http.DefaultClient`, `&http.Client{}`, `grpc.Dial` в feature-коде
  (проверяется архитектурным тестом `internal/clients/forbidden_test.go`).
- Логи: `logging.From(ctx)` — trace_id/span_id автоматом из span. Без `slog.Info` в request-путях.
- Трейсинг: B3 multi-header + W3C — совместимость с JVM-сервисами. `JAEGER_HTTP_URL`
  пустой = never-sample. `OTEL_SERVICE_NAME` нужен в env до старта процесса.
- БД: pgx pool + `otelpgx.NewTracer()`. SQL schema-qualified (`<schema>.<table>`).
- Outbox: `outbox.Publish` внутри бизнес-транзакции + `Worker` per event-type в
  фича-пакете, регистрация в `internal/configuration/outbox.go`. At-least-once —
  воркеры дедуплицируют по UUID. Delivery: глобальная сериализация одного стрима.
- Конфиг: TOML база (`configs/config.toml`) + env-оверрайды Helm/Vault. Не хардкодить.

## Миграции (Goose)

- Применённый файл НЕ редактируется (SHA-256 в `goose_db_version.hash` — старт упадёт).
- Новая миграция = новый timestamped файл. `goose up` до HTTP-листенера, advisory-lock
  сериализует concurrent-поды.
- Изменил `db/queries/*.sql` → `go generate ./internal/database/sqlc` (регенерация).

## Тесты и проверки

- `GOTOOLCHAIN=local go test -mod=vendor ./...` — полный прогон; узкие пакеты в цикле.
- Testcontainers (Postgres17/Redpanda/Temporal start-dev/Jaeger) — 6 эталонных
  интеграционных тестов в шаблоне; копировать паттерны.
- DinD-правила (локальный Docker Desktop и Docker в CI): НЕТ `HostIP:127.0.0.1` в
  port-bindings; образы из Docker Hub short names (не docker.redpanda.com);
  Kafka advertised listeners = host, которым дозванивается тест (`TESTCONTAINERS_HOST_OVERRIDE`).
  `Host is localhost/::1` → rewrite на `127.0.0.1` перед dial (macOS IPv6-грабли).
- Версии: `GO_VER` в CI == `go` в go.mod; `GOTOOLCHAIN=local` всегда (раннеры не
  качают toolchain). govulncheck требует свежий патч Go.

## Vendor и поиск

- `vendor/` коммитится (`-mod=vendor`); НИКОГДА не читать/искать/править vendor/
  агентом — `.ignore`/`.rgignore` уже исключают. Поведение зависимости — по имени модуля.

## Метрики

- Business-метрика: `defer metrics.Observe(&err)` на named-return метода service →
  `business_operation_total{namespace, operation, result=success|business_error}`.
  Один defer, без ручных инкрементов.

## Per-repo AGENTS.md (создать при клонировании)

~30 строк: vendor-табу, DinD-грабли репо, инфра-контракты (vault-пути, топики,
temporal-namespace), стенд-карта и команды проверки — в `context.md` сервиса.

## Review checklist

- [ ] Исходящие клиенты только через Factory; ctx пробрасывается
- [ ] Миграция новая, не правка применённой; sqlc перегенерирован
- [ ] Outbox-событие: Publish в транзакции + Worker зарегистрирован
- [ ] Тесты DinD-safe (без 127.0.0.1-binds, Docker Hub образы)
- [ ] OTEL_SERVICE_NAME/JAEGER_HTTP_URL в Helm; /tech/state отражает temporal/kafka
- [ ] GOTOOLCHAIN=local; GO_VER == go.mod
