# ctxray

<p align="center">
  <a href="https://github.com/MairwunNx/ctxray/actions/workflows/ci.yml"><img alt="Сборка" src="https://img.shields.io/github/actions/workflow/status/MairwunNx/ctxray/ci.yml?branch=master&label=build"></a>
  <a href="https://www.npmjs.com/package/@mairwunnx/ctxray"><img alt="npm" src="https://img.shields.io/npm/v/@mairwunnx/ctxray"></a>
  <a href="https://github.com/MairwunNx/ctxray/releases/latest"><img alt="Релиз" src="https://img.shields.io/github/v/release/MairwunNx/ctxray"></a>
  <a href="https://github.com/MairwunNx/ctxray/blob/master/LICENSE"><img alt="Лицензия" src="https://img.shields.io/github/license/MairwunNx/ctxray"></a>
</p>

**ctxray** — рентген для ИИ-харнессов. Он показывает, что Claude Code, Codex, Cursor, Gemini CLI или OpenCode загрузили в модель: правила, скиллы, MCP-инструменты, системный промпт и сколько токенов стоит каждый кусок. Те же проверки ctxray запускает в CI, поэтому сломанное правило не попадёт к вашей команде.

[English version](https://github.com/MairwunNx/ctxray/blob/master/README.md)

<p align="center"><img alt="ctxray inspect показывает, что Claude Code загружает для файла платежей, а ctxray test ловит, что Codex не читает вложенный AGENTS.md" src="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/inspect.gif" width="900"></p>

> [!NOTE]
> До версии 1.0 минорная версия может поменять конфиг и API тестов. Каждое такое изменение описано в [CHANGELOG.md](https://github.com/MairwunNx/ctxray/blob/master/CHANGELOG.md).

## Что он делает

- **Показывает, что загрузил агент.** `ctxray inspect` перечисляет правила, скиллы, MCP-серверы с их инструментами, команды и системный промпт, с которыми ИИ-харнесс работает в этом репозитории.
- **Считает токены каждого куска.** Оценки помечены ≈. Точные числа появляются, когда их считает провайдер модели.
- **Объясняет, почему кусок загружен.** Он включён всегда, совпал путь к файлу или его запросила модель.
- **Проверяет настройку тестами.** Файлы `*.ctxray.ts` пишутся как тесты Bun или Vitest: «правила платежей грузятся для кода платежей», «контекст меньше 25k токенов», «этот промпт выбирает скилл возвратов».
- **Запускает один тест на всех харнессах.** Тот же тест идёт на каждом ИИ-харнессе, которым вы пользуетесь. Копировать его под каждый не нужно.
- **Измеряет выбор скилла.** Промпт несколько десятков раз уходит к настоящей модели, и ctxray показывает, как часто загружался скилл, с доверительным интервалом. Ответы записываются один раз, и каждый merge request воспроизводит их без вызова модели.
- **Сравнивает merge request с основной веткой.** `ctxray diff`, например, покажет новый MCP-сервер на 14 инструментов или правило, которое выросло на 6k токенов.
- **Работает внутри Claude Code.** `/ctxray` показывает, что загрузила текущая сессия, а `/ctxray-test` запускает тесты. Claude сам проверяет свою правку на раздутый контекст через MCP-сервер ctxray.
- **Проверяет правила вашей организации.** Лимиты токенов, запрещённые MCP-серверы и обязательный AGENTS.md проверяются на каждом merge request без вызова модели.
- **Работает в закрытой сети.** Поддерживаются LLM-шлюзы, прокси, свои CA-сертификаты и внутренние npm-реестры.
- **Скрывает секреты.** API-ключи, токены, email, номера телефонов и карт маскируются до записи на диск.
- **Пишет отчёты для людей и для CI.** Живой вывод в терминале, HTML-отчёт, JUnit, Allure, JSON и краткая сводка в Markdown для merge request.
- **Говорит по-русски и по-английски.** Язык берётся из системы или из `--lang`.

## The Loadout Stack

ctxray проверяет настройку агента в семь слоёв, от дешёвых к дорогим. L1–L3 только читают файлы, поэтому укладываются в миллисекунды на каждом коммите. L4 и L5 запускают агент с mock-моделью и не тратят токены. Только L6 и L7 обращаются к настоящей модели или воспроизводят ответы, которые вы записали один раз.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/loadout-stack-ru-dark.svg">
  <img alt="The Loadout Stack: L1 Lint, L2 Policy и L3 Resolve читают файлы. L4 Assemble и L5 Wire запускают ИИ-харнесс с mock-моделью. L6 Activate и L7 Scenario спрашивают модель." src="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/loadout-stack-ru-light.svg">
</picture>

Страница [Loadout Stack](https://github.com/MairwunNx/ctxray/wiki/The-Loadout-Stack-RU) разбирает каждый слой на примерах.

## Поддерживаемые харнессы

ctxray читает файлы ИИ-харнесса, не запуская его. Там, где харнесс это позволяет, ctxray запускает его сам и записывает запросы к модели, или записывает сессию, которую вы проводите сами. На картинке видно, какой слой работает для какого харнесса.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/harness-support-ru-dark.svg">
  <img alt="L1–L3 работают для всех харнессов. L4–L7 запускают харнесс, поэтому работают для Claude Code, Codex, Gemini CLI и OpenCode, а для Cursor CLI — экспериментально." src="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/harness-support-ru-light.svg">
</picture>

## Установка

ctxray — один исполняемый файл, больше ничего ставить не нужно. Скопируйте строку для своей системы.

macOS и Linux:

```sh
curl -fsSL https://github.com/MairwunNx/ctxray/releases/latest/download/install.sh | sh
```

Windows, в PowerShell:

```powershell
irm https://github.com/MairwunNx/ctxray/releases/latest/download/install.ps1 | iex
```

Или попробуйте в своём проекте, ничего не устанавливая:

```sh
npx @mairwunnx/ctxray inspect
```

<details>
<summary>npm, Homebrew, Scoop, Docker</summary>

Закрепите версию в проекте, чтобы у команды и в CI она была одна:

```sh
npm install --save-dev @mairwunnx/ctxray
```

Homebrew:

```sh
brew install mairwunnx/tap/ctxray
```

Scoop:

```powershell
scoop bucket add mairwunnx https://github.com/MairwunNx/scoop-bucket
scoop install mairwunnx/ctxray
```

Docker, из папки проекта:

```sh
docker run --rm -v "$PWD:/work" ghcr.io/mairwunnx/ctxray inspect
docker run --rm --security-opt seccomp=unconfined -v "$PWD:/work" ghcr.io/mairwunnx/ctxray test
```

Codex запускает команды в собственной песочнице, а стандартный профиль seccomp в Docker не даёт ей стартовать. С `--security-opt seccomp=unconfined` песочница Codex работает. `ctxray doctor` проверяет это внутри контейнера.

</details>

Зеркала, Alpine и машины без интернета описаны на странице [Getting Started](https://github.com/MairwunNx/ctxray/wiki/Getting-Started-RU). 1 ГБ памяти хватает на все слои и все харнессы, по одной сессии за раз. В [системных требованиях](https://github.com/MairwunNx/ctxray/wiki/Getting-Started-RU#системные-требования) — числа по каждому харнессу и сколько добавляют параллельные сессии.

## Быстрый старт

1. Посмотрите, что загружают ваши ИИ-харнессы в этом репозитории:

   ```sh
   npx @mairwunnx/ctxray inspect
   ```

2. Создайте конфиг и пример теста:

   ```sh
   ctxray init
   ```

   Команда пишет `ctxray.config.ts` с Claude Code и Codex и `ctxray/loadout.ctxray.ts` — тест, который проверяет, что каждый харнесс загружает свой корневой файл правил. Редактор увидит типы после `npm install -D @mairwunnx/ctxray`, но запускать тесты ctxray умеет и без этого.

3. Запустите тесты:

   ```sh
   ctxray test
   ```

   Слоям L1–L3 больше ничего не нужно. L4 запускает те ИИ-харнессы, что есть у вас в `PATH`.

4. Закрепите версии харнессов, чтобы CI запускал те же сборки, что и вы, и закоммитьте `ctxray.lock`:

   ```sh
   ctxray harness add claude-code codex
   ```

5. Запускайте тесты в CI. На GitHub:

   ```yaml
   - uses: actions/checkout@v7
   - uses: MairwunNx/ctxray-action@v0
   ```

   В GitLab подключите шаблон из релиза:

   ```yaml
   include:
     - remote: https://github.com/MairwunNx/ctxray/releases/latest/download/ctxray.gitlab-ci.yml

   ctxray:
     extends: .ctxray
   ```

6. Добавьте плагин в Claude Code:

   ```sh
   claude plugin marketplace add MairwunNx/ctxray
   claude plugin install ctxray@ctxray
   ```

   `/ctxray` показывает, что загрузила текущая сессия, а `/ctxray-test` запускает тесты.

## Документация

Руководство — в [вики](https://github.com/MairwunNx/ctxray/wiki/Home-RU):

- [Writing Tests](https://github.com/MairwunNx/ctxray/wiki/Writing-Tests-RU): API тестов, от одного правила до сотни промптов.
- [Configuration](https://github.com/MairwunNx/ctxray/wiki/Configuration-RU) и [Policies](https://github.com/MairwunNx/ctxray/wiki/Policies-RU): все настройки и правила вашей компании.
- [Harnesses](https://github.com/MairwunNx/ctxray/wiki/Harnesses-RU): какие файлы читает каждый ИИ-харнесс и как ctxray это узнаёт.
- [CI Integration](https://github.com/MairwunNx/ctxray/wiki/CI-Integration-RU) и [Enterprise](https://github.com/MairwunNx/ctxray/wiki/Enterprise-RU): GitHub, GitLab, шлюзы, прокси и закрытые контуры.

## Связанные проекты

- **[Feature-Action Architecture](https://github.com/MairwunNx/Feature-Action-Architecture)** — архитектура, по которой написан код ctxray.
- **[Allay AI](https://allay.chat)** — ИИ-помощник для серверов Minecraft, который отвечает игрокам по их настоящей игре.

## Примечания

- **Код от ИИ.** Большую часть кода написали ИИ-агенты.
- **Телеметрии нет.** ctxray никуда не отправляет данные о вас. Он обращается только к провайдеру модели или шлюзу, который вы настроили, и только в тестах, которые запускают ИИ-харнесс.
- **Лицензия.** MIT.

Сделал Павел Ерохин (Pavel Erokhin), он же mairwunnx.
