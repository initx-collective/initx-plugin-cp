import { beforeEach, expect, it, vi } from 'vitest'

import { copyToClipboard } from '../src/clipboard'

const backend = vi.hoisted(() => ({ execFile: vi.fn(), writeText: vi.fn(), platform: 'win32' }))
vi.mock('node:child_process', () => ({ execFile: backend.execFile }))
vi.mock('node:process', () => ({
  default: {
    get platform() {
      return backend.platform
    }
  }
}))
vi.mock('tinyclip', () => ({ writeText: backend.writeText }))

beforeEach(() => {
  vi.resetAllMocks()
  backend.platform = 'win32'
})

it('gives Windows PowerShell 10 seconds and sends text as UTF-8', async () => {
  const stdin = { on: vi.fn().mockReturnThis(), end: vi.fn() }
  backend.execFile.mockImplementation((_file, _args, _options, done) => {
    queueMicrotask(() => done(null))
    return { stdin }
  })
  const value = '  中文\r\n'

  await copyToClipboard(value)

  expect(backend.execFile).toHaveBeenCalledWith('powershell.exe', expect.arrayContaining(['-NonInteractive', '-STA']), {
    windowsHide: true,
    timeout: 10_000
  }, expect.any(Function))
  expect(stdin.end).toHaveBeenCalledWith(value, 'utf8')
  expect(backend.writeText).not.toHaveBeenCalled()
})

it('reports a Windows timeout and keeps the process error as the cause', async () => {
  const error = Object.assign(new Error('process was terminated'), { killed: true })
  backend.execFile.mockImplementation((_file, _args, _options, done) => {
    queueMicrotask(() => done(error))
    return { stdin: { on: vi.fn().mockReturnThis(), end: vi.fn() } }
  })

  await expect(copyToClipboard('snippet')).rejects.toMatchObject({
    message: 'Windows clipboard write timed out after 10 seconds',
    cause: error
  })
})

it('uses tinyclip on other platforms', async () => {
  backend.platform = 'linux'
  backend.writeText.mockResolvedValue(undefined)

  await copyToClipboard('snippet')

  expect(backend.writeText).toHaveBeenCalledWith('snippet')
  expect(backend.execFile).not.toHaveBeenCalled()
})
