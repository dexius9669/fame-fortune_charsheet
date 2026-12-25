---
name: frontend
description: 'React/TypeScript frontend guidance: FSD architecture, TanStack Query, design tokens, Playwright, Vite/CRA, Figma validation. Use for React, TSX, TypeScript, frontend, фронтенд, микрофронт, MFE, web app, UI. Triggers: react, tsx, typescript, frontend, фронт, mfe, ui.'
---

# Frontend (React/TypeScript)

Guidance for WB frontend services: backoffice (host), MFE micro-frontends, client-facing DBO apps.

Сначала подтверди стек и правила текущего проекта. Примеры FSD, TanStack Query и Playwright ниже применяй там, где проект использует эти решения; не мигрируй архитектуру или framework ради соответствия примеру. Проектные инструкции ревью и согласованный API остаются входными ограничениями.

## Project Discovery

- Detect framework: `package.json` → React/Vite/CRA/Next; check `vite.config.ts`, `craco.config.js`
- Detect architecture: FSD (`src/app → pages → widgets → features → entities → shared`) or module-based (`src/modules/*`)
- Detect design system: `tokens.ts`/`tokens.json`, `theme.ts`, CSS-in-JS vs CSS modules vs styled-components
- Detect test framework: Vitest/Jest + React Testing Library; Playwright/Cypress for e2e
- `tests/` directory structure; `.storybook/` for component development

## Architecture (FSD)

```
src/
├── app/           # роутинг, провайдеры, глобальные стили
├── pages/         # страницы (route-level)
├── widgets/       # крупные композиционные блоки
├── features/      # фичи (auth, payment-form, …)
├── entities/      # доменные сущности (Account, Client, …)
├── shared/        # ui-kit, утилиты, API-клиенты
└── modules/       # (альтернатива FSD) крупные доменные модули
```

- Не импортировать из выше лежащего слоя в ниже лежащий (entities → features запрещён)
- Общие UI-компоненты — в `shared/ui` или ui-kit; не дублировать
- Новый общий компонент → согласовать с владельцем ui-kit

## TanStack Query

- Все серверные запросы — через `useQuery`/`useMutation` с типизированными API-клиентами
- Не использовать `useEffect` + `fetch` для серверных данных
- `queryKey` включает все параметры запроса: `['accounts', customerId, filters]`
- Кэш-инвалидация через `queryClient.invalidateQueries({ queryKey })` после мутаций
- `skipToken` для условных запросов (не рендерить пока нет данных)

## Design Tokens

- Цвета, отступы, шрифты — ТОЛЬКО из `tokens.ts`/`theme.ts`; хардкод запрещён
- Проверка: если в коде `#FF0000` или `padding: 16px` (вместо `spacing[3]`) — замечание
- Компоненты ui-kit уже стилизованы; не переопределять стили без причины

## Playwright (e2e)

```typescript
// Строгие селекторы (не XPath)
page.getByRole('button', { name: 'Открыть счёт' })
page.getByTestId('account-card')
page.getByText('Расчётный счёт')

// Не использовать:
page.locator('//div[@class="btn"]')  // хрупкий XPath
```

- Каждый тест → тег @ac-* из spec.yaml (трассировка на приёмочные критерии)
- Скриншоты: `await page.screenshot({ path })` — для Figma-валидации

## Figma Validation

При наличии Figma-макетов в change:
1. Скачать макет: `curl -H "X-Figma-Token: $FIGMA_TOKEN" "https://api.figma.com/v1/images/<file_key>?ids=<node_id>&format=png"` → PNG
2. Скриншот реализации: Playwright → PNG
3. Субагент `general` с просмотром изображений: сравнение «соответствует ли реализация макету» → отчёт в артефакт задачи или MR с commit реализации, ссылкой/версией Figma frame, viewport и тестовыми данными. Не дописывай evidence в согласованный `spec.yaml` или его срез. Расхождение, требующее изменения поведения, верни SA на согласование.

## Код-ревью (dbo-ul-code-review паттерн)

- Dispatch ревьюер-субагента с проектными правилами (docs/REVIEW.md если есть)
- Структура отчёта: Critical / Important / Minor с полными локациями
- real-first: только объективные проблемы, не вкусовщина

## Review Checklist

- [ ] Данные: точность расчётов (деньги — целые, копейки!), единицы измерения
- [ ] FSD-изоляция: entities не импортируют features
- [ ] Фичефлаги: новая функциональность скрыта до выката
- [ ] Обработка ошибок: fallback UI, retry, empty states
- [ ] Дизайн-токены: нет хардкода цветов/размеров
- [ ] TanStack Query: типизированные ключи, инвалидация после мутаций
- [ ] Тесты: @ac-* теги, строгие селекторы, скриншоты для UI-изменений
- [ ] Мёртвый код: удалены неиспользуемые импорты, переменные
