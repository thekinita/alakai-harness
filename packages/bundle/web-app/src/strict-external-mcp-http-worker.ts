/** Private Windows worker for HTTP over an MXC-local named pipe. */
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type RequestListener } from 'node:http'
import { win32 } from 'node:path'
import { pathToFileURL } from 'node:url'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { Agent, Dispatcher1Wrapper } from 'undici'
import { readExternalMcpText } from './strict-mcp-peer.ts'

interface FilesystemHttpModule {
  createReadOnlyFilesystemHttp(root: string): { serve: RequestListener; close(): Promise<void> }
}

async function main(): Promise<void> {
  const [, , entryPoint, version, path, rawTimeout] = process.argv
  const timeout = Number(rawTimeout)
  if (process.platform !== 'win32' || entryPoint === undefined || version === undefined || path === undefined
    || !win32.isAbsolute(path) || !Number.isSafeInteger(timeout) || timeout <= 0) {
    throw new Error('External MCP HTTP requires a pinned provider, file and deadline.')
  }
  const root = process.cwd()
  const relative = win32.relative(root, path)
  if (relative === '' || relative === '..' || relative.startsWith('..\\') || win32.isAbsolute(relative)) {
    throw new Error('External MCP HTTP requires a file within the Session.')
  }
  const signal = AbortSignal.timeout(timeout)
  const approved: FilesystemHttpModule = await import(pathToFileURL(entryPoint).href)
  const endpoint = approved.createReadOnlyFilesystemHttp(root)
  const authorization = Buffer.from(`Bearer ${randomBytes(32).toString('base64url')}`)
  const socketPath = `\\\\.\\pipe\\LOCAL\\alakai-mcp-${randomUUID()}`
  const server = createServer((request, response) => {
    const supplied = Buffer.from(request.headers.authorization ?? '')
    if (request.url !== '/mcp' || request.headers.host !== 'localhost' || request.headers.origin !== undefined
      || supplied.length !== authorization.length || !timingSafeEqual(supplied, authorization)) {
      response.writeHead(403).end()
      return
    }
    endpoint.serve(request, response)
  })
  const agent = new Agent({ connect: { socketPath } })
  const dispatcher = new Dispatcher1Wrapper(agent)
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(socketPath, () => {
        server.removeListener('error', reject)
        resolve()
      })
    })
    const transport = new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      requestInit: { headers: { authorization: authorization.toString() }, redirect: 'error' },
      fetch(input, init) {
        const request = { ...init, dispatcher }
        return fetch(input, request)
      },
    })
    const text = await readExternalMcpText(transport, version, path, signal, timeout)
    process.stdout.write(JSON.stringify({ text }))
  } finally {
    const stopped = new Promise<void>(resolve => {
      server.close(() => resolve())
      server.closeAllConnections()
    })
    const cleanup = await Promise.allSettled([stopped, endpoint.close(), agent.destroy()])
    const errors = cleanup.flatMap(result => result.status === 'rejected' ? [result.reason] : [])
    if (errors.length > 0) throw new AggregateError(errors, 'External MCP HTTP cleanup failed.')
  }
}

void main().catch((error: unknown) => {
  console.error('Strict external MCP HTTP workload failed:', error)
  process.exitCode = 1
})
