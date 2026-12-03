import type { ResolvedCpConfig } from './config'
import { createHash } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { logger } from '@initx-plugin/utils'

import { CP_DIRECTORY, writePrivateFile } from './storage'

type CacheScope = Pick<ResolvedCpConfig, 'repo' | 'branch' | 'path'>

// Legacy files have no source metadata and cannot be safely reused.
const CACHE_DIRECTORY = join(CP_DIRECTORY, 'cache', 'v2')

function cacheFile(scope: CacheScope, key: string | null): string {
  const identity = JSON.stringify([scope.repo.toLowerCase(), scope.branch, scope.path, key])
  const name = createHash('sha256').update(identity).digest('hex')
  return join(CACHE_DIRECTORY, `${name}.json`)
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  }
  catch {
    return null
  }
}

function saveCache(file: string, data: string | string[]): void {
  try {
    writePrivateFile(file, JSON.stringify(data))
  }
  catch {
    logger.warn('Could not save the local cp cache.')
  }
}

export function readCache(scope: CacheScope, key: string): string | null {
  const content = readJson(cacheFile(scope, key))
  return typeof content === 'string' ? content : null
}

export function writeCache(scope: CacheScope, key: string, content: string): void {
  saveCache(cacheFile(scope, key), content)
}

export function removeCache(scope: CacheScope, key: string): void {
  rmSync(cacheFile(scope, key), { force: true })
}

export function readCachedKeys(scope: CacheScope): string[] | null {
  const keys = readJson(cacheFile(scope, null))
  return Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : null
}

export function writeCachedKeys(scope: CacheScope, keys: string[]): void {
  saveCache(cacheFile(scope, null), keys)
}

export function updateCachedKeys(scope: CacheScope, change: { add?: string, remove?: string }): void {
  const keys = readCachedKeys(scope)
  if (keys === null) {
    return
  }
  const updated = new Set(keys)
  if (change.remove !== undefined) {
    updated.delete(change.remove)
  }
  if (change.add !== undefined) {
    updated.add(change.add)
  }
  if (updated.size !== keys.length || keys.some(key => !updated.has(key))) {
    writeCachedKeys(scope, [...updated])
  }
}
