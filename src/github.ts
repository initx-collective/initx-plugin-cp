import { Buffer } from 'node:buffer'
import { URL } from 'node:url'

export interface GitHubFile {
  name: string
  path: string
  sha: string
  size: number
  content: string
  encoding: string
  type: 'file' | 'dir' | 'symlink' | 'submodule'
}

export interface GitHubDirEntry {
  name: string
  path: string
  sha: string
  type: 'file' | 'dir'
  size: number
}

export class GitHubApiError extends Error {
  constructor(
    public status: number,
    public statusText: string,
    public body?: string
  ) {
    super(`GitHub API error: ${status} ${statusText}${body ? ` - ${body}` : ''}`)
    this.name = 'GitHubApiError'
  }
}

const USER_AGENT = 'initx-plugin-cp'
const REQUEST_TIMEOUT_MS = 10_000

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

export class GitHubClient {
  constructor(
    private repo: string,
    private token: string,
    private branch: string = 'main'
  ) {}

  private apiUrl(path: string): URL {
    const [owner, repoName] = this.repo.split('/', 2)
    return new URL(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/contents/${encodePath(path)}`)
  }

  private headers(): Record<string, string> {
    return {
      'Authorization': `Bearer ${this.token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': USER_AGENT
    }
  }

  private async request<T>(path: string, method: 'GET' | 'PUT' | 'DELETE', body?: object): Promise<T | null> {
    const url = this.apiUrl(path)
    const headers = this.headers()
    if (method === 'GET') {
      url.searchParams.set('ref', this.branch)
    }
    if (body) {
      headers['Content-Type'] = 'application/json'
    }

    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    try {
      const response = await fetch(url, { method, headers, body: body && JSON.stringify(body), signal })
      if (method === 'GET' && response.status === 404) {
        await response.body?.cancel().catch(() => {})
        return null
      }
      if (!response.ok) {
        throw new GitHubApiError(response.status, response.statusText, await response.text())
      }
      if (method !== 'GET') {
        await response.body?.cancel().catch(() => {})
        return null
      }
      return await response.json() as T
    }
    catch (error) {
      if (signal.aborted) {
        throw new Error(`GitHub request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds (${method}).`, { cause: error })
      }
      throw error
    }
  }

  async getFile(path: string): Promise<GitHubFile | null> {
    const data = await this.request<GitHubFile>(path, 'GET')
    if (data === null) {
      return null
    }
    if (data.type !== 'file') {
      throw new Error(`Path "${path}" is not a file.`)
    }
    return data
  }

  async listDir(path: string): Promise<GitHubDirEntry[]> {
    const data = await this.request<GitHubDirEntry[]>(path, 'GET')
    if (data === null) {
      return []
    }
    if (!Array.isArray(data)) {
      throw new TypeError(`Path "${path}" is not a directory.`)
    }
    return data
  }

  async putFile(
    path: string,
    content: Buffer,
    message?: string,
    sha?: string
  ): Promise<void> {
    const body = {
      message: message ?? `cp: update ${path}`,
      content: content.toString('base64'),
      branch: this.branch,
      ...(sha ? { sha } : {})
    }
    await this.request(path, 'PUT', body)
  }

  async deleteFile(path: string, sha: string, message?: string): Promise<void> {
    const body = {
      message: message ?? `cp: delete ${path}`,
      sha,
      branch: this.branch
    }
    await this.request(path, 'DELETE', body)
  }

  decodeFile(file: GitHubFile): Buffer {
    if (file.encoding !== 'base64' || typeof file.content !== 'string') {
      throw new Error(`GitHub did not return inline content for "${file.name}".`)
    }
    return Buffer.from(file.content, 'base64')
  }
}
