import { en } from './locales.ts'

/** Machine value of the preset that requires an explicit GUI risk gate. */
export const FULL_ACCESS_PRESET = 'danger-full-access'

/** Machine value of the experimental current-session review preset. */
export const AUTO_REVIEW_PRESET = 'auto'

/** Locale dictionary key for a built-in permission preset label. */
export type PermissionPresetLabelKey =
  | 'preset.readOnly'
  | 'preset.workspaceWrite'
  | 'preset.fullAccess'

/** Built-in permission descriptions owned by the client locale. */
export type PermissionPresetDescriptionKey =
  | 'preset.readOnly.description'
  | 'preset.workspaceWrite.description'
  | 'preset.fullAccess.description'
  | 'auto.description'

const PRESET_DESCRIPTION_KEYS = new Map<string, PermissionPresetDescriptionKey>([
  ['read-only', 'preset.readOnly.description'],
  ['workspace-write', 'preset.workspaceWrite.description'],
  [FULL_ACCESS_PRESET, 'preset.fullAccess.description'],
  [AUTO_REVIEW_PRESET, 'auto.description'],
])

/** Resolve localized built-in descriptions, retaining custom Host descriptions.
 * @param value - advertised preset value.
 * @param name - Host label; explicit custom labels retain their descriptions.
 * @param description - optional Host description for a custom preset.
 * @param t - locale lookup for the built-in descriptions.
 * @returns the localized description or the custom Host description.
 */
export function permissionPresetDescription(
  value: string,
  name: string,
  description: string | undefined,
  t: (key: PermissionPresetDescriptionKey) => string,
): string | undefined {
  const key = PRESET_DESCRIPTION_KEYS.get(value)
  const labelKey = PRESET_LABEL_KEYS.get(value)
  const builtInName = name === value
    || (labelKey !== undefined && name === DEFAULT_PRESET_LABELS[labelKey])
  return key === undefined || (value !== AUTO_REVIEW_PRESET && !builtInName) ? description : t(key)
}

const PRESET_LABEL_KEYS = new Map<string, PermissionPresetLabelKey>([
  ['read-only', 'preset.readOnly'],
  ['workspace-write', 'preset.workspaceWrite'],
  [FULL_ACCESS_PRESET, 'preset.fullAccess'],
])

const DEFAULT_PRESET_LABELS: Record<PermissionPresetLabelKey, string> = {
  'preset.readOnly': en['preset.readOnly'],
  'preset.workspaceWrite': en['preset.workspaceWrite'],
  'preset.fullAccess': en['preset.fullAccess'],
}

/**
 * Convert conventional kebab-case preset names into user-facing title case.
 * @param name - host-supplied preset label or key.
 * @returns the title-cased conventional key, or a non-kebab label unchanged.
 */
export function displayPresetName(name: string): string {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return name
  return name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

/**
 * Render a permission preset under its product label.
 * @param value - preset machine value.
 * @param name - host-supplied preset name.
 * @param t - optional locale dictionary lookup for built-in product labels.
 * @returns the built-in product label or the conventional display name.
 */
export function displayPermissionPreset(
  value: string,
  name: string,
  t?: (key: PermissionPresetLabelKey) => string,
): string {
  const key = PRESET_LABEL_KEYS.get(value)
  if (key !== undefined && (name === value || name === DEFAULT_PRESET_LABELS[key])) {
    return t?.(key) ?? DEFAULT_PRESET_LABELS[key]
  }
  return displayPresetName(name)
}
