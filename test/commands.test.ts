import { mkdtempDisposableSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { c, gpgList, inquirer, logger } from '@initx-plugin/utils'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import { copyToClipboard } from '../src/clipboard'
import { getCachedDataKeys, getDataValue, listDataKeys } from '../src/data'

const location = vi.hoisted(() => ({ path: '' }))
vi.mock('node:os', async (importOriginal) => {
  const os = await importOriginal<typeof import('node:os')>()
  return { ...os, homedir: () => location.path }
})
vi.mock('@initx-plugin/utils', () => ({
  c: vi.fn(),
  gpgList: vi.fn(),
  inquirer: { input: vi.fn(), password: vi.fn(), search: vi.fn() },
  loadingFunction: (_message: string, run: () => unknown) => run(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn() }
}))
vi.mock('../src/clipboard', () => ({ copyToClipboard: vi.fn() }))
vi.mock('../src/data', () => ({
  getCachedDataKeys: vi.fn(),
  getDataValue: vi.fn(),
  listDataKeys: vi.fn(),
  removeDataValue: vi.fn(),
  renameDataValue: vi.fn(),
  setDataValue: vi.fn()
}))

const originalConfig = { repo: 'owner/old', token: 'stored-fixture', branch: 'main', path: 'data' }
let directory: ReturnType<typeof mkdtempDisposableSync>

beforeAll(async () => {
  directory = mkdtempDisposableSync(join(tmpdir(), 'initx-cp-command-'))
  location.path = directory.path
  await import('../src/commands/cp')
  await import('../src/commands/cp-config')
}, 30_000)

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubEnv('INITX_CP_TOKEN', undefined)
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(Object.create(process.stdin, { isTTY: { value: true } }))
  const { saveConfig } = await import('../src/config')
  saveConfig(originalConfig)
  rmSync(join(location.path, '.initx', 'cp', 'recent.json'), { force: true })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

afterAll(() => directory.remove())

it('leaves the configuration intact when setup is cancelled partway through', async () => {
  const { handleConfigCommand } = await import('../src/commands/cp-config')
  const { loadConfig } = await import('../src/config')
  const cancelled = new Error('prompt exited')
  cancelled.name = 'ExitPromptError'
  vi.mocked(inquirer.input).mockResolvedValueOnce('owner/new').mockRejectedValueOnce(cancelled)
  vi.mocked(inquirer.password).mockResolvedValueOnce('new-fixture')

  await handleConfigCommand(['setup'])

  expect(loadConfig()).toEqual(originalConfig)
  expect(logger.warn).toHaveBeenCalledWith('Setup cancelled.')
})

it('saves a complete setup and normalizes the same paths accepted by set', async () => {
  const { handleConfigCommand } = await import('../src/commands/cp-config')
  const { loadConfig } = await import('../src/config')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.mocked(inquirer.input).mockResolvedValueOnce('owner/new').mockResolvedValueOnce('dev').mockResolvedValueOnce(' ./values/ ')
  vi.mocked(inquirer.password).mockResolvedValueOnce('')

  await handleConfigCommand(['setup'])

  expect(loadConfig()).toEqual({ ...originalConfig, repo: 'owner/new', branch: 'dev', path: 'values' })
  await handleConfigCommand(['set', 'path', './more/'])
  expect(loadConfig().path).toBe('more')
  await handleConfigCommand(['set', 'repo', 'owner/new/extra'])
  expect(loadConfig().repo).toBe('owner/new')
  expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('owner/repo'))
})

it('masks the active PAT and reveals it only when expressly requested', async () => {
  const { handleConfigCommand } = await import('../src/commands/cp-config')
  const { ensureConfig, loadConfig } = await import('../src/config')
  const output = vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.stubEnv('INITX_CP_TOKEN', 'env-fixture')

  await handleConfigCommand(['get', 'token'])
  await handleConfigCommand(['status'])
  await handleConfigCommand(['get', 'token'], { reveal: true })

  expect(output.mock.calls[0]).toEqual(['***'])
  expect(JSON.parse(String(output.mock.calls[1]?.[0])).token).toBe('***')
  expect(output.mock.calls[2]).toEqual(['env-fixture'])
  expect(ensureConfig().token).toBe('env-fixture')
  expect(loadConfig().token).toBe('stored-fixture')
})

