---
name: scan-project
description: 'Initializes or refreshes context.md by deep-scanning the repo; audits for bugs, contradictions, and project problems. Triggers: отсканируй, инициализируй доки, scan project, обнови контекст, отрефреши доки, аудит, найди баги, audit, найди проблемы.'
---

# Scan Project (Dev)

> Skill загружается только по запросу пользователя. Основная сессия запускает субагент `explore` → заполняет/обновляет `context.md` → аудит багов, противоречий и проблем. Не является обязательным шагом обычных задач.

## Вход
- **Режим:** `init` (заполнить с нуля — stub'ы/плейсхолдеры) | `refresh` (обновить — контент уже есть, отстал от кода). Если не указан — спросить.
- **Scope:** весь сервис (по умолчанию) | конкретный модуль. `refresh` чаще точечный.

## Workflow

### 1. Субагент `explore`
Задача субагенту:
> «Глубокий скан сервиса. Цель — материал для context.md.
> Прочитать: entry points, transport handlers (HTTP/gRPC), async producers/consumers (Kafka/Rabbit), entities/models, миграции, внешние интеграции, workers/cron, конфигурация.
> Не читать и не запрашивать доступ к `.env`, `.env.*`, `*.env`, `*.env.*`, private keys, token/key files. Для env/config использовать только безопасные источники: `.env.example`, `*.env.example`, config schema, compose/templates и обращения к env vars в коде. Если реальные значения доступны только в protected env-файле — записать gap/protected-data note без permission prompt.
> Если есть `.gitmodules`: прочитать initialized submodules как компоненты текущего workspace (`git submodule status --recursive`, затем `git -C <path>`). Uninitialized submodules отметить как gap; не запускать `git submodule update --init` без approval. Не создавать внутри submodule сгенерированную раскладку, skills или task folders.
> Для refresh: `git diff <base>..<head>` фокус на изменённых файлах. Сверить с существующим context.md: что устарело/новое.
> Вернуть по обязательным разделам context.md: Project Status; Tech Stack & Commands; Critical Rules & Protected Data; Components Overview; Design (System Overview, Component Diagram, Data Flows, Cross-Service Interactions); API Surface (REST, gRPC, Async, Other Touchpoints, Spec Files, Gaps); Data Model (Entities, ER, DB Schema, Migrations, Invariants); State Machines; Known Complexity / Corners; Open Issues.»

### 2. Fill context.md
На основе результатов скана заполнить все обязательные разделы, перечисленные в задаче субагенту. Mermaid diagrams где уместно; неизвестное помечать gap/team input.

### 2.5 🔍 Audit: bugs, contradictions, problems

После заполнения context.md — запустить аудит проекта. Цель: найти реальные баги, противоречия и проблемы в коде, а не только структурные gaps.

**Субагент `general`:**
> «Аудит проекта на основе заполненного context.md и кода. Ищи:
> 1. **Баг-паттерны в коде:** импорты которые не резолвятся, undefined references, опечатки в ключах конфигов, несовпадение сигнатур, unreachable code.
> 2. **Противоречия конфигов:** порты из docker-compose не совпадают с app config, env vars без fallback'ов, разные БД/брокеры в разных средах.
> 3. **Пропущенный error handling:** unchecked errors, swallowed exceptions, missing retry/fallback, пустые catch-блоки.
> 4. **Security:** hardcoded secrets/keys/tokens, unsafe defaults (debug=true в production), открытые порты без auth.
> 5. **Покрытие тестами:** критические пути без тестов, моки без интеграционных проверок, явные flaky-паттерны (sleep вместо await).
> 6. **Документация vs код:** context.md или README противоречат коду? Устаревшие endpoint'ы? Упоминания удалённых сервисов/файлов?
> 7. **Нарушения конвенций:** нейминг не по стандарту, структура файлов ломает convention, смешанные стили в одном модуле.
> Не читать и не запрашивать `.env`, `.env.*`, private keys, token/key files даже для security-аудита; искать hardcoded secrets в обычном коде/конфигах и безопасных example/template файлах, а protected env-файлы только перечислять как protected inputs без содержимого.
>
> Каждую находку: **severity** (HIGH/MEDIUM/LOW), **file:line**, **описание**. Не выдумывать — только то что реально найдено в коде. Если ничего нет — вернуть «аудит не нашёл проблем».»

**Результаты аудита записать:**
- Критические баги и проблемы → `context.md → Open Issues`
- Системные проблемы/сложности → `context.md → Known Complexity / Corners`
- Противоречия/расхождения docs vs code → `context.md → API Surface → Gaps` или в соответствующий раздел
- Если аудит ничего не нашёл — добавить `Open Issues → «аудит не выявил проблем»`

### 3. Verify + Optional Commit
- Прочитать context.md — плейсхолдеры не остались, структура цела, аудит-находки вписаны.
- `refresh` — сверить diff с результатами скана и аудитом.
- Context.md обновляется локально, без коммита и MR.
- Commit, ветка и MR только по явной просьбе пользователя; иначе вернуть diff summary и список найденных багов/противоречий.

## Правила
- **Refresh > init** для живых проектов. Не перезаписывать — обновлять разделы.
- **Аудит обязателен.** После заполнения context.md всегда запускать субагент `general` для поиска багов/противоречий/проблем. Результаты — в context.md (Open Issues, Known Complexity, Gaps).
- **Не выдумывать.** Не найдено → `TODO: спросить команду`. Не угадывать архитектуру. Аудит: нет проблем → «аудит не выявил проблем».
- **Gaps.** Нет OpenAPI/AsyncAPI → `context.md → API Surface → Gaps`.
- **Migrations — summary** (полная история в flyway/liquibase).
- **Не трогать `technical_doc.md`** — per-task артефакт от SA.
- **Protected env/secret files.** Во время scan-project не читать и не запрашивать `.env`, `.env.*`, `*.env`, `*.env.*`, private keys, token/key files. Разрешены `.env.example`/templates и имена env vars из кода; реальные секретные значения не нужны для context refresh.
- **Submodules.** Сканировать initialized submodules, но не bootstrap'ить внутри них сгенерированную раскладку, skills или task folders. Записывать submodule boundaries и inherited Git Tracking rule в Components Overview / Known Complexity.
- **Не дампить код** — обзор + ссылки на файлы, не цитаты.
- **Legacy:** aggressively mark gaps → `Gaps` / `TODO: ask team`. Сообщить: «scan filled X%, audit found N issues, остальное требует команды».

## ⚠ Team Input Required
Нельзя вывести из кода — оставить маркер `⚠ Team Input Required`, не выдавать за полные:
- State Machines — поведение long-running процессов (в бизнес-логике)
- Corners — race conditions, idempotency, partial failures (tribal knowledge)
- Data Flows — timeout/retry/fallback политики (дефолты framework)
- Data Model Invariants — бизнес-правила на уровне данных

После scan: сообщить пользователю «N секций требуют экспертизы команды».
