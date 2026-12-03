import { execFile } from 'node:child_process'
import process from 'node:process'
import { writeText } from 'tinyclip'

// Windows PowerShell can take longer to start than tinyclip's 3-second limit.
const WINDOWS_CLIPBOARD_TIMEOUT = 10_000
const WINDOWS_CLIPBOARD_SCRIPT = [
  '$ErrorActionPreference = \'Stop\'',
  '[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)',
  '$text = [Console]::In.ReadToEnd()',
  'if ($text.Length -gt 0) { Set-Clipboard -Value $text }',
  'else { Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::Clear() }'
].join('\n')

export function copyToClipboard(text: string): Promise<void> {
  if (process.platform !== 'win32')
    return writeText(text)

  return new Promise((resolve, reject) => {
    const child = execFile('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-STA',
      '-Command',
      WINDOWS_CLIPBOARD_SCRIPT
    ], { windowsHide: true, timeout: WINDOWS_CLIPBOARD_TIMEOUT }, (error) => {
      if (error) {
        const message = error.killed ? 'Windows clipboard write timed out after 10 seconds' : 'Could not write to the Windows clipboard'
        reject(new Error(message, { cause: error }))
        return
      }
      resolve()
    })
    child.stdin?.on('error', reject).end(text, 'utf8')
  })
}
