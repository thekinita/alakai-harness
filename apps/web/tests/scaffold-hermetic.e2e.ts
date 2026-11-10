import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type {} from '@alakai-harness/alakai-skill'
import { SessionId } from '@alakai-harness/alakai-session'
import type {} from '@alakai-harness/alakai-agent-preset-registry'
import { launchWebScaffold, type WebScaffold } from './scaffold.ts'

async function writeSkill(root: string, name: string): Promise<void> {
  const bundle = join(root, name)
  await mkdir(bundle, { recursive: true })
  await writeFile(join(bundle, 'SKILL.md'), `---
name: ${name}
description: Must not enter the Web replay scaffold
---

Ambient host state.
`)
}

it('isolates replay skill discovery from every ambient host root', async () => {
  const ambient = await mkdtemp(join(tmpdir(), 'alakai-web-ambient-skills-'))
  const alakaiHome = join(ambient, 'alakai-home')
  const agentsHome = join(ambient, 'agents-home')
  const bundled = join(ambient, 'bundled')
  await Promise.all([
    writeSkill(join(alakaiHome, 'skills'), 'ambient-alakai'),
    writeSkill(join(agentsHome, 'skills'), 'ambient-agents'),
    writeSkill(bundled, 'ambient-bundled'),
  ])

  const originalAlakaiHome = process.env.ALAKAI_HOME
  const originalAgentsHome = process.env.ALAKAI_AGENTS_HOME
  const originalBundled = process.env.ALAKAI_BUNDLED_SKILL_DIR
  process.env.ALAKAI_HOME = alakaiHome
  process.env.ALAKAI_AGENTS_HOME = agentsHome
  process.env.ALAKAI_BUNDLED_SKILL_DIR = bundled
  let scaffold: WebScaffold | undefined
  try {
    scaffold = await launchWebScaffold()
    const ctx = scaffold.ctx
    // Local skill discovery belongs to the agent's preset LAYER of the host
    // registry, so the roots under test are only reachable through a composed
    // agent's view — the same scope the `skills/list` Remote resolves for a
    // browser request about a session.
    const handle = await ctx.agents.create({
      sessionId: SessionId('hermetic-skills'),
      setup: agentCtx => ctx.agentPresets.mount(agentCtx).then(() => undefined),
    })
    try {
      const skills = ctx.get('skills')
      if (skills === undefined) throw new Error('the composition mounts no skill registry')
      const names = (await skills.list({ cwd: scaffold.workspaceCwd, scope: handle.agent })).map(skill => skill.name)
      expect(names).not.toContain('ambient-alakai')
      expect(names).not.toContain('ambient-agents')
      expect(names).not.toContain('ambient-bundled')
    } finally {
      await handle.dispose()
    }
  } finally {
    try {
      await scaffold?.close()
    } finally {
      if (originalAlakaiHome === undefined) delete process.env.ALAKAI_HOME
      else process.env.ALAKAI_HOME = originalAlakaiHome
      if (originalAgentsHome === undefined) delete process.env.ALAKAI_AGENTS_HOME
      else process.env.ALAKAI_AGENTS_HOME = originalAgentsHome
      if (originalBundled === undefined) delete process.env.ALAKAI_BUNDLED_SKILL_DIR
      else process.env.ALAKAI_BUNDLED_SKILL_DIR = originalBundled
      await rm(ambient, { recursive: true, force: true })
    }
  }
})
