/** The bundle package names the alakai installation selects, offers, installs on demand, or retires. */

/** Installation-owned defaults used when a shipped profile is first opened. */
export interface ProfileTemplate {
  /** Ordered bundle layer list. */
  bundles: readonly string[]
}

/** The shipped profile templates auto-initialized on first use, by name. */
export const PROFILE_TEMPLATES: Record<string, ProfileTemplate> = {
  acp: {
    bundles: ['@alakai-harness/alakai-base', '@alakai-harness/alakai-acp-app'],
  },
  web: {
    bundles: ['@alakai-harness/alakai-base', '@alakai-harness/alakai-web-app'],
  },
  headless: {
    bundles: ['@alakai-harness/alakai-base', '@alakai-harness/alakai-headless'],
  },
  sdk: {
    bundles: ['@alakai-harness/alakai-base', '@alakai-harness/alakai-sdk-app'],
  },
  'sdk-minimal': {
    bundles: ['@alakai-harness/alakai-sdk-minimal'],
  },
}

/**
 * Installation-owned bundle tuples that an earlier release wrote into a shipped profile; app-boot replaces an exact
 * match with the {@link PROFILE_TEMPLATES} entry of the same name and leaves every other list untouched.
 */
export const INSTALLATION_OWNED_PROFILE_TUPLES: Readonly<Record<string, readonly string[]>> = {
  headless: ['@alakai-harness/alakai-base', '@alakai-harness/alakai-web-app', '@alakai-harness/alakai-headless'],
}

/** Bundles an earlier release shipped and the installation no longer carries; app-boot removes them from profiles. */
export const RETIRED_BUNDLES: ReadonlySet<string> = new Set([
  // The Web composition mounts Schedule itself
  // ([upgrade guide](../../../../docs/upgrade-guide/v0.2.0-rc.2/schedule-bundle-retired/guide.md)).
  '@alakai-harness/alakai-experimental-schedule-bundle',
  '@alakai-harness/alakai-experimental-agent-team-profile',
])

/** The bundle list a `alakai plugin` init uses for a name with no shipped template. */
export const DEFAULT_PROFILE_BUNDLES: readonly string[] = ['@alakai-harness/alakai-base']

/**
 * The bundles the alakai installation ships for a person to switch on: each a
 * runtime dependency of the installation that declares `alakai.bundle.patch`,
 * an `icon`, and `./locale/*.json` display metadata, selected by no shipped
 * template, and offered switched off by the plugin manager except persistent
 * terminals, which have no page switch
 * ([rationale](../../../../.agents/notes/implemented/process/2026-09-15-shipped-optional-bundles.md),
 * [admission](../../../../.agents/notes/implemented/architecture/2026-09-21-experimental-capabilities-as-optional-bundles.md)).
 */
export const OPTIONAL_BUNDLES: readonly string[] = [
  '@alakai-harness/alakai-personalized-recommendations',
  '@alakai-harness/alakai-cua-bundle',
  '@alakai-harness/alakai-experimental-session-search',
  '@alakai-harness/alakai-experimental-ralph-bundle',
  '@alakai-harness/alakai-experimental-terminal-bundle',
  '@alakai-harness/alakai-experimental-badge-skill-bundle',
  '@alakai-harness/alakai-experimental-session-titles-bundle',
  '@alakai-harness/alakai-experimental-voice-input-bundle',
  '@alakai-harness/alakai-experimental-cot-translation-bundle',
  '@alakai-harness/alakai-experimental-auto-review',
  '@alakai-harness/alakai-experimental-inspector-profile',
  '@alakai-harness/alakai-experimental-liveshare',
  '@alakai-harness/alakai-experimental-plugin-market-bundle',
  '@alakai-harness/alakai-experimental-tool-worktree',
  '@alakai-harness/alakai-experimental-forge-bundle',
]

/** Public ALAKAI release members available through the ordinary on-demand bundle installer. */
export const ON_DEMAND_BUNDLES: readonly string[] = [
  '@alakai-harness/alakai-subagent-claude-code',
  '@alakai-harness/alakai-subagent-codex',
]
