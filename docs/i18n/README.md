# Documentation languages

The application interface ships English and Russian. Maintained technical documentation stays in English; the [project README](../../README.md) also has a [Russian translation](../../README.ru.md). Other pages do not require translated counterparts.

## Supported sources

- Keep unsuffixed Markdown pages as the English documentation source.
- Maintain `README.md` and `README.ru.md` together when project overview, setup instructions, or links change. Both pages link to each other.
- Do not add Chinese source translations or retired `*.i18n.yaml` consistency records. Generators emit English documents only.
- Russian README prose preserves the English page's facts, warnings, commands, and links. Physical line counts need not match; translation quality remains a review responsibility.

## Verification

`pnpm run verify-translation-pairing` retains its command name for repository callers but checks this language policy rather than universal English/Chinese pairing. It requires both root READMEs, real English and Russian content, reciprocal language links, and rejects unsupported maintained translations and retired sidecars. It never writes translations or hashes.

The existing Markdown gates still check formatting, local links, metadata, and generated references. No generator or documentation check requires a translation of every English page. Follow [translation-rules.md](translation-rules.md) for the Russian entry page and [docs/AGENTS.md](../AGENTS.md) for document structure.

## Scope and exclusions

The language check discovers maintained Markdown and translation sidecars throughout the source repository, including future source directories. Dependency and build outputs, test fixtures and expected output, and the frozen `.agents/notes/archived/` tree are excluded. Frozen archive triplets retain their existing Chinese files and seals; do not rewrite or remove them. Vendored licenses, copyright notices, and third-party content remain unchanged.

Legacy translation-protocol fixtures under `scripts/fixtures/translation-prompt/` test parsing of historical examples. They are not product documentation or supported translation targets and cannot create maintained translations.
