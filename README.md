<h1 align="center">initx ⚙️</h1>

<p align="center"><code>initx</code> A more convenient scripting engine</p>

<pre align="center">npx <b>initx &lt;something&gt;</b></pre>

## @initx-plugin/cp

Copy plugin for `initx`. Ships with built-in presets (SSH / GPG / CWD) and an optional GitHub-backed data store so you can copy private snippets from anywhere.

```bash
npx initx plugin add cp
```

## Usage

### Built-in presets

```bash
npx initx cp cwd    # current working directory
npx initx cp ssh    # SSH public key (picks from .ssh/ or interactively)
npx initx cp gpg    # GPG public key
```

Running `ix cp` with no key opens a picker immediately with presets and any locally known data keys. Recent successful copies appear first. Choose **Refresh GitHub data keys** on first use or after changes from another device. `ix cp --refresh` loads the current list before opening the picker, and `ix cp-config list` also refreshes the local list. A data key named `cwd`, `ssh` or `gpg` appears alongside the corresponding preset. `ix cp cwd`, `ix cp ssh` and `ix cp gpg` still select the presets directly.

### GitHub-backed data store

Point `cp` at a private GitHub repo and a personal access token, then store named snippets as files. Any `cp <key>` that is not a built-in preset will look up the file from the repo and copy it to your clipboard. Files are cached locally under `~/.initx/cp/cache/`.

#### 1. Configure the store

Either walk through an interactive setup or set values one by one:

```bash
npx initx cp-config setup
# or
npx initx cp-config set repo  owner/private-repo
npx initx cp-config set token ghp_xxxxxxxxxxxxxxxxxxxx
# optional
npx initx cp-config set branch main          # default: main
npx initx cp-config set path  data           # path inside the repo
```

`cp-config setup` saves the configuration after all prompts finish. Press Enter to keep the current value or type to overwrite it. The token prompt is masked.

Set `INITX_CP_TOKEN` in your environment to supply a fine-grained GitHub PAT for the target repository without saving it. This takes precedence over a token saved in `~/.initx/cp/config.json`. Saved tokens and cached snippets are local plaintext files. On POSIX, new files are owner-only and writes restrict the plugin's directory to the owner. On Windows, the files inherit permissions from the user profile.

`ix cp-config get token` masks the active token. Scripts that intentionally read the token can use `ix cp-config get token --reveal`.

#### 2. Add / fetch / remove data keys

```bash
npx initx cp-config set my-token "abc 123"
npx initx cp my-token       # copies "abc 123" to clipboard
npx initx cp-config get my-token
npx initx cp-config list
npx initx cp-config rm my-token
```

Each key becomes a file at `<path>/<key>` inside the repo, with the value as the file content. Keys cannot contain `/` and may not be `.` or `..`. Copies use the cache for the configured repository, branch and path. Use `ix cp <key> --refresh` or `ix cp-config get <key> --refresh` to fetch a value changed elsewhere. Older cache files lack repository information, so the first lookup after upgrading fetches the value from GitHub again.

#### 3. Inspect config

```bash
npx initx cp-config status     # shows config (token redacted)
```

## Documentation

[initx](https://github.com/initx-collective/initx)
