/**
 * Resolve the public SDK launch configuration to one alakai subprocess.
 * @module @alakai-harness/alakai-sdk-client/launch
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { HarnessClientOptions } from './types.ts'

/** Default bound for a profile to answer the SDK initialize handshake. */
export const DEFAULT_INITIALIZE_TIMEOUT_MS = 10_000

/** Internal generic process launch used by the transport and fake-runtime tests. */
export interface RuntimeProcessOptions {
  command: string
  args: string[]
  cwd?: string
  /** Materialize the complete child environment when the client starts its subprocess. */
  environment: () => NodeJS.ProcessEnv
  description: string
  initializeTimeoutMs: number
  requestTimeoutMs?: number
  shutdownTimeoutMs?: number
  disposeEofGraceMs?: number
  disposeGraceMs?: number
}

/** Node argv plus internal profile patches required by one resolved alakai entry. */
export interface AlakaiNodeLaunch {
  /** Arguments before the profile selector. */
  nodeArgs: string[]
  /** Internal patches applied below caller-supplied patches. */
  patches: string[]
  /** Environment values required by the resolved entry mode. */
  environment: NodeJS.ProcessEnv
}

interface PackageManifest {
  version?: unknown
  bin?: unknown
}

/** Read a package manifest from one resolved package.json URL. */
function manifest(url: string): PackageManifest {
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as PackageManifest
}

/**
 * Resolve and version-check a alakai executable from package manifests.
 * @param alakaiManifestUrl - resolved URL of the alakai package manifest.
 * @param clientManifestUrl - resolved URL of the SDK client manifest.
 * @returns the absolute alakai executable path.
 */
export function resolveAlakaiBinFromManifests(alakaiManifestUrl: string, clientManifestUrl: string): string {
  const alakaiManifest = manifest(alakaiManifestUrl)
  const clientManifest = manifest(clientManifestUrl)
  if (typeof alakaiManifest.version !== 'string' || alakaiManifest.version !== clientManifest.version) {
    throw new Error(`alakai SDK client ${String(clientManifest.version)} requires the same alakai version, got ${String(alakaiManifest.version)}`)
  }
  const bin = typeof alakaiManifest.bin === 'object' && alakaiManifest.bin !== null
    ? (alakaiManifest.bin as Record<string, unknown>).alakai
    : alakaiManifest.bin
  if (typeof bin !== 'string' || bin === '') throw new Error('@alakai-harness/alakai declares no alakai executable')
  return resolve(dirname(fileURLToPath(alakaiManifestUrl)), bin)
}

/**
 * Resolve and version-check the built alakai executable installed with this SDK.
 * @returns the absolute built executable path, whether or not it exists in a source checkout.
 */
export function installedAlakaiBin(): string {
  return resolveAlakaiBinFromManifests(
    import.meta.resolve('@alakai-harness/alakai/package.json'),
    new URL('../package.json', import.meta.url).href,
  )
}

/**
 * Resolve the Node launch for one same-version alakai package.
 * @param alakaiManifestUrl - resolved URL of the alakai package manifest.
 * @param clientManifestUrl - resolved URL of the SDK client manifest.
 * @param sourceLoaderUrl - optional absolute tsx loader URL for deterministic tests.
 * @returns built output, or the source entry plus its compatibility patch and tsx environment.
 */
export function resolveAlakaiNodeLaunchFromManifests(
  alakaiManifestUrl: string,
  clientManifestUrl: string,
  sourceLoaderUrl?: string,
): AlakaiNodeLaunch {
  const bin = resolveAlakaiBinFromManifests(alakaiManifestUrl, clientManifestUrl)
  if (existsSync(bin)) return { nodeArgs: [bin], patches: [], environment: {} }

  const packageDir = dirname(fileURLToPath(alakaiManifestUrl))
  const sourceBin = resolve(packageDir, 'src/bin.ts')
  const sourcePatch = resolve(packageDir, 'src/sdk-source.cordis.patch.yml')
  const sourceTsconfig = resolve(packageDir, 'tsconfig.json')
  if (!existsSync(sourceBin) || !existsSync(sourcePatch) || !existsSync(sourceTsconfig)) {
    throw new Error(
      `@alakai-harness/alakai is missing its built executable ${bin} and complete source launch files ${sourceBin}, ${sourcePatch}, ${sourceTsconfig}`,
    )
  }
  const loader = sourceLoaderUrl ?? import.meta.resolve('tsx/esm')
  return {
    nodeArgs: ['--import', loader, sourceBin],
    patches: [sourcePatch],
    environment: { TSX_TSCONFIG_PATH: sourceTsconfig },
  }
}

/**
 * Resolve the installed alakai package to a built or source Node launch.
 * @returns the launch descriptor for the current checkout or installed package.
 */
function installedAlakaiNodeLaunch(): AlakaiNodeLaunch {
  return resolveAlakaiNodeLaunchFromManifests(
    import.meta.resolve('@alakai-harness/alakai/package.json'),
    new URL('../package.json', import.meta.url).href,
  )
}

/**
 * Resolve caller-relative filesystem inputs and construct canonical alakai argv.
 * @param options - public SDK launch options.
 * @param callerCwd - parent-process directory used for lexical resolution.
 * @returns one generic subprocess spec for the JSON-RPC transport.
 */
export function resolveAlakaiLaunch(
  options: HarnessClientOptions = {},
  callerCwd: string = process.cwd(),
): RuntimeProcessOptions {
  const profile = options.profile ?? 'sdk'
  const alakaiLaunch = options.alakaiBin === undefined
    ? installedAlakaiNodeLaunch()
    : { nodeArgs: [resolve(callerCwd, options.alakaiBin)], patches: [], environment: {} }
  const patches = [
    ...alakaiLaunch.patches,
    ...(options.patches ?? []).map(path => resolve(callerCwd, path)),
  ]
  const alakaiHome = options.alakaiHome === undefined ? undefined : resolve(callerCwd, options.alakaiHome)
  return {
    command: process.execPath,
    args: [...alakaiLaunch.nodeArgs, '--profile', profile, ...patches.flatMap(path => ['--patch', path])],
    ...options.processCwd === undefined ? {} : { cwd: resolve(callerCwd, options.processCwd) },
    environment: () => ({
      ...(options.env ?? process.env),
      ...alakaiLaunch.environment,
      ...alakaiHome === undefined ? {} : { ALAKAI_HOME: alakaiHome },
    }),
    description: `alakai profile ${JSON.stringify(profile)}`,
    initializeTimeoutMs: options.initializeTimeoutMs ?? DEFAULT_INITIALIZE_TIMEOUT_MS,
    ...options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs },
    ...options.shutdownTimeoutMs === undefined ? {} : { shutdownTimeoutMs: options.shutdownTimeoutMs },
    ...options.disposeEofGraceMs === undefined ? {} : { disposeEofGraceMs: options.disposeEofGraceMs },
    ...options.disposeGraceMs === undefined ? {} : { disposeGraceMs: options.disposeGraceMs },
  }
}