it('reports malformed configuration without replacing it', async () => {
  const { handleConfigCommand } = await import('../src/commands/cp-config')
  const file = join(location.path, '.initx', 'cp', 'config.json')
  writeFileSync(file, '{ malformed', 'utf8')

  await handleConfigCommand(['set', 'repo', 'owner/new'])

  expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('Invalid JSON'))
  expect(readFileSync(file, 'utf8')).toBe('{ malformed')
})

it.skipIf(process.platform === 'win32')('restricts new files and the plugin directory to the owner', async () => {
  const { writeCache } = await import('../src/cache')
  const cpDirectory = join(location.path, '.initx', 'cp')
  const scope = { repo: 'owner/private', branch: 'main', path: 'data' }

  writeCache(scope, 'key', 'fixture')

  expect(statSync(cpDirectory).mode & 0o777).toBe(0o700)
  expect(statSync(join(cpDirectory, 'config.json')).mode & 0o777).toBe(0o600)
  expect(statSync(join(cpDirectory, 'cache', 'v2')).mode & 0o777).toBe(0o700)
})

it('keeps presets and same-name snippets separate without waiting for GitHub', async () => {
  const { runList } = await import('../src/commands/cp')
  const { loadRecent } = await import('../src/recent')
  vi.mocked(getCachedDataKeys).mockReturnValue(['cwd'])
  vi.mocked(getDataValue).mockResolvedValue('remote snippet')
  vi.mocked(inquirer.search).mockResolvedValue('data:cwd')

  await runList()

  expect(listDataKeys).not.toHaveBeenCalled()
  expect(inquirer.search).toHaveBeenCalledWith(expect.any(String), expect.arrayContaining([
    expect.objectContaining({ name: 'cwd', value: 'preset:cwd' }),
    expect.objectContaining({ name: 'cwd (data)', value: 'data:cwd' })
  ]))
  expect(copyToClipboard).toHaveBeenCalledWith('remote snippet')
  expect(loadRecent()).toEqual(['data:cwd'])
})

it('shows newly loaded keys after the explicit picker refresh', async () => {
  const { runList } = await import('../src/commands/cp')
  vi.mocked(getCachedDataKeys).mockReturnValue([])
  vi.mocked(listDataKeys).mockResolvedValue(['fresh'])
  vi.mocked(getDataValue).mockResolvedValue('new value')
  vi.mocked(inquirer.search).mockResolvedValueOnce('refresh').mockResolvedValueOnce('data:fresh')

  await runList()

  expect(listDataKeys).toHaveBeenCalledOnce()
  expect(copyToClipboard).toHaveBeenCalledWith('new value')
})

it('does not copy an error from GPG or add it to history', async () => {
  const { handleCopy } = await import('../src/commands/cp')
  const { loadRecent } = await import('../src/recent')
  vi.mocked(gpgList).mockResolvedValue([{ key: 'fixture-key', name: 'Fixture', email: 'fixture@example.com' }])
  vi.mocked(c).mockResolvedValue({ success: false, content: 'GPG export failed' })

  await handleCopy(['gpg'])

  expect(copyToClipboard).not.toHaveBeenCalled()
  expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('GPG export failed'))
  expect(loadRecent()).toEqual([])
})

it('reports a clipboard timeout separately and leaves history untouched', async () => {
  const { handleCopy } = await import('../src/commands/cp')
  const { loadRecent } = await import('../src/recent')
  vi.mocked(getDataValue).mockResolvedValue('snippet')
  vi.mocked(copyToClipboard).mockRejectedValue(new Error('Windows clipboard write timed out'))

  await handleCopy(['key'], true)

  expect(getDataValue).toHaveBeenCalledWith('key', { bypassCache: true })
  expect(logger.error).toHaveBeenCalledWith('Could not copy "key" to the clipboard: Windows clipboard write timed out')
  expect(logger.success).not.toHaveBeenCalled()
  expect(loadRecent()).toEqual([])
})
