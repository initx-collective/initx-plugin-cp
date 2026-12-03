import type { CpConfig } from '../config'
import process from 'node:process'
import { inquirer, loadingFunction, logger } from '@initx-plugin/utils'

import { clearConfigValue, CONFIG_DEFAULTS, getConfigToken, isConfigKey, loadConfig, normalizeConfigValue, saveConfig, setConfigValue } from '../config'
import { getDataValue, listDataKeys, removeDataValue, renameDataValue, setDataValue } from '../data'
import { pushRecent, removeRecent, renameRecent } from '../recent'
import { CP_RESERVED_CONFIG_KEYS, CpConfigCommand } from '../types'

interface ConfigOptions {
  refresh?: boolean
  reveal?: boolean
}

export async function handleConfigCommand(args: string[], options: ConfigOptions = {}): Promise<void> {
  const [command, ...rest] = args
  if (!command || CpConfigCommand.HELP === command || command === '--help' || command === '-h') {
    printConfigHelp()
    return
  }

  try {
    switch (command) {
      case CpConfigCommand.SET:
        await configSet(rest)
        break
      case CpConfigCommand.GET:
        await configGet(rest[0], options)
        break
      case CpConfigCommand.LIST:
      case CpConfigCommand.LS:
        await configList()
        break
      case CpConfigCommand.RM:
        await configRm(rest[0])
        break
      case CpConfigCommand.RENAME:
        await configRename(rest)
        break
      case CpConfigCommand.STATUS:
        configStatus(loadConfig())
        break
      case CpConfigCommand.SETUP:
        await configSetup()
        break
      default:
        logger.error(`Unknown command: ${command}`)
        printConfigHelp()
    }
  }
  catch (error) {
    logger.error(`cp-config ${command}: ${(error as Error).message}`)
  }
}

async function configSet(args: string[]): Promise<void> {
  const [key, ...rest] = args
  if (!key) {
    logger.error('Usage: cp-config set <key> <value>')
    return
  }

  if (isConfigKey(key)) {
    setConfigValue(key, rest.join(' '))
    if (key === 'token') {
      logger.warn('Use INITX_CP_TOKEN to supply a GitHub PAT without saving it to disk.')
    }
    logger.success(`Config "${key}" saved`)
    return
  }

  const value = rest.join(' ')
  if (!value) {
    logger.error('Usage: cp-config set <key> <value>')
    return
  }

  try {
    await loadingFunction(`Saving "${key}" to GitHub`, () => setDataValue(key, value))
    logger.success(`Data "${key}" saved`)
    pushRecent(key)
  }
  catch (err) {
    logger.error(`Failed to save data: ${(err as Error).message}`)
  }
}

async function configGet(key: string | undefined, { refresh, reveal }: ConfigOptions): Promise<void> {
  if (!key) {
    logger.error('Usage: cp-config get <key>')
    return
  }

  if (isConfigKey(key)) {
    const config = loadConfig()
    const value = key === 'token' ? getConfigToken(config) : config[key]
    if (!value) {
      logger.warn(`Config "${key}" is not set`)
      return
    }
    // eslint-disable-next-line no-console
    console.log(key === 'token' && !reveal ? '***' : value)
    return
  }

  try {
    const value = await loadingFunction(`Getting "${key}"`, () => getDataValue(key, { bypassCache: refresh }))
    if (value === null) {
      logger.error(`Data key "${key}" not found`)
      return
    }
    // eslint-disable-next-line no-console
    console.log(value)
  }
  catch (err) {
    logger.error(`Failed to get data: ${(err as Error).message}`)
  }
}

async function configList(): Promise<void> {
  try {
    const keys = await loadingFunction('Listing data keys', () => listDataKeys())
    if (keys.length === 0) {
      logger.info('No data keys configured')
      return
    }
    // eslint-disable-next-line no-console
    console.log(keys.join('\n'))
  }
  catch (err) {
    logger.error(`Failed to list data: ${(err as Error).message}`)
  }
}

