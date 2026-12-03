import type { CpReservedConfigKey } from './types'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { CP_DIRECTORY, writePrivateFile } from './storage'
import { CP_RESERVED_CONFIG_KEYS } from './types'

const CONFIG_FILE = join(CP_DIRECTORY, 'config.json')
export const CONFIG_DEFAULTS = { branch: 'main', path: 'data' }

export type CpConfig = Partial<Record<CpReservedConfigKey, string>>
export type ResolvedCpConfig = Required<CpConfig>

export function isConfigKey(key: string): key is CpReservedConfigKey {
  return (CP_RESERVED_CONFIG_KEYS as readonly string[]).includes(key)
}

export function normalizeConfigValue(key: CpReservedConfigKey, value: string): string {
  const trimmed = value.trim()
  switch (key) {
    case 'repo': {
      if (!/^[\w-]+\/[\w.-]+$/.test(trimmed) || /\/\.{1,2}$/.test(trimmed)) {
        throw new Error('Repo must be in the form "owner/repo".')
      }
      return trimmed
    }
    case 'branch':
      if (/\s/.test(trimmed)) {
        throw new Error('Branch names cannot contain whitespace.')
      }
      return trimmed || CONFIG_DEFAULTS.branch
    case 'path': {
      if (!trimmed) {
        return CONFIG_DEFAULTS.path
      }
      const parts = trimmed.split('/').filter(part => part && part !== '.')
      if (trimmed.includes('\\') || parts.includes('..')) {
        throw new Error('Use a path inside the repository without backslashes or parent segments.')
      }
      return parts.join('/') || '.'
    }
    case 'token':
      return trimmed
  }
}

export function loadConfig(): CpConfig {
  let content: string
  try {
    content = readFileSync(CONFIG_FILE, 'utf8')
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {}
    }
    throw new Error('Could not read ~/.initx/cp/config.json.', { cause: error })
  }

  let config: unknown
  try {
    config = JSON.parse(content)
  }
  catch {
    throw new Error('Invalid JSON in ~/.initx/cp/config.json.')
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Expected a JSON object in ~/.initx/cp/config.json.')
  }
  const values = config as Record<string, unknown>
  for (const key of CP_RESERVED_CONFIG_KEYS) {
    if (values[key] !== undefined && typeof values[key] !== 'string') {
      throw new TypeError(`Expected a string for "${key}" in ~/.initx/cp/config.json.`)
    }
  }
  return config as CpConfig
}

export function saveConfig(config: CpConfig): void {
  writePrivateFile(CONFIG_FILE, `${JSON.stringify(config, null, 2)}\n`)
}

export function setConfigValue(key: CpReservedConfigKey, value: string): void {
  const config = loadConfig()
  config[key] = normalizeConfigValue(key, value)
  saveConfig(config)
}

export function clearConfigValue(key: CpReservedConfigKey): void {
  const config = loadConfig()
  delete config[key]
  saveConfig(config)
}

export function getConfigToken(config: CpConfig): string | undefined {
  return process.env.INITX_CP_TOKEN?.trim() || config.token?.trim()
}

export function ensureConfig(config = loadConfig()): ResolvedCpConfig {
  if (!config.repo) {
    throw new Error('cp-config repo is not set. Run `ix cp-config set repo <owner/repo>` first.')
  }
  const token = getConfigToken(config)
  if (!token) {
    throw new Error('Set INITX_CP_TOKEN or configure a GitHub PAT with `ix cp-config setup`.')
  }
  return {
    repo: normalizeConfigValue('repo', config.repo),
    token,
    branch: normalizeConfigValue('branch', config.branch ?? ''),
    path: normalizeConfigValue('path', config.path ?? '')
  }
}
