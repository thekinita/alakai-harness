import { describe, expect, it } from 'vitest'
import type { NpmPackageLock, RegistryIndex } from './benchmark-npm-resolution.ts'
import {
  assertDualAlakaiInstallLayout,
  assertResolutionWorkBudget,
  buildDualAlakaiRegistry,
  MAX_RESOLUTION_WORK_UNITS,
} from './verify-npm-install-layout.ts'

function validLayout(): NpmPackageLock {
  return {
    lockfileVersion: 3,
    packages: {
      '': { dependencies: { '@alakai-harness/alakai': '0.2.0', 'alakai-previous': 'npm:@alakai-harness/alakai@0.1.0' } },
      'node_modules/@deepseek-ai/cordis': { version: '4.0.1' },
      'node_modules/@alakai-harness/alakai': {
        version: '0.2.0',
        dependencies: { '@alakai-harness/alakai-child': '^0.2.0' },
        peerDependencies: { '@deepseek-ai/cordis': '^4.0.1' },
      },
      'node_modules/@alakai-harness/alakai-child': {
        version: '0.2.0',
        dependencies: { '@alakai-harness/alakai-leaf': '^0.2.0' },
      },
      'node_modules/@alakai-harness/alakai-leaf': { version: '0.2.0' },
      'node_modules/alakai-previous': {
        name: '@alakai-harness/alakai',
        version: '0.1.0',
        dependencies: { '@alakai-harness/alakai-child': '^0.1.0' },
        peerDependencies: { '@deepseek-ai/cordis': '^4.0.1' },
      },
      'node_modules/alakai-previous/node_modules/@alakai-harness/alakai-child': {
        version: '0.1.0',
        dependencies: { '@alakai-harness/alakai-leaf': '^0.1.0' },
      },
      'node_modules/alakai-previous/node_modules/@alakai-harness/alakai-leaf': { version: '0.1.0' },
    },
  }
}

describe('npm install layout verifier', () => {
  it('creates two incompatible versions of every ALAKAI package', () => {
    const index: RegistryIndex = new Map([
      ['@alakai-harness/alakai', new Map([['0.1.1-rc.2', {
        name: '@alakai-harness/alakai',
        version: '0.1.1-rc.2',
        dependencies: { '@alakai-harness/alakai-child': '^0.1.1-rc.2' },
        peerDependencies: { '@deepseek-ai/cordis': '^4.0.1' },
      }]])],
      ['@alakai-harness/alakai-child', new Map([['0.1.1-rc.2', {
        name: '@alakai-harness/alakai-child',
        version: '0.1.1-rc.2',
      }]])],
      ['@deepseek-ai/cordis', new Map([['4.0.1', {
        name: '@deepseek-ai/cordis',
        version: '4.0.1',
      }]])],
    ])

    const dual = buildDualAlakaiRegistry(index, '0.1.1-rc.2')

    expect([...dual.get('@alakai-harness/alakai')?.keys() ?? []]).toEqual(['0.1.0', '0.2.0'])
    expect(dual.get('@alakai-harness/alakai')?.get('0.1.0')).toMatchObject({
      version: '0.1.0',
      dependencies: { '@alakai-harness/alakai-child': '^0.1.0' },
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.1' },
    })
    expect(dual.get('@alakai-harness/alakai')?.get('0.2.0')).toMatchObject({
      version: '0.2.0',
      dependencies: { '@alakai-harness/alakai-child': '^0.2.0' },
    })
    expect(dual.get('@deepseek-ai/cordis')).toBe(index.get('@deepseek-ai/cordis'))
  })

  it('accepts isolated ALAKAI releases with one shared Cordis installation', () => {
    expect(assertDualAlakaiInstallLayout(validLayout())).toEqual({
      alakaiPackagesPerVersion: 3,
      checkedAlakaiEdges: 4,
    })
  })

  it.each([
    ['react', 'node_modules/react'],
    ['react-dom', 'node_modules/react-dom'],
    ['react', 'node_modules/alakai-previous/node_modules/react'],
    ['react-dom', 'node_modules/alakai-previous/node_modules/react-dom'],
  ])('rejects browser runtime %s installed at %s in the ALAKAI-only consumer', (name, path) => {
    const layout = validLayout()
    const packages = { ...layout.packages, [path]: { version: '18.3.1' } }
    expect(() => assertDualAlakaiInstallLayout({ ...layout, packages })).toThrow(
      `${path}: ${name} is a browser build input`,
    )
  })

  it('rejects an internal edge that crosses release versions', () => {
    const layout = validLayout()
    const packages = { ...layout.packages }
    Reflect.deleteProperty(packages, 'node_modules/alakai-previous/node_modules/@alakai-harness/alakai-leaf')

    expect(() => assertDualAlakaiInstallLayout({ ...layout, packages })).toThrow(
      'node_modules/alakai-previous/node_modules/@alakai-harness/alakai-child: dependencies '
      + '@alakai-harness/alakai-leaf resolves to node_modules/@alakai-harness/alakai-leaf@0.2.0, expected 0.1.0',
    )
  })

  it('rejects a second Cordis installation', () => {
    const layout = validLayout()
    const packages = {
      ...layout.packages,
      'node_modules/alakai-previous/node_modules/@deepseek-ai/cordis': { version: '4.0.1' },
    }

    expect(() => assertDualAlakaiInstallLayout({ ...layout, packages })).toThrow(
      'expected one shared @deepseek-ai/cordis',
    )
  })
})

describe('resolution work budget', () => {
  it.each([
    [277, 2524, 699_148],
    [316, 2780, 878_480],
    [316, 2786, 880_376],
    [317, 2786, 883_162],
    [320, 2836, 907_520],
  ])('accepts the measured dual-release graph with %i packages and %i edges', (packages, edges, units) => {
    expect(assertResolutionWorkBudget({ alakaiPackagesPerVersion: packages, checkedAlakaiEdges: edges }))
      .toBe(units)
  })

  it('accepts a graph exactly at the budget and rejects one internal edge above it', () => {
    const packages = 320
    const edgesAtBudget = Math.floor(MAX_RESOLUTION_WORK_UNITS / packages)

    expect(packages * edgesAtBudget).toBe(MAX_RESOLUTION_WORK_UNITS)
    expect(assertResolutionWorkBudget({ alakaiPackagesPerVersion: packages, checkedAlakaiEdges: edgesAtBudget }))
      .toBe(MAX_RESOLUTION_WORK_UNITS)
    expect(() => assertResolutionWorkBudget({
      alakaiPackagesPerVersion: packages,
      checkedAlakaiEdges: edgesAtBudget + 1,
    })).toThrow(`= ${String(MAX_RESOLUTION_WORK_UNITS + packages)} unit(s), budget ${String(MAX_RESOLUTION_WORK_UNITS)} unit(s)`)
  })

  it('accepts the headroom and rejects a runaway graph with its own measured counts', () => {
    expect(assertResolutionWorkBudget({ alakaiPackagesPerVersion: 350, checkedAlakaiEdges: 3200 }))
      .toBe(1_120_000)
    expect(() => assertResolutionWorkBudget({ alakaiPackagesPerVersion: 400, checkedAlakaiEdges: 3000 }))
      .toThrow(`400 package(s) per release x 3000 internal edge(s) = 1200000 unit(s), budget ${String(MAX_RESOLUTION_WORK_UNITS)} unit(s)`)
  })
})
