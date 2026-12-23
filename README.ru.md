[English](README.md) | **Русский**

# TDD-разборы задач LeetCode и проектные видео

Пайплайн: **условие с LeetCode → генерация сценария/тестов/решения через OpenCode → проверка Maven/JUnit (RED → GREEN) → озвучка на русском (Qwen3-TTS локально на RTX 3060) → таймлайн → рендер Remotion**.

Тот же пайплайн поддерживает **проектные видео** — презентации и обзоры без LeetCode-задачи (`kind: "project"`, сцены `flow` и `compare`).

Пилотная задача — [Two Sum](https://leetcode.com/problems/two-sum/) (Easy).

Код и документация репозитория — на английском. Примеры контента в `content/` и сгенерированная озвучка — на русском, потому что ролики канала русскоязычные.

## Содержание

- [Что готово](#что-готово)
- [Как устроено видео](#как-устроено-видео)
- [Требования](#требования)
- [Быстрый старт](#быстрый-старт)
- [Документация](#документация)
- [Заливка на YouTube](#заливка-на-youtube)
- [Лицензия](#лицензия)
- [Замечания и ограничения](#замечания-и-ограничения)

## Что готово

Сейчас готовы **5 видео**. Статус их публикации — в [`docs/YOUTUBE_CHANNEL_STATE.md`](docs/YOUTUBE_CHANNEL_STATE.md).

**Контент готов для всех 26 задач LeetCode** (`script.json`, `Solution.java`, `SolutionTest.java`, `validation.json`, `stress/`; 26/26 `validate` RED→GREEN OK). У остальных 21 задачи видео ещё нет.

**В работе:** `project-overview` — проектное видео «YouTube Video Factory — Как задача превращается в видео». Черновик собран в `out/project-overview/` и требует доработки.

Параметры готовых роликов:

- **голос** — Qwen-клон голоса автора (локальный референс в репозиторий не входит);
- **видео** — 1920×1080, 30 fps, H.264 + AAC 48 кГц stereo, `+faststart`;
- **звук** — mastering до **−16 LUFS**, TP ≤ −1.5 dBTP;
- **субтитры** не запекаются; рядом лежит `subtitles.srt` для YouTube (русский, оригинальный текст сценария с нормальной орфографией, короткие реплики по таймингам слов, до 44 символов в строке);
- в каждой папке `out/<slug>/` — `video.mp4`, `thumbnail.png`, `description.md`, `subtitles.srt`.

## Как устроено видео

LeetCode-разбор — 11 сцен в стиле TDD:

| # | Сцена | Что происходит |
|---|---|---|
| 1 | Титул | Задача, сложность, тема |
| 2 | Условие и примеры | Разбор условия на русском |
| 3 | Наивный подход | O(n²) и его ограничения |
| 4 | Идея за один проход | Диаграмма массива и `seen` (HashMap) |
| 5 | Инвариант и сложность | Формулировка инварианта и оценка сложности |
| 6 | Пишем `SolutionTest.java` | JUnit 5, код печатается под озвучку |
| 7 | RED | Запуск тестов на заглушке, реальный вывод Maven |
| 8 | Пишем `Solution.java` | Решение блоками под озвучку |
| 9 | Трассировка | Код и диаграмма на примере |
| 10 | GREEN | Запуск тестов, реальный вывод Maven |
| 11 | Итоги | Короткое резюме |

**Проектные видео** (`kind: "project"`) собираются из тех же сцен, но без LeetCode-плашки и сценария с тестами/решением. В них доступны сцены `flow` (пайплайн или пошаговая схема) и `compare` (две колонки с выводом), а `description.md` генерируется как обычное описание с главами и ссылкой на репозиторий. Пример — `content/project-overview`.

## Требования

| Компонент | Требование | Примечания |
|---|---|---|
| ОС | Windows, Linux | CI запускает unit-тесты на Ubuntu и Windows; полные render/validate/voice запускаются вручную (Linux: [docs/LINUX.md](docs/LINUX.md)) |
| Node.js | 24+ | CLI, Remotion, TypeScript-инструменты; ставьте зависимости отдельно под каждую ОС (`npm ci` на Linux; не копируйте `node_modules/` из Windows) |
| Python | 3.12 в `.venv` | воркеры Qwen/Whisper/Silero/edge TTS и flicker-проверка рендера; создавайте `.venv` на той же ОС (Linux: `.venv/bin/python`, Windows: `.venv\Scripts\python.exe`); переопределяется абсолютным путём в `VOICE_PYTHON` |
| Java | JDK 21 с `javac` | Maven/JUnit-валидация; ищется в `JDK_HOME`, `JAVA_HOME` (должен содержать `bin/javac`), `~/.jdks/*21*`, а на Linux — в `/usr/lib/jvm/*21*`. Один только JRE не проходит `validate` |
| Maven | 3.x | шаг `validate` (`mvn` в `PATH`) |
| ffmpeg / ffprobe | актуальные, в `PATH` | конвертация аудио, loudnorm-мастеринг, постобработка видео, flicker-проверка; ставьте системный пакет — встроенный ffmpeg Remotion урезан |
| OpenCode CLI | v2.6.7 (`@opencode/cli`), точная версия закреплена в `package.json`; ставится через `npm ci` | шаг `generate` использует локальный `node_modules/@opencode/cli/bin/opencode.exe` (`opencode run ...`); генератор задаёт `cwd` и `PWD` для рабочей директории и не передаёт `--dir` — см. [`docs/LINUX.md`](docs/LINUX.md#opencode-cli-generate) |
| NVIDIA GPU | опционально; **рекомендуется от 8 ГБ VRAM** для локального Qwen TTS и GPU-выравнивания | проверено на RTX 3060 12 ГБ; Qwen3-TTS 1.7B занимает пик ~4,6 ГБ плюс faster-whisper large-v3. Рендер, Maven и timeline работают на CPU; выравнивание Whisper можно запустить на CPU (`align.device: "cpu"`), но медленнее; `edge-tts` и Silero GPU не требуют |
| Диск | ~12 ГБ под модели + место под рендеры и аудио-кэш | модели лежат в `models/` |
| RAM | рекомендуется 16 ГБ+ для параллельных рендеров | замеры проводились на 64 ГБ |
| Сеть | нужна для `npm ci`, `fetch`, `generate`, `edge-tts` и первого рендера | при первом рендере Remotion скачивает Linux Chrome Headless Shell (~102 МБ); локальные Qwen/Whisper/Remotion работают офлайн после установки моделей и зависимостей |

Подробности о размерах моделей, VRAM и ограничениях CPU-режима — в [`docs/VOICE.md`](docs/VOICE.md#models-and-environment). На Linux с NVIDIA `align_whisper.py` сам подгружает CUDA/cuDNN-библиотеки из `torch/lib` и `site-packages/nvidia/*/lib`. Установка и настройка Linux, Python-окружение и особенности платформы — в [`docs/LINUX.md`](docs/LINUX.md).

## Быстрый старт

```bash
npm install
npm test                                   # unit-тесты инфраструктуры (node:test + Python unittest)
# один раз: модели лежат в models/, а .venv создан под текущую ОС (см. docs/LINUX.md)

npx tsx src/cli.ts fetch two-sum          # условие → content/two-sum/problem.json, statement.md
npx tsx src/cli.ts generate two-sum       # OpenCode пишет script.json, Solution.java, SolutionTest.java (с авто-исправлениями)
npx tsx src/cli.ts check two-sum          # zod-схема + ссылки atSegment + покрытие blocks
npx tsx src/cli.ts stress two-sum         # Silero Stress: ударения во всех репликах + флаги омографов → content/two-sum/stress/
npx tsx src/cli.ts validate two-sum       # Maven: RED на заглушке, GREEN 6/6 → validation.json
npx tsx src/cli.ts voice two-sum          # озвучка + word timestamps (кэш) → manifest.json, public/audio/two-sum/
npx tsx src/cli.ts timeline two-sum       # public/props/two-sum.json, content/two-sum/timeline.json, out/two-sum/description.md
npx tsx src/cli.ts render two-sum         # Remotion → out/two-sum/video.mp4 + thumbnail.png + subtitles.srt
```

Всё сразу для LeetCode-задачи (кэшированные шаги переиспользуются):

```bash
npx tsx src/cli.ts build two-sum
```

Несколько задач пачкой (озвучка одного slug'а перекрывается с рендером другого; см. [`docs/PIPELINE.md`](docs/PIPELINE.md#batch-run)):

```bash
npx tsx src/cli.ts batch two-sum valid-parentheses
```

Проектное видео — без `fetch`/`generate`/`validate`:

```bash
npx tsx src/cli.ts check project-overview
npx tsx src/cli.ts stress project-overview
npx tsx src/cli.ts build project-overview
```

Голосовые варианты, отладочные команды и подробности шагов — в [`docs/PIPELINE.md`](docs/PIPELINE.md) и [`docs/VOICE.md`](docs/VOICE.md).

## Документация

| Документ | О чём |
|---|---|
| [`docs/PIPELINE.md`](docs/PIPELINE.md) | шаги пайплайна, схема `script.json`, проектный режим, проверки рендера, отладочные команды |
| [`docs/LINUX.md`](docs/LINUX.md) | установка и настройка Linux, Python-окружение, особенности платформы и устранение проблем |
| [`docs/VOICE.md`](docs/VOICE.md) | движки и голоса, варианты озвучки, словарь произношения, проверка ударений, модели и VRAM |
| [`docs/RULES.md`](docs/RULES.md) | правила тестов, визуала и тайминга, текста, звука и описаний |
| [`docs/AUTHORING.md`](docs/AUTHORING.md) | руководство автора сценария: `script.json`, типы сцен, Java-код и тесты |
| [`docs/YOUTUBE.md`](docs/YOUTUBE.md) | руководство по заливке на YouTube: OAuth, команды, квоты, грабли |
| [`docs/YOUTUBE_CHANNEL_STATE.md`](docs/YOUTUBE_CHANNEL_STATE.md) | текущее состояние канала: опубликованные и запланированные видео |
| [`docs/example-script.json`](docs/example-script.json) | полный пример сценария (русская озвучка) |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | архитектурные и продуктовые решения, надёжность TTS и правила публичного репозитория |

## Заливка на YouTube

Полное руководство (квоты, грабли, состояние канала) — [`docs/YOUTUBE.md`](docs/YOUTUBE.md). Скрипты — `scripts/youtube/`.

**Подключение** хранится в `.env` в корне (шаблон — `.env.example`, сам `.env` в `.gitignore`): OAuth Desktop-клиент (`YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`), `YOUTUBE_REFRESH_TOKEN`, плейлист (`YOUTUBE_PLAYLIST_ID` — хаб «Алгоритмы по темам»), при необходимости `YOUTUBE_CATEGORY_ID` (28), `YOUTUBE_LANGUAGE` (ru), `YOUTUBE_PRIVACY` (private). Токен получается командой `npm run youtube-auth`: она открывает браузер и сама записывает `YOUTUBE_REFRESH_TOKEN` в `.env`.

```bash
npm run youtube-upload -- two-sum                            # dry-run: название, описание, главы, теги, плейлист
npm run youtube-upload -- two-sum -- --apply                 # залить video.mp4 + thumbnail.png + subtitles.srt как private-черновик
npm run youtube-upload -- two-sum -- --apply --id=<videoId>  # оформить ролик, загруженный вручную через Studio
npm run youtube-delete -- <videoId> -- --apply               # удалить видео и почистить «Deleted video» из плейлистов
```

`youtube-upload --apply` загружает `out/<slug>/video.mp4`, ставит название и описание из `description.md` (главы, хештеги, блок «Поддержать канал / GitHub»; `## Файлы` отбрасывается), теги, категорию, язык, превью `thumbnail.png`, субтитры `subtitles.srt` (дорожка `standard`, `ru`, «Русский») и добавляет видео в плейлист. По умолчанию видео `private` и не публикуется.

Ориентиры по квоте (10 000 единиц/сутки, сброс в 11:00 по Минску): полная загрузка через API — 2 100 единиц (4 видео/день); загрузка ролика вручную через Studio + `--id=<videoId>` — ~550 единиц (до ~18/день); если субтитры тоже загрузить вручную (язык «Русский», `.srt`) — ~150 единиц. Лог операций — `logs/youtube-uploads.csv` (в `.gitignore`).

## Лицензия

MIT — см. [`LICENSE`](LICENSE). Информация об атрибуции — в [`NOTICE`](NOTICE).

## Замечания и ограничения

- **OpenCode и модель генерации (важно для биллинга).** В корне проекта лежит `opencode.json` с `"model": "opencode-go/deepseek-v4.1-flash"` — это дефолтная модель для любых `opencode run` в этой папке, привязанная к подписке OpenCode Go. Дополнительно генератор сам передаёт `-m opencode-go/deepseek-v4.1-flash` (константа `GENERATION_MODEL` в `src/generate/opencode.ts`) и печатает модель в логе. Переопределить её можно только осознанно через `OPENCODE_MODEL`; если модель не начинается с `opencode-go/`, генератор выводит предупреждение про pay-as-you-go (OpenCode Zen) и требует `OPENCODE_ALLOW_NON_GO=1`. Поле `cost` в событиях — расчётная стоимость по прайсу модели, а не подтверждение списания; фактические списания — в биллинге OpenCode. V2 SDK (`@opencode/sdk` 2.6.7) из Node всё ещё падает с `Model unavailable: opencode-go/deepseek-v4.1-flash` для модели подписки Go (а бесплатная модель упирается в лимит бесплатного использования), поэтому генерация идёт через CLI (тот же OpenCode). Проверить SDK можно командой `npm run probe-sdk -- opencode-go/deepseek-v4.1-flash`.
- **Совместимость OpenCode CLI.** `generate` запускает `opencode run --format json --auto -m <model>` без `--dir` и выставляет оба параметра `cwd` и `PWD` на корень проекта. CLI закреплён точной зависимостью `@opencode/cli@2.6.7` в `package.json` и `package-lock.json`; `npm ci` ставит платформенный бинарник в `node_modules/@opencode/cli/bin/opencode.exe`, который генератор предпочитает глобальному `opencode` в `PATH`. Проверенная база: **v2.6.7 на Windows и Linux**. Генератор зависит от флагов CLI и JSON-формата событий (`--format json`, `--auto`, `-m`, `--session`); обновляйте `@opencode/cli` осознанно и проверяйте `generate` после смены версии — см. [`docs/LINUX.md`](docs/LINUX.md#opencode-cli-generate).
- **JDK.** В проекте не полагаемся на унаследованный `JAVA_HOME`: `findJdk()` берёт `JDK_HOME`, затем существующий `JAVA_HOME`, затем `~/.jdks/*21*` (например, `~/.jdks/corretto-21.0.13.1`). Для Linux см. [`docs/LINUX.md`](docs/LINUX.md).
- **edge-tts.** Неофициальный и нестабильный; для продакшена озвучки не используется.
- **Права.** Для клонирования используйте только свой голос или голос с явным согласием; веса Qwen3-TTS — Apache 2.0, Silero TTS — см. лицензию пакета `silero`, XTTS-v2 — некоммерческая лицензия.
