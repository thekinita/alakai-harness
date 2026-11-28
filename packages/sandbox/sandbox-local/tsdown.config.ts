import { defineConfig } from 'tsdown'

/** Keep the private Windows broker runnable without a source loader. */
export default defineConfig(['lib/types/index.js', 'lib/types/windows-mxc-broker.js'].map(input => ({
  entry: [input], outDir: 'lib', format: ['esm'], platform: 'node',
  target: 'es2024', fixedExtension: false, dts: false, clean: false,
})))
