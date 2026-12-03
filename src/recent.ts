import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { logger } from '@initx-plugin/utils'

import { CP_DIRECTORY, writePrivateFile } from './storage'
import { isPresetKey } from './types'

const RECENT_FILE = join(CP_DIRECTORY, 'recent.json')

export function recentId(kind: 'preset' | 'data', key: string): string {
  return `${kind}:${key}`
}

export function loadRecent(): string[] {
  try {
    const store = JSON.parse(readFileSync(RECENT_FILE, 'utf8')) as { order?: unknown, version?: number }
    if (!Array.isArray(store?.order)) {
      return []
    }
    const keys = store.order.filter((key): key is string => typeof key === 'string')
    return store.version === 2 ? keys : keys.map(key => recentId(isPresetKey(key) ? 'preset' : 'data', key))
  }
  catch {
    return []
  }
}

function saveRecent(order: string[]): void {
  try {
    writePrivateFile(RECENT_FILE, `${JSON.stringify({ version: 2, order }, null, 2)}\n`)
  }
  catch {
    logger.warn('Could not save the cp history.')
  }
}

export function pushRecent(id: string): void {
  const order = loadRecent()
  if (order[0] !== id) {
    saveRecent([id, ...order.filter(entry => entry !== id)])
  }
}

export function removeRecent(key: string): void {
  const id = recentId('data', key)
  const order = loadRecent()
  if (order.includes(id)) {
    saveRecent(order.filter(entry => entry !== id))
  }
}

export function renameRecent(oldKey: string, newKey: string): void {
  const oldId = recentId('data', oldKey)
  const order = loadRecent()
  const index = order.indexOf(oldId)
  if (index !== -1) {
    order[index] = recentId('data', newKey)
    saveRecent([...new Set(order)])
  }
}
