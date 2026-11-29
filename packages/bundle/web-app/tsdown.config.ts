import { defineConfig } from 'tsdown'
import { isBuiltin } from 'node:module'

/** Build each private MXC MCP worker as a self-contained file. */
export default defineConfig([
  {
    entry: ['lib/types/index.js', 'lib/types/startup.js'], outDir: 'lib', format: ['esm'],
    platform: 'node', target: 'es2024', fixedExtension: false, dts: false, clean: false,
    copy: ['src/strict-linux-projection.py'],
  },
  {
    entry: { 'strict-mcp-worker': 'lib/types/strict-mcp-worker.js' }, outDir: 'lib', format: ['cjs'],
    platform: 'node', target: 'es2024', fixedExtension: false, dts: false, clean: false,
    deps: { alwaysBundle: id => !isBuiltin(id) },
  },
  {
    entry: { 'strict-external-mcp-http-worker': 'lib/types/strict-external-mcp-http-worker.js' }, outDir: 'lib', format: ['cjs'],
    platform: 'node', target: 'es2024', fixedExtension: false, dts: false, clean: false,
    deps: { alwaysBundle: id => !isBuiltin(id) },
  },
])
