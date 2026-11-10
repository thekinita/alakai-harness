/** Platform-neutral assembly of generated Host Remote contributions. */

import type { Context } from '@deepseek-ai/cordis'
import productAnalyticsRemote from '@alakai-harness/alakai-client-product-analytics/remote'
export type {} from '@alakai-harness/alakai-client-product-analytics/remote'
import agentPresetsRemote from '@alakai-harness/alakai-agent-preset-registry/remote'
import userQuestionsRemote from '@alakai-harness/alakai-user-questions/remote'
import commandsRemote from '@alakai-harness/alakai-commands/remote'
import agentTeamsRemote from '@alakai-harness/alakai-agent-team/remote'
export type {} from '@alakai-harness/alakai-agent-team/remote'
import accountRemote from '@alakai-harness/alakai-api-account-controller/remote'
import settingsControllerRemote from '@alakai-harness/alakai-api-settings-controller/remote'
import officeToPdfRemote from '@alakai-harness/alakai-office-to-pdf/remote'
import goalsRemote from '@alakai-harness/alakai-goal/remote'
import scheduleRemote from '@alakai-harness/alakai-schedule/remote'
import llmRemote from '@alakai-harness/alakai-llm/remote'
import dynamicRemote from '@alakai-harness/alakai-cordis-host-runner/remote'
import pluginManagerRemote from '@alakai-harness/alakai-plugin-manager/remote'
import mcpManagerRemote from '@alakai-harness/alakai-mcp-manager/remote'
import toolResultsRemote from '@alakai-harness/alakai-client-ui-trajectory/remote'
import pluginRegistryProbeRemote from '@alakai-harness/alakai-client-ui-plugin-manager/remote'
import pluginMarketRemote from '@alakai-harness/alakai-plugin-market/remote'
import pluginInventoryRemote from '@alakai-harness/alakai-host-plugin-inventory/remote'
import messageFeedbackRemote from '@alakai-harness/alakai-message-feedback/remote'
import permissionPresetsRemote from '@alakai-harness/alakai-permission-presets/remote'
import sessionFeedbackRemote from '@alakai-harness/alakai-command-feedback/remote'
import fileUploadsRemote from '@alakai-harness/alakai-client-file-upload/remote'
import sessionReferencesRemote from '@alakai-harness/alakai-session-reference/remote'
import subagentsRemote from '@alakai-harness/alakai-subagent/remote'
import sessionRemote from '@alakai-harness/alakai-api-session-controller/remote'
import jobRemote from '@alakai-harness/alakai-api-job-controller/remote'
import workspaceRemote from '@alakai-harness/alakai-api-workspace-controller/remote'
import terminalRemote from '@alakai-harness/alakai-api-terminal-controller/remote'
import workspaceFilesRemote from '@alakai-harness/alakai-api-workspace-files/remote'
import webRemote from '@alakai-harness/alakai-web/remote'
import type { ClientRemote } from '@alakai-harness/alakai-api-gateway/client'

