import type { SearchChoice } from '@initx-plugin/utils'
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process, { cwd } from 'node:process'
import { c, gpgList, inquirer, loadingFunction, logger } from '@initx-plugin/utils'

import { copyToClipboard } from '../clipboard'
import { getCachedDataKeys, getDataValue, listDataKeys } from '../data'
import { loadRecent, pushRecent, recentId } from '../recent'
import { CpType, isPresetKey } from '../types'

type CopyItem = { kind: 'preset', key: CpType } | { kind: 'data', key: string }

const PRESETS = {
  [CpType.SSH]: { read: readSsh, success: 'Key copied to clipboard' },
  [CpType.GPG]: { read: readGpg, success: 'GPG public key copied to clipboard' },
  [CpType.CWD]: { read: cwd, success: 'Current working directory copied to clipboard' }
}

export async function handleCopy(args: string[], refresh = false): Promise<void> {
  const [key] = args
  if (!key) {
    logger.error(`Please enter the copy type. Available presets: ${Object.keys(PRESETS).join(', ')}`)
    return
  }
  await copyItem(isPresetKey(key) ? { kind: 'preset', key } : { kind: 'data', key }, refresh)
}

function pickerItems(dataKeys: string[]): Map<string, CopyItem> {
  const items = new Map<string, CopyItem>()
  for (const key of Object.values(CpType)) {
    items.set(recentId('preset', key), { kind: 'preset', key })
  }
  for (const key of [...dataKeys].sort()) {
    items.set(recentId('data', key), { kind: 'data', key })
  }
  const ordered = new Map<string, CopyItem>()
  for (const id of loadRecent()) {
    const item = items.get(id)
    if (item) {
      ordered.set(id, item)
    }
  }
  return new Map([...ordered, ...items])
}

async function refreshDataKeys(): Promise<string[] | null> {
  try {
    return await loadingFunction('Loading GitHub data keys', () => listDataKeys())
  }
  catch (error) {
    logger.warn(`Could not load data keys: ${(error as Error).message}`)
    return null
  }
}

export async function runList(refresh = false): Promise<void> {
  if (!process.stdin.isTTY) {
    logger.error('cp (interactive picker) requires an interactive TTY.')
    return
  }

  let dataKeys: string[] | null = null
  try {
    dataKeys = getCachedDataKeys()
  }
  catch (error) {
    logger.warn(`Could not load the cp configuration: ${(error as Error).message}`)
  }
  if (refresh && dataKeys !== null) {
    dataKeys = await refreshDataKeys() ?? dataKeys
  }

  while (true) {
    const items = pickerItems(dataKeys ?? [])
    const choices: SearchChoice<string>[] = [...items].map(([value, item]) => ({
      name: item.kind === 'data' && isPresetKey(item.key) ? `${item.key} (data)` : item.key,
      value,
      description: item.kind
    }))
    if (dataKeys !== null) {
      choices.push({ name: 'Refresh GitHub data keys', value: 'refresh', description: 'fetch the current list' })
    }
    const picked = await inquirer.search('Select a key to copy', choices)
    if (picked === 'refresh') {
      dataKeys = await refreshDataKeys() ?? dataKeys
      continue
    }
    const item = items.get(picked)
    if (item) {
      await copyItem(item, refresh)
    }
    return
  }
}

async function copyItem(item: CopyItem, refresh = false): Promise<void> {
  const { key, kind } = item
  let content: string | null
  try {
    content = kind === 'preset'
      ? await PRESETS[key].read()
      : await loadingFunction(`Getting "${key}"`, () => getDataValue(key, { bypassCache: refresh }))
  }
  catch (error) {
    logger.error(`Could not get "${key}": ${(error as Error).message}`)
    return
  }

  if (content === null) {
    logger.error(`Data key "${key}" not found. Use \`ix cp-config set ${key} <value>\` to create it.`)
    return
  }

  try {
    await copyToClipboard(content)
  }
  catch (error) {
    logger.error(`Could not copy "${key}" to the clipboard: ${(error as Error).message}`)
    return
  }

  logger.success(kind === 'preset' ? PRESETS[key].success : `Data key "${key}" copied to clipboard`)
  pushRecent(recentId(kind, key))
}

async function readSsh(): Promise<string> {
  const directory = join(homedir(), '.ssh')
  const keys = readdirSync(directory).filter(file => file.endsWith('.pub'))
  if (keys.length === 0) {
    throw new Error('SSH public key not found.')
  }
  const index = keys.length === 1 ? 0 : await inquirer.select('Select SSH key', keys)
  return readFileSync(join(directory, keys[index]!), 'utf8')
}

async function readGpg(): Promise<string> {
  const list = await gpgList()
  if (list.length === 0) {
    throw new Error('No GPG keys found.')
  }

  const index = list.length === 1
    ? 0
    : await inquirer.select('Select GPG key', list.map(({ key, name, email }) => `${key} - ${name} <${email}>`))
  const { key } = list[index]!
  const result = await c('gpg', ['--armor', '--export', key])
  if (!result.success || !result.content) {
    throw new Error(result.content || 'GPG produced no public key.')
  }
  return result.content
}
