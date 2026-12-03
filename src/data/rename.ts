import { removeCache, updateCachedKeys } from '../cache'
import { createDataContext } from './client'
import { dataPath } from './path'
import { validateKey } from './validate'

/**
 * Rename a data key (and its backing GitHub file) without altering its value.
 *
 * GitHub has no native rename API, so this performs PUT(new) + DELETE(old).
 * PUT runs first so a failed PUT leaves the old file untouched; if PUT
 * succeeds but DELETE fails, both files exist and the caller is told.
 */
export async function renameDataValue(oldKey: string, newKey: string): Promise<void> {
  validateKey(oldKey)
  validateKey(newKey)
  if (oldKey === newKey) {
    throw new Error(`Old and new keys are the same ("${oldKey}"). Nothing to rename.`)
  }

  const { config, client } = createDataContext()
  const oldPath = dataPath(oldKey, config.path)
  const newPath = dataPath(newKey, config.path)

  const current = await client.getFile(oldPath)
  if (!current) {
    removeCache(config, oldKey)
    throw new Error(`Data key "${oldKey}" not found.`)
  }

  const conflict = await client.getFile(newPath)
  if (conflict) {
    throw new Error(`Data key "${newKey}" already exists. Remove it first if you want to overwrite.`)
  }

  const message = `cp: rename ${oldKey} -> ${newKey}`
  removeCache(config, oldKey)
  removeCache(config, newKey)
  await client.putFile(newPath, client.decodeFile(current), message)
  removeCache(config, newKey)

  try {
    await client.deleteFile(oldPath, current.sha, message)
  }
  catch (err) {
    removeCache(config, oldKey)
    updateCachedKeys(config, { add: newKey })
    throw new Error(
      `Created "${newKey}", but could not confirm removal of "${oldKey}": ${(err as Error).message}. `
      + 'Check both keys before retrying.',
      { cause: err }
    )
  }

  removeCache(config, oldKey)
  updateCachedKeys(config, { add: newKey, remove: oldKey })
}
