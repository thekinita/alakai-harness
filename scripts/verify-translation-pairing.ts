/** Compatibility command for the supported documentation-language policy, not universal pairing. */

import { resolve } from 'node:path'
import { repositoryDocumentationLanguageProblems } from './documentation-language-policy.ts'

const args = process.argv.slice(2)
let root = resolve(import.meta.dirname, '..')
let list = false
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === '--root') {
    const directory = args[++index]
    if (directory === undefined) throw new Error('--root requires a repository directory')
    root = resolve(directory)
  } else if (arg === '--list') list = true
  else throw new Error(`unsupported argument ${JSON.stringify(arg)}; this command checks the complete English/Russian documentation policy without writing sidecars`)
}
const problems = repositoryDocumentationLanguageProblems(root)
for (const problem of problems) console.error(`verify-translation-pairing: ${problem}`)
if (problems.length > 0) process.exitCode = 1
else console.log(`verify-translation-pairing: English documentation and Russian root README conform${list ? ' (README.md, README.ru.md; no universal pairing)' : ''}.`)
