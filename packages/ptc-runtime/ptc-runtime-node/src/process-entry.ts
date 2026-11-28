/** Private built Node-runtime child entry; source execution calls runNodeMain directly. */
import { openInheritedControlChannel } from '@alakai-harness/alakai-subprocess/control'
import { Duplex, Writable } from 'node:stream'
import { runNodeMain } from './process.ts'

function openWindowsControlChannel(): Duplex {
  const write = process.stdout.write.bind(process.stdout)
  const output = new Writable({ write(chunk, _encoding, callback) { write(chunk, callback) } })
  return Duplex.from({ readable: process.stdin, writable: output })
}

void runNodeMain(process.argv[3] === '--mxc-stdio' ? openWindowsControlChannel() : openInheritedControlChannel(),
  Number(process.argv[2]), process)
