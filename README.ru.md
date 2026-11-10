# Alakaʻi Harness

[English](README.md) | Русский

Alakaʻi Harness (`dsh`) — открытая среда для работы ИИ-агентов, разработанная [DeepSeek AI](https://deepseek.com).

В её основе — архитектура **«всё является плагином»** и фреймворк [Cordis](https://github.com/cordiverse/cordis), принципы которого описаны в статье [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Документация: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## Предварительная версия для разработчиков

Alakaʻi Harness находится на стадии _предварительной версии для разработчиков_ и быстро меняется. **ОБНОВЛЕНИЯ БУДУТ НАРУШАТЬ ОБРАТНУЮ СОВМЕСТИМОСТЬ.**

Перед запуском ознакомьтесь с [предупреждением о безопасности](SAFETY.md).

## Запуск

### Запуск из `npm`

Установите `Node.js`, затем выполните:

```sh
npx @deepseek-ai/dsh web
```

По умолчанию команда запускает веб-интерфейс по адресу `http://127.0.0.1:3080` и при локальном запуске открывает его в браузере по умолчанию. При запуске через SSH команда только выводит URL сервера, поскольку локальным адресом переадресации управляет SSH-клиент или редактор. Чтобы запустить сервер без открытия браузера, добавьте `--no-open`. Подробнее — в [руководстве по веб-интерфейсу](docs/user/guide/index.md).

### Запуск из исходного кода

Для запуска из репозитория:

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` собирает необходимые артефакты репозитория. `pnpm dsh web` использует готовые артефакты без повторной сборки.

## Сообщество и поддержка

- Отзывы и сообщения об ошибках можно отправлять через [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).
- Добавьте тему [`dsh-plugin`](https://github.com/topics/dsh-plugin) в репозиторий своего плагина, чтобы его было проще найти.
- Присоединяйтесь к <a href="https://discord.gg/4MrtZUhpxg">сообществу DeepSeek Harness в Discord</a>.

## Участие в разработке

См. [CONTRIBUTING.md](CONTRIBUTING.md).

## Разработка

Начните с [руководства по разработке](docs/development.md) и [документации по архитектуре](docs/architecture.md).

`pnpm run dev:web` в одном терминале собирает и запускает приложение, а затем пересобирает клиентские пакеты при изменении исходного кода. `make help` выводит соответствующие Make-цели для веб- и настольного приложения; полная таблица команд находится в разделе запуска приложений руководства по разработке.

Агенты должны следовать [AGENTS.md](AGENTS.md).

## Цитирование

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## Лицензия

[MIT](LICENSE)

Сторонние зависимости и их лицензии перечислены в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