export type { ClientRemote } from '@alakai-harness/alakai-api-gateway/client'
export type {
  BundleDetail, BundleInfo, BundleRowInfo, ChangeResult, IncompatiblePlugin, InspectOptions, InstallBundleOptions, InstallSpecKind,
  ManagementError, PackageResult,
  PluginChange, PluginEntryId, PluginInfo, PluginInspectProblem, PluginInstallCancellation, PluginInstallFailureKind,
  PluginInstallLogChunk, PluginInstallProgress, PluginInstallRequestId, PluginRegistries, PluginSpecInspection,
  PluginUpdateProgress, PluginUpdateResult, PluginUpdateStep, PluginVersion, PluginVersionList, RegistryAttempt,
  ReadOnlyReason, Registry, RestartReason,
} from '@alakai-harness/alakai-plugin-manager/types'
export type { McpManagedServerStatus, McpManagedServerView } from '@alakai-harness/alakai-mcp-manager/types'
export type {} from '@alakai-harness/alakai-plugin-manager/remote'
export type {} from '@alakai-harness/alakai-mcp-manager/remote'
export type {} from '@alakai-harness/alakai-client-ui-plugin-manager/remote'
export type {} from '@alakai-harness/alakai-client-ui-trajectory/remote'
export type {} from '@alakai-harness/alakai-plugin-market/remote'
export type {
  MarketCompatibility, MarketIndexSummary, MarketInstallation, MarketInstallationStatus, MarketListingEntry, MarketListingVersion,
  MarketQuery, MarketSearchResult, MarketSort, PluginDetail, PluginDetailDocumentId, PluginDetailOrigin,
} from '@alakai-harness/alakai-plugin-market/types'
export type { PluginInventorySnapshot } from '@alakai-harness/alakai-host-plugin-inventory/types'
export type {} from '@alakai-harness/alakai-agent-preset-registry/remote'
export type {} from '@alakai-harness/alakai-user-questions/remote'
export type {} from '@alakai-harness/alakai-commands/remote'
export type {} from '@alakai-harness/alakai-web/remote'
export type {} from '@alakai-harness/alakai-api-settings-controller/remote'
export type { AuthorizationAnswer, AuthorizationQuestion, AuthorizationUpdate, AuthorizationView } from '@alakai-harness/alakai-api-settings-controller/types'
export type {} from '@alakai-harness/alakai-api-account-controller/remote'
export type {} from '@alakai-harness/alakai-goal/remote'
export type {} from '@alakai-harness/alakai-schedule/remote'
export type {} from '@alakai-harness/alakai-office-to-pdf/remote'
export type {} from '@alakai-harness/alakai-llm/remote'
export type {} from '@alakai-harness/alakai-host-plugin-inventory/remote'
export type {} from '@alakai-harness/alakai-message-feedback/remote'
export type {} from '@alakai-harness/alakai-permission-presets/remote'
export type {} from '@alakai-harness/alakai-command-feedback/remote'
export type {} from '@alakai-harness/alakai-client-file-upload/remote'
export type {} from '@alakai-harness/alakai-session-reference/remote'
export type {} from '@alakai-harness/alakai-subagent/remote'
export type * from '@alakai-harness/alakai-subagent/client'
export type {} from '@alakai-harness/alakai-api-session-controller/remote'
export type * from '@alakai-harness/alakai-api-session-controller/types'
export type {} from '@alakai-harness/alakai-api-job-controller/remote'
export type * from '@alakai-harness/alakai-api-job-controller/types'
export type {} from '@alakai-harness/alakai-api-workspace-controller/remote'
export type * from '@alakai-harness/alakai-api-workspace-controller/types'
export type {} from '@alakai-harness/alakai-api-workspace-files/remote'
export type * from '@alakai-harness/alakai-api-workspace-files/types'
export type {} from '@alakai-harness/alakai-api-terminal-controller/remote'
export type * from '@alakai-harness/alakai-api-terminal-controller/types'
// The forwarded-event allowlist's selection seat: without it in the consumer's
// compilation face `TypertRemoteEvent` is `never` and every `$on` call fails.
export type { ApiRemoteForwardedEvent } from '../types.ts'
// The owner packages' client-safe `./types` exports supply the `Events`
// signatures `$on` hands to a listener, so a consumer reads the very
// declaration the Host emits rather than a flattened restatement of it.
export type {} from '@alakai-harness/alakai-commands/types'
export type {} from '@alakai-harness/alakai-web/types'
export type {} from '@alakai-harness/alakai-cordis-host-runner/types'
export type {} from '@alakai-harness/alakai-credentials/types'
export type {} from '@alakai-harness/alakai-llm/types'
export type {} from '@alakai-harness/alakai-agent-preset-registry/types'
export type {} from '@alakai-harness/alakai-permission-presets/types'
export type {} from '@alakai-harness/alakai-settings/types'
export type {} from '@alakai-harness/alakai-user-approval/types'
export type {} from '@alakai-harness/alakai-user-questions/types'
export type {} from '@alakai-harness/alakai-api-session-controller/types'

/**
 * The carrier's Client-facing types, re-exported so a business package names one
 * assembly package instead of both this facade and the Connection plugin. Type-only:
 * the carrier's runtime values stay behind their own module edge.
 */
export type {
  ConnectionHandle, ConnectionSinks, ContentBlock,
  MessageId,
  RpcId, RpcRequest, RpcResponse, RpcResult, SessionId,
  StreamChunk,
} from '@alakai-harness/alakai-client-connection/client'
export type {} from '@alakai-harness/alakai-api-gateway/client'
export type {} from '@alakai-harness/alakai-cordis-host-runner/remote'

