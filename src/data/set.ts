import { Buffer } from 'node:buffer'
import { removeCache, updateCachedKeys } from '../cache'
import { createDataContext } from './client'
import { dataPath } from './path'
import { validateKey } from './validate'

export async function setDataValue(key: string, value: string): Promise<void> {
  validateKey(key)
  const { config, client } = createDataContext()
  const path = dataPath(key, config.path)

  const current = await client.getFile(path)
  removeCache(config, key)
  await client.putFile(path, Buffer.from(value, 'utf8'), `cp: set ${key}`, current?.sha)
  removeCache(config, key)
  updateCachedKeys(config, { add: key })
}
