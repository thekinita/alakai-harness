/** Native Windows ProcessContainer process and pipe ownership. */
import { readdir } from 'node:fs/promises'
import { win32 } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { ContainerRequest } from '@microsoft/mxc-sdk/v1'
import { buildCommandLine, listWindowsDriveRoots, pinWindowsFileEntry } from '@alakai-harness/alakai-win32-process'
import { SandboxUnsupportedPolicyError } from '@alakai-harness/alakai-sandbox'
import type { WindowsProcessContainerRequest, WindowsProcessContainerResult } from '@alakai-harness/alakai-sandbox'
import { runNativeWorkload } from './windows-mxc-workload.ts'
import { runBrokeredWorkload } from './windows-mxc-broker-host.ts'

function verifyVolumeCoverage(deniedPaths: readonly string[]): void {
  const denied = new Set(deniedPaths.map(path => path.toUpperCase()))
  if (listWindowsDriveRoots().some(root => !denied.has(root))) {
    throw new SandboxUnsupportedPolicyError('MXC Session commands require explicit denial of every visible Windows drive root.')
  }
}

function pin(path: string, directory: boolean): () => void {
  try {
    const release = pinWindowsFileEntry(path, directory)
    if (release !== undefined) return release
  } catch (error: unknown) {
    throw new SandboxUnsupportedPolicyError('MXC Session commands require accessible, plain files and directories.')
  }
  throw new SandboxUnsupportedPolicyError('A Session entry disappeared during MXC preparation.')
}

async function checkPlainTree(directory: string, signal: AbortSignal): Promise<void> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    signal.throwIfAborted()
    const path = win32.join(directory, entry.name)
    const isDirectory = entry.isDirectory()
    const release = pin(path, isDirectory)
    try {
      if (isDirectory) await checkPlainTree(path, signal)
    } finally {
      release()
    }
  }
}

async function checkPlacement(
  input: WindowsProcessContainerRequest, stopped: AbortSignal, revoked: AbortController,
): Promise<void> {
  while (!stopped.aborted) {
    try {
      // Limit the time a running command can keep an old Workspace membership.
      await delay(250, undefined, { signal: stopped })
      verifyVolumeCoverage(input.deniedPaths)
      await input.authority.verify(stopped)
    } catch (error: unknown) {
      if (!stopped.aborted) revoked.abort(error)
      return
    }
  }
}

/**
 * Start one workload with MXC's native Windows SDK and wait for cleanup, even on failure.
 * @param input - complete Host-owned request, including all granted and denied paths.
 * @param callerSignal - cancellation from the owner of the operation.
 * @returns captured output after the native job has settled.
 */
export async function runWindowsMxc(
  input: WindowsProcessContainerRequest, callerSignal: AbortSignal,
): Promise<WindowsProcessContainerResult> {
  if (input.checkSessionProcessScope !== true) return runNative(input, callerSignal)
  const { root } = input.authority
  const volume = win32.parse(root).root
  if (!/^[a-z]:\\$/iu.test(volume) || root === volume || root !== win32.normalize(root)) {
    throw new SandboxUnsupportedPolicyError('MXC Session commands require a canonical directory below a Windows drive root.')
  }
  verifyVolumeCoverage(input.deniedPaths)
  const releases: (() => void)[] = []
  const segments = root.slice(volume.length).split('\\')
  let current = volume
  try {
    for (const segment of segments) {
      current = win32.join(current, segment)
      releases.unshift(pin(current, true))
    }
    const signal = AbortSignal.any([callerSignal, input.authority.signal])
    await checkPlainTree(root, signal)
    await input.authority.verify(signal)
    const revoked = new AbortController()
    const monitor = new AbortController()
    const operation = AbortSignal.any([signal, monitor.signal])
    const verification = checkPlacement(input, operation, revoked)
    try {
      return await runNative(input, AbortSignal.any([signal, revoked.signal]))
    } finally {
      monitor.abort()
      await verification
    }
  } finally {
    for (const release of releases) release()
  }
}

async function runNative(input: WindowsProcessContainerRequest, callerSignal: AbortSignal): Promise<WindowsProcessContainerResult> {
  const { authority } = input
  const signal = AbortSignal.any([callerSignal, authority.signal])
  signal.throwIfAborted()
  if (process.platform !== 'win32' || input.deniedPaths.length === 0
    || (!input.readonlyPaths.includes(authority.root) && !input.writablePaths.includes(authority.root))
    || !Number.isSafeInteger(input.timeoutMs) || input.timeoutMs <= 0
    || !Number.isSafeInteger(input.maxOutputBytes) || input.maxOutputBytes <= 0) {
    throw new SandboxUnsupportedPolicyError('Native Windows ProcessContainer requires an explicit deny policy and finite limits.')
  }
  const request: ContainerRequest = {
    command: buildCommandLine(input.argv[0], input.argv.slice(1)),
    containment: {
      type: 'processcontainer',
      config: {
        filesystem: { enumeratePaths: [...input.enumeratePaths] },
        ui: { isolation: 'container', desktopSystemControl: false, systemSettings: 'none', ime: false },
      },
    },
    filesystem: {
      readonlyPaths: [...input.readonlyPaths],
      readwritePaths: [...input.writablePaths],
      deniedPaths: [...input.deniedPaths],
    },
    network: { egress: { default: 'deny' }, ingress: { default: 'deny', hostLoopback: 'deny' } },
    ui: { disable: false, clipboard: 'none', allowInputInjection: false },
    workingDirectory: authority.root,
    environment: { ...input.environment },
    inheritDefaultEnvironment: false,
    timeoutMs: input.timeoutMs,
  }
  const io = input.io
  if (io?.isolateNativePipes === true) {
    await authority.verify(signal)
    const result = await runBrokeredWorkload(request, input.maxOutputBytes, io, signal)
    await authority.verify(signal)
    return result
  }
  return runNativeWorkload(request, input.maxOutputBytes, signal, io, operation => authority.verify(operation))
}
