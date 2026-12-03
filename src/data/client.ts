import { ensureConfig } from '../config'
import { GitHubClient } from '../github'

export function createDataContext() {
  const config = ensureConfig()
  return { config, client: new GitHubClient(config.repo, config.token, config.branch) }
}
