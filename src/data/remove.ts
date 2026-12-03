import { removeCache, updateCachedKeys } from '../cache'
import { createDataContext } from './client'
import { dataPath } from './path'
import { validateKey } from './validate'

export async function removeDataValue(key: string): Promise<void> {
  validateKey(key)
  const { config, client } = createDataContext()
  const path = dataPath(key, config.path)

  const current = await client.getFile(path)
  removeCache(config, key)
  if (current) {
    await client.deleteFile(path, current.sha, `cp: delete ${key}`)
    removeCache(config, key)
  }
  updateCachedKeys(config, { remove: key })
}
