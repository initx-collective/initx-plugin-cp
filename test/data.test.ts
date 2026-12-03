import { Buffer } from 'node:buffer'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { URL } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const location = vi.hoisted(() => ({ path: '' }))
vi.mock('node:os', async (importOriginal) => {
  const os = await importOriginal<typeof import('node:os')>()
  return { ...os, homedir: () => location.path }
})

const config = { repo: 'owner/one', branch: 'main', path: 'data', token: 'test-token' }
const request = vi.fn<typeof fetch>()
let directory: ReturnType<typeof mkdtempDisposableSync>
let configNumber = 0

function file(bytes: string | Buffer, sha = 'initial-sha'): Response {
  const content = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes
  return Response.json({ type: 'file', encoding: 'base64', content: content.toString('base64'), sha })
}

beforeAll(async () => {
  directory = mkdtempDisposableSync(join(tmpdir(), 'initx-cp-data-'))
  location.path = directory.path
  await import('../src/data')
}, 30_000)

beforeEach(async () => {
  request.mockReset()
  config.repo = `owner/repo-${++configNumber}`
  vi.stubEnv('INITX_CP_TOKEN', undefined)
  vi.stubGlobal('fetch', request)
  const { saveConfig } = await import('../src/config')
  saveConfig(config)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

afterAll(() => directory.remove())

describe('remote snippets', () => {
  it('renames the original bytes and clears both cached values', async () => {
    const { readCache, writeCache, writeCachedKeys } = await import('../src/cache')
    const { getCachedDataKeys, renameDataValue } = await import('../src/data')
    const original = Buffer.from('第一行\r\nsecond line\n', 'utf8')
    writeCache(config, 'old', 'stale source')
    writeCache(config, 'new', 'stale target')
    writeCachedKeys(config, ['old', 'other'])
    request.mockResolvedValueOnce(file(original))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))

    await renameDataValue('old', 'new')

    const [, put] = request.mock.calls[2]!
    const [, remove] = request.mock.calls[3]!
    expect(put?.method).toBe('PUT')
    expect(JSON.parse(String(put?.body)).content).toBe(original.toString('base64'))
    expect(remove?.method).toBe('DELETE')
    expect(JSON.parse(String(remove?.body)).sha).toBe('initial-sha')
    expect(readCache(config, 'old')).toBeNull()
    expect(readCache(config, 'new')).toBeNull()
    expect(getCachedDataKeys()).toEqual(['other', 'new'])
  })

  it('reports a partial rename when the source changes concurrently', async () => {
    const { writeCachedKeys } = await import('../src/cache')
    const { getCachedDataKeys, renameDataValue } = await import('../src/data')
    writeCachedKeys(config, ['old'])
    request.mockResolvedValueOnce(file('original'))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ message: 'SHA does not match' }, { status: 409 }))

    await expect(renameDataValue('old', 'new')).rejects.toThrow('Check both keys before retrying')
    expect(request).toHaveBeenCalledTimes(4)
    expect(JSON.parse(String(request.mock.calls[3]?.[1]?.body)).sha).toBe('initial-sha')
    expect(getCachedDataKeys()).toEqual(['old', 'new'])
  })

  it('invalidates a removed key even if GitHub already deleted it', async () => {
    const { writeCache, writeCachedKeys } = await import('../src/cache')
    const { getCachedDataKeys, getDataValue, removeDataValue } = await import('../src/data')
    writeCache(config, 'key', 'outdated')
    writeCachedKeys(config, ['key'])
    request.mockImplementation(async () => new Response(null, { status: 404 }))

    await removeDataValue('key')

    expect(getCachedDataKeys()).toEqual([])
    await expect(getDataValue('key')).resolves.toBeNull()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('updates the key list after setting a snippet and refreshes stale text on request', async () => {
    const { writeCache, writeCachedKeys } = await import('../src/cache')
    const { getCachedDataKeys, getDataValue, setDataValue } = await import('../src/data')
    writeCache(config, 'key', 'outdated')
    writeCachedKeys(config, [])
    request.mockResolvedValueOnce(file('before'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(file('set value'))
      .mockResolvedValueOnce(file('external update'))

    await setDataValue('key', 'set value')

    expect(getCachedDataKeys()).toEqual(['key'])
    await expect(getDataValue('key')).resolves.toBe('set value')
    await expect(getDataValue('key', { bypassCache: true })).resolves.toBe('external update')
    await expect(getDataValue('key')).resolves.toBe('external update')
    expect(request).toHaveBeenCalledTimes(4)
  })
})

describe('cache scope', () => {
  it('isolates repositories, branches, directories and case-sensitive keys', async () => {
    const { writeCache } = await import('../src/cache')
    const { saveConfig } = await import('../src/config')
    const { getDataValue } = await import('../src/data')
    const variants = [{ repo: 'owner/two' }, { branch: 'feature/x' }, { path: 'other' }]
    writeCache(config, 'Name', 'original')
    writeCache(config, 'name', '')
    await expect(getDataValue('Name')).resolves.toBe('original')
    await expect(getDataValue('name')).resolves.toBe('')
    expect(request).not.toHaveBeenCalled()

    for (const scope of variants) {
      saveConfig({ ...config, ...scope })
      request.mockResolvedValueOnce(file('other source'))
      await expect(getDataValue('Name')).resolves.toBe('other source')
    }
    expect(request).toHaveBeenCalledTimes(variants.length)
    expect(new URL(String(request.mock.calls[1]?.[0])).searchParams.get('ref')).toBe('feature/x')
  })

  it('does not return an old cached value after a refresh discovers a deletion', async () => {
    const { getCachedDataKeys, getDataValue } = await import('../src/data')
    request.mockResolvedValueOnce(file('old'))
      .mockImplementation(async () => new Response(null, { status: 404 }))

    await expect(getDataValue('key')).resolves.toBe('old')
    expect(getCachedDataKeys()).toEqual(['key'])
    await expect(getDataValue('key', { bypassCache: true })).resolves.toBeNull()
    await expect(getDataValue('key')).resolves.toBeNull()
    expect(getCachedDataKeys()).toEqual([])
    expect(request).toHaveBeenCalledTimes(3)
  })
})

it('bounds GitHub requests and reports a timeout without retrying', async () => {
  const controller = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
  request.mockImplementation(async (_url, options) => new Promise((_resolve, reject) => {
    options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true })
  }))
  const { GitHubClient } = await import('../src/github')
  const client = new GitHubClient(config.repo, config.token)

  const pending = client.listDir(config.path)
  controller.abort()

  await expect(pending).rejects.toThrow('GitHub request timed out after 10 seconds (GET)')
  expect(timeout).toHaveBeenCalledWith(10_000)
  expect(request).toHaveBeenCalledTimes(1)
})
