---
kind: upgrade-guide
description: "The application ships only English and Russian UI locales, and documentation routes serve English without the former language prefix."
---

# English and Russian UI locales

## Change

The shipped UI and Desktop installer support English (`en`) and Russian (`ru`). Chinese, Japanese, Spanish, French, German, and Portuguese are no longer shipped. An unavailable stored language preference falls back to a supported browser or OS language, then English; it is not rewritten automatically. External language-pack plugins remain supported.

First-party typed namespace dictionaries require complete `en` and `ru` dictionaries instead of `zh` and `en`. Package locale resources ship only English and Russian metadata.

Documentation is maintained in English, with a Russian root README. Chinese Markdown translations and their consistency sidecars are removed from active sources. Existing sealed historical archives and third-party notices are unchanged. The documentation site serves English at root routes instead of duplicating English under `/en/` alongside Chinese root pages.

Maintainer tooling follows the same policy: `persistence-changes --prose` accepts only `{ "en": { "summary": "...", "compatibility": "...", "verification": "..." } }` and generates English records and schemas. `verify-translation-pairing` is a corpus-wide read-only language check without `--cached` or `--write`; the translation-brief pipeline is retired.

## Migration

1. Open Settings → General → Language and select **English** or **Русский** to replace a preference for a removed shipped language.
2. Update first-party namespace registrations to `{ en, ru }` and provide both dictionaries. Keep package metadata in `locale/en.json` and `locale/ru.json`; point both detail paths at the English document when no Russian document exists.
3. Replace links to deleted `.zh.md` documents with their English `.md` siblings. Remove `/en/` from documentation-site links.
4. Keep the root README translations consistent. Other English documents need no translated siblings or consistency sidecars.
5. Remove the `zh` property from persistence prose inputs. Replace translation-brief, sidecar-writing, and staged-pairing hook commands with `pnpm run verify-translation-pairing`; maintain the root README translations directly.
6. Confirm that the language selector offers the two shipped languages and run `pnpm run check:i18n` and `pnpm run verify-translation-pairing` in a source checkout.
