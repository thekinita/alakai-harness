---
name: alakai-translate-docs
description: Manually maintain the English and Russian root README translations without expanding documentation translation scope.
disable-model-invocation: true
user-invocable: true
---

# Translate the root README

Run this workflow only when the user explicitly invokes `alakai-translate-docs`. Ordinary documentation edits follow [docs/AGENTS.md](../../../docs/AGENTS.md).

## Scope

Maintain [README.md](../../../README.md) and [README.ru.md](../../../README.ru.md) in English and Russian. Other documentation stays English unless the user explicitly expands translation scope. Never translate, update, move, or delete sealed files under `.agents/notes/archived/`, or modify vendored documentation and legal notices as translation cleanup.

## Update a translation

1. Read both README files and the changed source sections. Preserve the meaning, warnings, prerequisites, commands, and links; update only the affected translation.
2. Write natural technical English or Russian. Keep package names, configuration keys, code blocks, and external URLs unchanged. Russian links target the existing English documents when no Russian translation exists.
3. Preserve the section order and reciprocal language links: `English | [Русский](README.ru.md)` and `[English](README.md) | Русский`. Do not create Chinese translations or consistency sidecars.
4. Compare the completed text with its source for omissions and added claims. Read it independently for clarity. Follow [alakai-prose-standard](../alakai-prose-standard/SKILL.md).
5. Run `pnpm run verify-translation-pairing` and `pnpm run verify-md-links`. Report the translated sections and checks actually run.
