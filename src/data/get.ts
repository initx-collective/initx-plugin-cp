import { readCache, removeCache, updateCachedKeys, writeCache } from '../cache'
import { createDataContext } from './client'
import { dataPath } from './path'
import { validateKey } from './validate'

export async function getDataValue(key: string, options?: { bypassCache?: boolean }): Promise<string | null> {
  validateKey(key)
  const { config, client } = createDataContext()
  const path = dataPath(key, config.path)

  if (!options?.bypassCache) {
    const cached = readCache(config, key)
    if (cached !== null)
      return cached
  }

  const file = await client.getFile(path)
  if (!file) {
    removeCache(config, key)
    updateCachedKeys(config, { remove: key })
    return null
  }

  const content = client.decodeFile(file).toString('utf8')
  writeCache(config, key, content)
  updateCachedKeys(config, { add: key })
  return content
}
