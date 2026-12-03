export enum CpType {
  SSH = 'ssh',
  GPG = 'gpg',
  CWD = 'cwd'
}

const PRESET_KEYS = new Set<string>(Object.values(CpType))

export function isPresetKey(key: string): key is CpType {
  return PRESET_KEYS.has(key)
}

export enum CpConfigCommand {
  SET = 'set',
  GET = 'get',
  LIST = 'list',
  LS = 'ls',
  RM = 'rm',
  RENAME = 'rename',
  STATUS = 'status',
  SETUP = 'setup',
  HELP = 'help'
}

/**
 * Reserved keys for plugin configuration.
 * Anything else is treated as a data key.
 */
export const CP_RESERVED_CONFIG_KEYS = ['repo', 'token', 'branch', 'path'] as const

export type CpReservedConfigKey = typeof CP_RESERVED_CONFIG_KEYS[number]
