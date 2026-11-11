import ts from 'typescript'
import { readFile, writeFile, readdir, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

const root = process.cwd()
const out = path.join(root, '.ui-review/pajamas/p01/inventory')
const sha = text => createHash('sha256').update(text).digest('hex')
const slash = value => value.replaceAll('\\', '/')
const files = []
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (['node_modules', 'lib', 'types', 'dist', '.git'].includes(entry.name)) continue
    const target = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(target)
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(target)
  }
}
await walk(path.join(root, 'packages'))
await walk(path.join(root, 'apps/desktop'))
const rows = []
const otherUi = []
const sources = new Map()
const val = node => !node ? null : ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) ? node.text : node.getText()
for (const file of files.sort()) {
  const text = await readFile(file, 'utf8')
  if (!text.includes('.register')) continue
  const rel = slash(path.relative(root, file))
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true)
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text
      const receiver = node.expression.expression.getText(sf)
      if (method === 'register' && /(^|\.)(actionCards|contextMenus|sidebarRightTabs|uiConversation\.(events|views|groups|userText|interactions))$/.test(receiver) && /\/src\/client\//.test(rel)) {
        otherUi.push({ source: rel, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, receiver, argument: node.arguments[0]?.getText(sf), runtime: 'not inspected' })
        sources.set(rel, text)
      }
      if (['register', 'registerFactory'].includes(method) && /(^|\.)slots$/.test(receiver)) {
        const arg = node.arguments[0]
        const options = {}
        const children = []
        if (arg && ts.isObjectLiteralExpression(arg)) for (const prop of arg.properties) {
          if (ts.isPropertyAssignment(prop)) {
            const key = val(prop.name)
            if (['name', 'id', 'key', 'order', 'priority', 'scope'].includes(key)) options[key] = val(prop.initializer)
            if (key === 'children' && ts.isObjectLiteralExpression(prop.initializer)) for (const c of prop.initializer.properties) children.push(val(c.name))
          }
        }
        const test = /\/(tests?|fixtures|__tests__)\//.test(rel) || /\.(test|spec)\./.test(rel)
        const experimental = rel.startsWith('packages/experimental/')
        const owner = rel.startsWith('packages/') ? rel.split('/').slice(0, 3).join('/') : 'apps/desktop'
        rows.push({ source: rel, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, owner, method, ...options, dynamic: !options.name || !arg || !ts.isObjectLiteralExpression(arg), children, component: val(node.arguments[1]), category: test ? 'preview/test-only' : experimental ? 'experimental' : 'product', runtime: 'not inspected', sourceSha256: sha(text) })
        if (!test) sources.set(rel, text)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
}
const decisive = ['packages/bundle/web-app/cordis.patch.yml', 'packages/client/ui-layout/src/client/AppFrame.tsx', 'packages/client/ui-sidebar/src/client/SidebarRoot.tsx', 'packages/client/ui-settings-general/src/client/SettingsRoot.tsx', 'packages/client/ui-conversation/src/client/skeleton/EmptyHero.tsx', 'packages/client/ui-conversation/src/client/locales.ts', 'packages/client/ui-theme/src/client/index.ts', 'packages/experimental/README.md', 'scripts/product-package-policy.ts', 'apps/desktop/src/client/WelcomePage.tsx']
for (const rel of decisive) {
  try { sources.set(rel, await readFile(path.join(root, rel), 'utf8')) } catch { /* Missing source paths stay explicit in the manifest. */ }
}
const manifest = []
for (const [rel, content] of sources) {
  const destination = path.join(out, 'source-snapshot', rel)
  await mkdir(path.dirname(destination), { recursive: true })
  await copyFile(path.join(root, rel), destination)
  manifest.push({ path: rel, sha256: sha(content), bytes: Buffer.byteLength(content) })
}
await mkdir(out, { recursive: true })
await writeFile(path.join(out, 'registrations.json'), JSON.stringify({ kind: 'source inventory; not runtime acceptance', scannedAt: new Date().toISOString(), production: rows.filter(r => r.category !== 'preview/test-only'), testOnly: rows.filter(r => r.category === 'preview/test-only') }, null, 2) + '\n')
await writeFile(path.join(out, 'non-slot-registrations.json'), JSON.stringify(otherUi, null, 2) + '\n')
await writeFile(path.join(out, 'source-manifest.json'), JSON.stringify({ capturedAt: new Date().toISOString(), files: manifest, absentRequestedFiles: decisive.filter(rel => !sources.has(rel)) }, null, 2) + '\n')
const grouped = new Map()
for (const r of rows.filter(r => r.category !== 'preview/test-only')) {
  const list = grouped.get(r.owner) || []; list.push(r); grouped.set(r.owner, list)
}
const table = ['# UI registration source inventory', '', 'Source observations only. Conditional registrations and dynamic options require runtime reconciliation. A call site is not a count of mounted or visible entries. The JSON preserves factories, child declarations, dynamic values and test-only registrations separately.', '', '| Owner | Production call sites | Registered names |', '| -- | -- | -- |']
for (const [owner, list] of grouped) table.push(`| ${owner} | ${list.length} | ${[...new Set(list.map(r => r.name || '(dynamic)'))].join('<br>')} |`)
await writeFile(path.join(out, 'registrations.md'), table.join('\n') + '\n')
console.log(JSON.stringify({ production: rows.filter(r => r.category !== 'preview/test-only').length, testOnly: rows.filter(r => r.category === 'preview/test-only').length, owners: grouped.size, dynamic: rows.filter(r => r.category !== 'preview/test-only' && r.dynamic).length, snapshotFiles: sources.size, missing: decisive.filter(rel => !sources.has(rel)) }))
