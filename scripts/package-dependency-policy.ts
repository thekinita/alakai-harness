/** Explicit exceptions and Host packages for the published dependency policy. */

/** Packages treated as Client/Host packages without declaring `alakai.client`. */
const CLIENT_FACE_INCLUDE: readonly string[] = []

/** Packages exempted from automatic Client/Host treatment despite declaring `alakai.client`. */
const CLIENT_FACE_EXCLUDE: readonly string[] = [
  '@alakai-harness/alakai-api-session-controller',
  '@alakai-harness/alakai-api-workspace-controller',
]

/** Host-only packages whose peer relays are deliberately flattened. */
const HOST_DEPENDENCY_PACKAGES: readonly string[] = [
  '@alakai-harness/alakai-llm',
  '@alakai-harness/alakai-session',
]

/** Required Cordis services whose Host imports are type-only. */
const REQUIRED_SERVICE_PEERS = {
  '@alakai-harness/alakai-api-terminal-controller': ['@alakai-harness/alakai-subprocess'],
} as const satisfies Readonly<Record<string, readonly string[]>>

/** Development-only package relationships not represented by source imports. */
const CONFIGURATION_ONLY_DEV_DEPENDENCIES = {
  '@alakai-harness/alakai-client-locale': ['@alakai-harness/alakai-api-remotes'],
  '@alakai-harness/alakai-client-ui-conversation': [
    '@alakai-harness/alakai-api-remotes',
    '@alakai-harness/alakai-client-ui-workspace',
  ],
  '@alakai-harness/alakai-client-ui-model-selection': ['@alakai-harness/alakai-client-ui-input-trigger'],
  '@alakai-harness/alakai-client-ui-sidebar': ['@alakai-harness/alakai-client-ui-workspace'],
  '@alakai-harness/alakai-client-ui-subagent': ['@alakai-harness/alakai-client-ui-input-trigger'],
  '@alakai-harness/alakai-client-ui-theme': ['@alakai-harness/alakai-api-remotes'],
  '@alakai-harness/alakai-client-ui-tool': ['@alakai-harness/alakai-api-remotes'],
} as const satisfies Readonly<Record<string, readonly string[]>>

/** Workspace packages whose complete runtime surface is safe across duplicate installations. */
const DUPLICATE_SAFE_PACKAGES: readonly string[] = [
  '@alakai-harness/alakai-brand',
  '@alakai-harness/alakai-lazy-require',
  '@alakai-harness/alakai-typert-protocol',
  '@alakai-harness/alakai-util-code-language',
  '@alakai-harness/alakai-util-crypto',
  '@alakai-harness/alakai-util-values',
]

/**
 * Runtime exports whose values remain valid when npm installs another package copy.
 * New entries are forbidden by default. Automated agents must not add an
 * exception; every addition requires explicit human review and a dedicated,
 * prominent heading in the pull request description.
 */
const SAFE_HOST_DEPENDENCY_EXPORTS = {
  '@alakai-harness/alakai-atomic-write': ['withFileLock', 'writeFileAtomic'],
  '@alakai-harness/alakai-computer-use/brand': ['ComputerUseProviderName'],
  '@alakai-harness/alakai-credentials': ['credentialKey'],
  '@alakai-harness/alakai-deque': ['Deque'],
  // Builds a dispatcher from the resolved proxy policy; the caller owns and closes it.
  '@alakai-harness/alakai-http-proxy': ['createRouteDispatcher'],
  // The Liveshare wire codec and identity helpers are stateless functions over caller-owned values.
  '@alakai-harness/alakai-experimental-liveshare-protocol': [
    'LIVESHARE_CAPABILITIES', 'LIVESHARE_PROTOCOL_VERSION', 'parseRelayFrame', 'parseShareAccessState',
    'parseTunnelWorkerCommand', 'parseTunnelWorkerEvent', 'rawText', 'sendFrame', 'unsupportedFrameRefusal',
    'viewerRequestFields', 'identityFromKey', 'identityKeyOf',
  ],
  // The shipped profile templates are plain data; a consumer reads their bundle names only.
  '@alakai-harness/alakai-official-bundles': ['PROFILE_TEMPLATES'],
  '@alakai-harness/alakai-llm': ['callConfigEquals'],
  '@alakai-harness/alakai-session': ['SessionId'],
  '@alakai-harness/alakai-session-format': ['sessionFormatLogFilename'],
  '@alakai-harness/alakai-storage-domain': ['defineDomain'],
  '@alakai-harness/alakai-timeout': ['MAX_TIMER_DELAY_MS'],
  '@deepseek-ai/schemastery': ['default'],
} as const satisfies HostDependencyExports

