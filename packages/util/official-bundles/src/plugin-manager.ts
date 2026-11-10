/** The package names the plugin manager protects, hides, orders, or marks experimental. */

/**
 * Plugin packages the plugin manager refuses to disable or remove, because management itself needs them; a bundle that
 * contains one is read-only as well. Removing a name drops only this `management-required` refusal; the manager's own
 * entry, installation-carried bundles, and unaddressable rows stay protected by their own rules.
 */
export const PROTECTED_PLUGINS: ReadonlySet<string> = new Set([
  '@alakai-harness/alakai-plugin-manager', '@deepseek-ai/cordis-plugin-loader',
  '@deepseek-ai/cordis-plugin-include', '@alakai-harness/alakai-api-gateway',
  '@alakai-harness/alakai-host-webserver', '@alakai-harness/alakai-client-modules',
  '@alakai-harness/alakai-client-ui-settings-plugin-inventory', '@alakai-harness/alakai-client-ui-plugin-manager',
  '@alakai-harness/alakai-host-plugin-inventory', '@alakai-harness/alakai-typert-registry',
  '@alakai-harness/alakai-api-remotes', '@alakai-harness/alakai-api-remote-access',
  '@deepseek-ai/cordis-plugin-timer', '@alakai-harness/alakai-client-connection',
  '@alakai-harness/alakai-host-frontend-static', '@alakai-harness/alakai-tools',
  '@alakai-harness/alakai-hmr',
])

/**
 * Built-in profile bundles, persistent terminals, and the standalone worktree tool, which have no plugin manager page.
 * Their Host availability and activation stay intact.
 */
export const HIDDEN_BUNDLES: ReadonlySet<string> = new Set([
  '@alakai-harness/alakai-base',
  '@alakai-harness/alakai-web-app',
  '@alakai-harness/alakai-headless',
  '@alakai-harness/alakai-sdk-app',
  '@alakai-harness/alakai-acp-app',
  '@alakai-harness/alakai-sdk-minimal',
  '@alakai-harness/alakai-experimental-terminal-bundle',
  '@alakai-harness/alakai-experimental-tool-worktree',
])

/**
 * The optional bundles the plugin manager's main and More lists rank first, in this order. {@link MORE_BUNDLES}, not
 * this list, decides whether a bundle appears on the main list.
 */
export const EXTENSION_BUNDLES: readonly string[] = [
  '@alakai-harness/alakai-experimental-voice-input-bundle',
  '@alakai-harness/alakai-experimental-plugin-market-bundle',
  '@alakai-harness/alakai-experimental-auto-review',
]

/**
 * The optional bundles the plugin manager's main list leaves out until the profile enables them; its More list,
 * which includes every eligible bundle, ranks them last in this order.
 */
export const MORE_BUNDLES: readonly string[] = [
  '@alakai-harness/alakai-personalized-recommendations',
  '@alakai-harness/alakai-experimental-inspector-profile',
  '@alakai-harness/alakai-cua-bundle',
  '@alakai-harness/alakai-experimental-cot-translation-bundle',
  '@alakai-harness/alakai-experimental-session-search',
  '@alakai-harness/alakai-experimental-session-titles-bundle',
  '@alakai-harness/alakai-experimental-badge-skill-bundle',
  '@alakai-harness/alakai-experimental-ralph-bundle',
  '@alakai-harness/alakai-subagent-codex',
  '@alakai-harness/alakai-subagent-claude-code',
]

/** Official bundles the plugin manager marks with the Experimental badge. */
export const EXPERIMENTAL_BUNDLES: ReadonlySet<string> = new Set([
  '@alakai-harness/alakai-personalized-recommendations',
  '@alakai-harness/alakai-cua-bundle',
  '@alakai-harness/alakai-experimental-voice-input-bundle',
  '@alakai-harness/alakai-experimental-auto-review',
  '@alakai-harness/alakai-experimental-inspector-profile',
  '@alakai-harness/alakai-experimental-forge-bundle',
  '@alakai-harness/alakai-experimental-tool-worktree',
  '@alakai-harness/alakai-experimental-cot-translation-bundle',
  '@alakai-harness/alakai-experimental-session-search',
  '@alakai-harness/alakai-experimental-session-titles-bundle',
  '@alakai-harness/alakai-experimental-badge-skill-bundle',
  '@alakai-harness/alakai-experimental-ralph-bundle',
  '@alakai-harness/alakai-experimental-plugin-market-bundle',
  '@alakai-harness/alakai-experimental-liveshare',
])
