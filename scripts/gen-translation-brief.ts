/** Reject the retired Chinese translation CLI without reading or writing source documents. */

console.error('gen-translation-brief: the English/Chinese translation pipeline is retired. Maintain only README.md and README.ru.md together; see docs/i18n/README.md. This command does not write files.')
process.exitCode = 2