/** Runtime exports that require every consumer to resolve the provider's shared peer instance. */
const PEER_REQUIRED_HOST_EXPORTS = {
  // Profile settings must match the installed Node provider's configuration schema.
  '@alakai-harness/alakai-ptc-runtime-node/configuration': ['resolvePersistentExecution'],
  // CUA checks UserQuestionError and preserves AttachmentError from image admission.
  '@alakai-harness/alakai-attachment': ['admitEncodedImages'],
  '@alakai-harness/alakai-user-questions': ['UserQuestionError'],
  // `instanceof` checks need the translator's own class instance.
  '@alakai-harness/alakai-experimental-translator': ['TranslationError'],
  // Stateless; a safe classification would turn the forge panel's forge and worktree peers into dependencies.
  '@alakai-harness/alakai-experimental-forge': ['changeRequestKey'],
  '@alakai-harness/alakai-experimental-worktree': ['generatedWorktreeName'],
  // The forge panel matches ctx.fs failures with `instanceof FsError`.
  '@alakai-harness/alakai-fs': ['FsError'],
  '@alakai-harness/alakai-scope': ['carrierKeyOf', 'createScope', 'scopeOf', 'scopeTarget'],
  // appendPluginRecord writes through the Session class's private log; pluginRecordOf is stateless.
  '@alakai-harness/alakai-session': ['SESSION_FORMAT_VERSION', 'appendPluginRecord', 'pluginRecordOf'],
  '@alakai-harness/alakai-session-persistence': ['SessionPersistenceNotFoundError'],
  // Readers recognize a deadline's TimeoutReason only by `instanceof` against their own copy.
  '@alakai-harness/alakai-timeout': ['deadline'],
} as const satisfies HostDependencyExports

/** Exact import specifier to reviewed runtime exports. */
type HostDependencyExports = Readonly<Record<string, readonly string[]>>

/** Complete configurable input to package dependency classification. */
export interface PackageDependencyPolicy {
  readonly clientFaceInclude: readonly string[]
  readonly clientFaceExclude: readonly string[]
  readonly hostPackages: readonly string[]
  readonly requiredServicePeers?: Readonly<Record<string, readonly string[]>>
  readonly configurationOnlyDevDependencies: Readonly<Record<string, readonly string[]>>
  readonly duplicateSafePackages?: readonly string[]
  readonly safeHostDependencyExports: HostDependencyExports
  readonly peerRequiredHostExports: HostDependencyExports
}

/** Repository dependency policy consumed by verification and benchmarking. */
export const PACKAGE_DEPENDENCY_POLICY: PackageDependencyPolicy = {
  clientFaceInclude: CLIENT_FACE_INCLUDE,
  clientFaceExclude: CLIENT_FACE_EXCLUDE,
  hostPackages: HOST_DEPENDENCY_PACKAGES,
  requiredServicePeers: REQUIRED_SERVICE_PEERS,
  configurationOnlyDevDependencies: CONFIGURATION_ONLY_DEV_DEPENDENCIES,
  duplicateSafePackages: DUPLICATE_SAFE_PACKAGES,
  safeHostDependencyExports: SAFE_HOST_DEPENDENCY_EXPORTS,
  peerRequiredHostExports: PEER_REQUIRED_HOST_EXPORTS,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether a package manifest declares a dynamically loaded Client entry. */
export function hasClientDeclaration(alakaiField: unknown): boolean {
  return isRecord(alakaiField) && Object.hasOwn(alakaiField, 'client')
}
