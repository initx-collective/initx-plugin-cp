import { readCachedKeys, writeCachedKeys } from '../cache'
import { ensureConfig, getConfigToken, loadConfig } from '../config'
import { createDataContext } from './client'

export async function listDataKeys(): Promise<string[]> {
  const { config, client } = createDataContext()
  const entries = await client.listDir(config.path === '.' ? '' : config.path)
  const keys = entries.filter(entry => entry.type === 'file').map(entry => entry.name)
  writeCachedKeys(config, keys)
  return keys
}

export function getCachedDataKeys(): string[] | null {
  const config = loadConfig()
  if (!config.repo || !getConfigToken(config)) {
    return null
  }
  return readCachedKeys(ensureConfig(config)) ?? []
}
