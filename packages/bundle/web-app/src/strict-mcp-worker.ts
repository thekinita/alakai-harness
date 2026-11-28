/** Private stdio MCP worker for one Host-pinned file in a Windows ProcessContainer. */
import { open } from 'node:fs/promises'
import { win32 } from 'node:path'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { createStrictMcpServer } from './strict-mcp-server.ts'

const [, , admitted, rawLimit] = process.argv
const limit = Number(rawLimit)
if (process.platform !== 'win32' || admitted === undefined || !win32.isAbsolute(admitted)
  || !Number.isSafeInteger(limit) || limit <= 0) {
  throw new Error('The strict MCP worker requires a Host-pinned Windows file and byte limit.')
}
const relative = win32.relative(process.cwd(), admitted)
if (relative === '' || relative === '..' || relative.startsWith('..\\') || win32.isAbsolute(relative)) {
  throw new Error('The strict MCP worker requires a file in the Session directory.')
}

serveStdio(() => createStrictMcpServer(async (path, signal) => {
  if (path !== admitted) throw new Error('The requested file has no native grant.')
  signal.throwIfAborted()
  const handle = await open(admitted, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error('Unsupported Session text file.')
    const buffer = Buffer.alloc(stat.size + 1)
    let offset = 0
    while (offset < buffer.length) {
      signal.throwIfAborted()
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset)
      if (bytesRead === 0) break
      offset += bytesRead
    }
    if (offset !== stat.size) throw new Error('The Session file changed during reading.')
    signal.throwIfAborted()
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset))
  } finally {
    await handle.close()
  }
}))
