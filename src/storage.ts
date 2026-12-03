import { randomUUID } from 'node:crypto'
import { chmodSync, closeSync, lstatSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'

export const CP_DIRECTORY = join(homedir(), '.initx', 'cp')

export function writePrivateFile(file: string, content: string): void {
  const directory = dirname(file)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (process.platform !== 'win32' && lstatSync(CP_DIRECTORY).isDirectory()) {
    chmodSync(CP_DIRECTORY, 0o700)
  }

  const temporary = join(directory, `.cp-${randomUUID()}.tmp`)
  const fd = openSync(temporary, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, content, 'utf8')
    }
    finally {
      closeSync(fd)
    }
    renameSync(temporary, file)
  }
  finally {
    rmSync(temporary, { force: true })
  }
}
