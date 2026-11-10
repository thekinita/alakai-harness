# README translation guidance

Translate only the root project README between English and Russian. This page is human and agent guidance, not an automatically injected model prompt. Other technical documentation remains English.

1. Read the complete English README and the existing Russian page.
2. Preserve all instructions, warnings, limitations, links, and examples under the [translation rules](translation-rules.md).
3. Write natural technical Russian using the [terminology](terminology.md) and [style samples](style-samples.md).
4. Keep commands, configuration keys, URLs, file paths, versions, and code blocks verbatim.
5. Keep reciprocal `README.md` / `README.ru.md` language links. Do not create Chinese pages or translation sidecars.
6. Review both complete pages for equivalent meaning. Line counts need not match.

The legacy parser's historical template lives only in isolated test fixtures; the documentation build does not invoke a translation pipeline.
