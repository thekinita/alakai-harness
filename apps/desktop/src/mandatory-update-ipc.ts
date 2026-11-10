/** Dependency-free IPC names shared with the sandboxed mandatory-update preload. */
export const MANDATORY_IPC = {
  status: 'alakai-desktop:mandatory-status', state: 'alakai-desktop:mandatory-state', action: 'alakai-desktop:mandatory-action',
} as const