async function configRm(key?: string): Promise<void> {
  if (!key) {
    logger.error('Usage: cp-config rm <key>')
    return
  }

  if (isConfigKey(key)) {
    clearConfigValue(key)
    logger.success(`Config "${key}" removed`)
    return
  }

  try {
    await loadingFunction(`Removing "${key}" from GitHub`, () => removeDataValue(key))
    logger.success(`Data "${key}" removed`)
    removeRecent(key)
  }
  catch (err) {
    logger.error(`Failed to remove data: ${(err as Error).message}`)
  }
}

async function configRename(args: string[]): Promise<void> {
  const [oldKey, newKey] = args
  if (!oldKey || !newKey) {
    logger.error('Usage: cp-config rename <oldKey> <newKey>')
    return
  }

  if (isConfigKey(oldKey) || isConfigKey(newKey)) {
    logger.error(`Cannot rename reserved config keys (${CP_RESERVED_CONFIG_KEYS.join(', ')}).`)
    return
  }

  try {
    await loadingFunction(`Renaming "${oldKey}" to "${newKey}"`, () => renameDataValue(oldKey, newKey))
    renameRecent(oldKey, newKey)
    logger.success(`Data "${oldKey}" renamed to "${newKey}"`)
  }
  catch (err) {
    logger.error(`Failed to rename data: ${(err as Error).message}`)
  }
}

function configStatus({ repo, token, branch, path }: CpConfig): void {
  const redacted = { repo, token: getConfigToken({ token }) ? '***' : undefined, branch, path }
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(redacted, null, 2))
}

async function configSetup(): Promise<void> {
  if (!process.stdin.isTTY) {
    logger.error('cp-config setup requires an interactive TTY. Use `cp-config set <key> <value>` instead.')
    return
  }

  const current = loadConfig()
  logger.info('cp-config setup — press Enter to keep the current value, type to overwrite.')

  try {
    const repo = await promptConfigValue('repo', 'GitHub repo (owner/repo)', current.repo)
    const token = normalizeConfigValue('token', await inquirer.password('GitHub PAT (Enter to keep the current value)', { mask: '*' }))
    const branch = await promptConfigValue('branch', 'Branch', current.branch || CONFIG_DEFAULTS.branch)
    const path = await promptConfigValue('path', 'Path inside repo', current.path || CONFIG_DEFAULTS.path)

    const config = { ...current, repo, branch, path, ...(token ? { token } : {}) }
    saveConfig(config)
    logger.success('cp configuration saved')
    if (!getConfigToken(config)) {
      logger.warn('Set INITX_CP_TOKEN or save a GitHub PAT to use remote data keys.')
    }
    configStatus(config)
  }
  catch (error) {
    if (error instanceof Error && ['ExitPromptError', 'AbortPromptError'].includes(error.name)) {
      logger.warn('Setup cancelled.')
      return
    }
    throw error
  }
}

async function promptConfigValue(key: 'repo' | 'branch' | 'path', message: string, defaultValue?: string): Promise<string> {
  const value = await inquirer.input(message, {
    default: defaultValue,
    validate: (input) => {
      try {
        normalizeConfigValue(key, input || defaultValue || '')
        return true
      }
      catch (error) {
        return (error as Error).message
      }
    }
  })
  return normalizeConfigValue(key, value || defaultValue || '')
}

function printConfigHelp(): void {
  const lines = [
    'Usage: cp-config <command> [args]',
    '',
    'Commands:',
    '  setup                 Interactive setup for repo / token / branch / path',
    '  set <key> <value>   Set a config value (repo, token, branch, path) or a data key',
    '  get <key> [--refresh] Get a config or data value (refresh reads GitHub)',
    '  get token --reveal   Print the active GitHub PAT',
    '  list, ls              List data keys',
    '  rm <key>              Remove a config or data key',
    '  rename <old> <new>    Rename a data key (file) without changing its value',
    '  status                Show config (token redacted)',
    '  help                  Show this help',
    '',
    'Config keys: repo, token, branch, path. Anything else is treated as a data key.',
    '',
    'Examples:',
    '  cp-config setup',
    '  cp-config set repo owner/private-repo',
    '  cp-config set token ghp_xxxxxxxxxxxx',
    '  cp-config set my-secret "hello world"',
    '  cp-config get my-secret',
    '  cp-config list',
    '  cp-config rm my-secret',
    '  cp-config rename my-secret renamed-secret'
  ]
  // eslint-disable-next-line no-console
  console.log(lines.join('\n'))
}