// The payload vocabulary of the selected namespaces, re-exported so a Client
// contribution can name what it sends and receives without importing a Host
// package: this assembly is the one place both planes legitimately meet.
export type {
  ApprovalRequestId,
  CordisHalfState,
  CordisDynamicPackageId,
  CordisDynamicPluginId,
  CordisDynamicPluginRunId,
  CordisDynamicRunMode,
  CordisInspectMethodManifest,
  CordisInspectPlatform,
  CordisInspectProviderManifest,
  CordisInspectProviderView,
  CordisInspectQueryRequest,
  CordisInspectQueryResolution,
  CordisInspectQueryResolved,
  CordisInspectRequestId,
  CordisInspectResolveAck,
  CordisRunDiagnostic,
  CordisRunStatus,
  DynamicCordisClientSource,
  DynamicCordisHostHalfResult,
  DynamicCordisInventoryRow,
  DynamicCordisInvokeResult,
  DynamicCordisPackage,
  DynamicCordisRequestResolved,
  DynamicCordisResolveAck,
  DynamicCordisRetracted,
  DynamicCordisRunRequest,
  DynamicCordisRunResolution,
  DynamicCordisRunAttempt,
  DynamicCordisRunResponse,
  DynamicCordisStopResponse,
  DynamicCordisUndefineReceipt,
  RequestRunOutcome,
} from '@alakai-harness/alakai-cordis-host-runner/types'
// Credential state vocabulary for the credentials namespace (values never ride it).
export type { CredentialInfo } from '@alakai-harness/alakai-credentials/types'
// Redacted namespace vocabulary for the settings namespace (secrets never ride
// it). It travels with its seam, whose `./types` the Client face already reads.
export type {
  SettingsDescribeValue, SettingsNamespaceView, SettingsPathOpView, SettingsSecretView,
} from '@alakai-harness/alakai-settings/types'
// Provider registry and discovery vocabulary for the llm namespace.
export type {
  LlmConfigurableProvider, LlmDiscoveredModel,
  LlmModelDiscoveryRequest, LlmNativeAuth, LlmProviderInfo,
} from '@alakai-harness/alakai-llm/types'
// Reference-discovery result vocabulary for the fileReferences and
// sessionReferenceResolver namespaces.
export type { FileReferenceCandidate } from '@alakai-harness/alakai-file-reference/types'
export type { SessionReferenceMentionCandidate } from '@alakai-harness/alakai-session-reference/types'

// The Remote failure vocabulary, re-exported so business packages keep naming
// this assembly alone. Types only: a value export would make spec imports load
// this module's owner /remote artifacts; specs take RemoteError from
// alakai-client-test-runtime instead.
export type {
  RemoteErrorCode, RemoteErrorDetailsMap, RemoteFailure, RemoteResult,
} from '@alakai-harness/alakai-typert-protocol'
export type { RemoteHostFacts } from '@alakai-harness/alakai-api-gateway/client'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Generated Remote namespaces selected by this Client assembly. */
    remote: ClientRemote
  }
}

/** Required service: the typed Client Remote contribution mount. */
export const inject = ['remote']

/**
 * Mount the Host capabilities explicitly selected for this Client assembly.
 * @param ctx - Client Cordis root carrying the typed API service.
 * @returns disposer after every selected Remote namespace is ready.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const disposers: Array<() => Promise<void>> = []
  try {
    for (const contribution of [
      productAnalyticsRemote, agentPresetsRemote, commandsRemote, agentTeamsRemote, settingsControllerRemote, accountRemote,
      goalsRemote, llmRemote, dynamicRemote, scheduleRemote,
      pluginInventoryRemote, pluginManagerRemote, mcpManagerRemote, pluginMarketRemote, pluginRegistryProbeRemote,
      toolResultsRemote,
      messageFeedbackRemote, sessionFeedbackRemote,
      fileUploadsRemote, sessionReferencesRemote,
      permissionPresetsRemote, subagentsRemote, sessionRemote, jobRemote, workspaceRemote, workspaceFilesRemote, terminalRemote,
      officeToPdfRemote, userQuestionsRemote, webRemote,
    ]) {
      disposers.push(await ctx.remote.$mount(contribution))
    }
  } catch (error) {
    for (const dispose of disposers.reverse()) await dispose()
    throw error
  }
  // Unwound in reverse mount order, so a namespace never outlives one mounted
  // after it.
  return async () => {
    for (const dispose of disposers.reverse()) await dispose()
  }
}
