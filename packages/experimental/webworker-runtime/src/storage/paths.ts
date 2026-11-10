/**
 * Virtual root of the worker host's in-memory filesystem. Kept
 * in one module so the process shim, the path/os shims, and the VFS image
 * collector cannot drift apart.
 */

/** Virtual filesystem root; `process.cwd()` and every absolute path start here. */
export const ALAKAI_ROOT = '/alakai'

/** `$ALAKAI_HOME`: durable-state directory inside the image. */
export const ALAKAI_HOME = `${ALAKAI_ROOT}/home`

/** Flat, symlink-free package tree resolved by the worker module loader. */
export const ALAKAI_NODE_MODULES = `${ALAKAI_ROOT}/node_modules`

/** Image configuration directory: the VFS manifest and the shipped agent presets. */
export const ALAKAI_CONFIG = `${ALAKAI_ROOT}/config`

/** Default (empty) workspace directory. */
export const ALAKAI_WORKSPACE = `${ALAKAI_ROOT}/workspace`

/** Temporary directory reported by `os.tmpdir()`. */
export const ALAKAI_TMP = `${ALAKAI_ROOT}/tmp`
