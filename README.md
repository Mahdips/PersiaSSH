<p align="center">
  <img src="build/icons/icon.svg" alt="PersiaSSH app logo" width="88" height="88" />
</p>

# PersiaSSH

<p align="center">
  <strong>A Persian-first (RTL) and English desktop SSH/SFTP client for Windows and Linux, with per-server SOCKS5/HTTP proxy and SSH port forwarding.</strong>
</p>

<p align="center">
  <a href="https://github.com/Mahdips/PersiaSSH/releases/latest"><img src="https://img.shields.io/github/v/release/Mahdips/PersiaSSH?label=release&color=2DD4BF" alt="Latest Release" /></a>
  <a href="https://github.com/Mahdips/PersiaSSH/actions/workflows/ci.yml"><img src="https://github.com/Mahdips/PersiaSSH/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-172235" alt="Platform: Windows and Linux" />
  <img src="https://img.shields.io/badge/UI-Persian%20RTL%20%7C%20English-0F766E" alt="UI: Persian RTL and English" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://github.com/Mahdips/PersiaSSH/releases/latest">Download</a> •
  <a href="README.fa.md">فارسی (Persian)</a> •
  <a href="#features">Features</a> •
  <a href="#installation">Installation</a> •
  <a href="#keyboard-shortcuts">Shortcuts</a> •
  <a href="SECURITY.md">Security</a> •
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

<p align="center">
  <img src="docs/assets/main-window.png" alt="PersiaSSH v1.0 main window showing the Firouzeh dark theme, local Vazirmatn font, sidebar server groups, and embedded app logo" width="860" />
  <br />
  <sub>Main window with the default Firouzeh Dark theme, bundled Vazirmatn font, and server groups</sub>
</p>

## Why PersiaSSH?

Connecting to SSH servers through local proxies (such as V2Ray/Xray SOCKS5 or HTTP CONNECT) often requires fragile command-line flags or heavyweight clients that lack proper Persian right-to-left typography. PersiaSSH provides a focused desktop client built with Electron, `ssh2`, `socks`, and `xterm.js` that keeps credentials isolated in the main process and works offline without external CDN requests.

```mermaid
flowchart LR
  UI["Renderer Process<br/>(Sandboxed, contextIsolation)<br/>xterm.js + SFTP UI"]
  IPC["Preload Bridge<br/>(No secrets exposed)"]
  Main["Main Process<br/>ssh2 • socks • safeStorage<br/>TOFU Host Keys • Tunnels"]
  Proxy["Optional Per-Server Proxy<br/>SOCKS4 / SOCKS5 / HTTP CONNECT"]
  Server["Remote SSH / SFTP Server"]

  UI <-->|Scoped IPC| IPC
  IPC <--> Main
  Main -->|Direct or Proxied TCP| Proxy
  Proxy --> Server
  Main -->|Direct| Server
```

## Features

- **Per-server proxy routing:** Connect directly or through SOCKS4, SOCKS5 (with username/password), or HTTP CONNECT (Basic Auth) independently for each saved server.
- **Multi-tab SSH terminal with search and snippets:** Run multiple sessions in `xterm.js`, search terminal scrollback (`Ctrl+Shift+F`), and insert reusable command snippets (`Ctrl+Shift+I`) without auto-pressing Enter.
- **Explorer-style SFTP with conflict-safe remote editing:** Browse, drag-and-drop recursive uploads, queue concurrent transfers (max 2) with cancel/retry, and edit remote files with `mtime` + `SHA-256` conflict detection.
- **SSH port forwarding (`-L`, `-R`, `-D`):** Configure Local, Remote, and Dynamic SOCKS5 tunnels per server (binding to `127.0.0.1` by default) with live connection counters.
- **Host key verification (TOFU) and SSH key vault:** Inspect `SHA256` host key fingerprints on first connect, get a blocking warning on key changes (`known_hosts.json`), and stage private keys (including passphrase-protected keys) in main-process memory without exposing them to the renderer.
- **Encrypted local storage and portable backups:** Secrets are encrypted with `AES-256-GCM` via OS keyring (`safeStorage`) or a `scrypt`-derived Master Password fallback, plus password-protected server export/import.
- **Bilingual RTL/LTR interface and 8 themes:** Switch live between Persian (RTL) and English (LTR) with local `Vazirmatn` fonts, server groups, live search, and 8 synchronized UI/terminal themes (`Firouzeh Dark`, `Firouzeh Light`, `Midnight`, `Dim`, `Light`, `Dracula`, `Solarized Dark`, `Gruvbox Dark`).

<details>
<summary>More screenshots (Server editor, tunnels, and settings)</summary>

<p align="center">
  <img src="docs/assets/server-modal-tunnels.png" alt="Add or edit server modal showing SSH tunnel port-forwarding rules" width="780" />
  <br />
  <sub>Server configuration and SSH port-forwarding rules (-L / -R / -D)</sub>
</p>

<p align="center">
  <img src="docs/assets/settings-modal.png" alt="Settings modal for switching themes, font size, and Persian or English language" width="780" />
  <br />
  <sub>Appearance, language (Persian RTL / English LTR), and terminal preferences</sub>
</p>

</details>

## Quick Start

### Option 1: Install a pre-built package

Download the installer for your OS from the [Latest Release](https://github.com/Mahdips/PersiaSSH/releases/latest) (see [Installation](#installation) for checksum verification).

### Option 2: Run from source

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/Mahdips/PersiaSSH.git
cd PersiaSSH
npm install
npm start
```

Expected result: `npm install` bundles local `xterm.js` assets and syncs the app logo into `renderer/assets/logo.svg` via `postinstall`, and `npm start` opens the PersiaSSH desktop window.

## Installation

### Pre-built Binaries (Windows & Linux x64)

| Platform | File | Install / Run |
|---|---|---|
| **Windows (Installer)** | `PersiaSSH-Setup-1.0.0-x64.exe` | Run the NSIS installer (creates Start Menu and Desktop shortcuts) |
| **Windows (Portable)** | `PersiaSSH-Portable-1.0.0-x64.exe` | Run directly without installing |
| **Ubuntu / Debian** | `PersiaSSH-1.0.0-amd64.deb` | `sudo apt install ./PersiaSSH-1.0.0-amd64.deb` |
| **Linux (AppImage)** | `PersiaSSH-1.0.0-x86_64.AppImage` | `chmod +x PersiaSSH-1.0.0-x86_64.AppImage && ./PersiaSSH-1.0.0-x86_64.AppImage` |

### Verify Checksums

Binaries are currently **unsigned**. Verify your download against `SHA256SUMS.txt` from the same release:

```bash
sha256sum -c SHA256SUMS.txt
```

### Build Installers from Source

```bash
npm run dist:linux     # Builds AppImage + .deb in dist/ (Linux x64)
npm run dist:win       # Builds NSIS Setup + Portable .exe in dist/ (Windows x64)
npm run dist:portable  # Builds Windows Portable .exe only
```

## Usage

### 1. Add a Server Behind a Proxy
1. Click **New Server** (`Ctrl+N`, or `Ctrl+Shift+N` while focused inside a terminal).
2. Enter the host, port, username, and either a password or an SSH private key (picked from disk or discovered in `~/.ssh`).
3. Open the **Proxy** tab to route through `SOCKS5`, `SOCKS4`, or `HTTP CONNECT` (for example `127.0.0.1:10808`).
4. Save and click the server in the sidebar. On first connection, verify and approve the server's `SHA256` host key fingerprint.

### 2. Configure SSH Port Forwarding
Open any saved server, switch to the **Tunnels** tab, and add Local (`-L`), Remote (`-R`), or Dynamic SOCKS5 (`-D`) rules. Tunnels default to binding on `127.0.0.1` and activate automatically when the session connects.

### 3. Browse SFTP and Edit Remote Files Safely
Click **Files** on an active terminal tab to open an isolated SFTP window. Clicking **Edit** on a remote file stages a private temporary copy (`0700`/`0600` on POSIX), opens it in your system editor, and checks `mtime` + `SHA-256` for remote conflicts before saving changes back.

### 4. Switch Language, Theme, or Create an Encrypted Backup
- Open **Settings** (`Ctrl+,`) to switch between Persian (RTL) and English (LTR), pick any of the 8 themes, or manage trusted TOFU host keys.
- Click **Backup** in the sidebar to export or import servers encrypted with `scrypt` + `AES-256-GCM`.

## Keyboard Shortcuts

Terminal-focused shortcuts use `Ctrl+Shift` so standard shell bindings such as `Ctrl+W` (delete previous word), `Ctrl+T`, and `Ctrl+N` continue working inside remote shells.

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+P` | Open Command Palette |
| `Ctrl+,` | Open Settings |
| `Ctrl+Shift+F` | Search in active terminal scrollback |
| `Ctrl+Shift+I` | Open Command Snippets |
| `Ctrl+N` / `Ctrl+Shift+N` (in terminal) | Add a new server |
| `Ctrl+T` / `Ctrl+Shift+T` (in terminal) | Open a new terminal tab |
| `Ctrl+Shift+W` | Close the active terminal tab (prompts when connected) |
| `Ctrl+Shift+C` / `Ctrl+Shift+V` | Copy / Paste in terminal |
| `Esc` | Close open modal or search bar |

## Data Storage & Configuration

PersiaSSH does not use `.env` files. All configuration and encrypted data live in Electron's per-user `userData` directory:

- **Windows:** `%APPDATA%\persiassh`
- **Linux:** `~/.config/persiassh`

| File / Setting | Location | Default / Format | Purpose |
|---|---|---|---|
| `servers.json` | `<userData>/servers.json` | AES-256-GCM encrypted secrets | Saved servers, groups, proxy configs, tunnels, and snippets |
| `master.key` | `<userData>/master.key` | OS `safeStorage` or `scrypt` Master Password | Wraps the local AES-256-GCM data encryption key |
| `known_hosts.json` | `<userData>/known_hosts.json` | `SHA256` fingerprints | Trusted SSH host keys (TOFU) |
| `ui-prefs.json` | `<userData>/ui-prefs.json` | JSON (`lang`: `fa` or `en`) | Saved UI language preference |
| Theme preference | Renderer `localStorage` (`persiassh-theme`) | `firouzeh-dark` | Active theme (8 built-in themes) |
| Remote edit temp dir | `<os.tmpdir()>/persiassh-edit/` | `0700` dir / `0600` file (POSIX) | Temporary working copy while editing a remote file; deleted on close/quit |
| Terminal defaults | Built-in (`renderer/js/main.js`) | `fontSize: 14`, `scrollback: 5000` | Default xterm.js terminal configuration |

## Troubleshooting

| Problem / Error | Cause & Fix |
|---|---|
| `dlopen(): error loading libfuse.so.2` when launching `.AppImage` (Ubuntu 24.04+ / 26.04) | Install the native `.deb` package (`sudo apt install ./PersiaSSH-1.0.0-amd64.deb`) or run with `APPIMAGE_EXTRACT_AND_RUN=1 ./PersiaSSH-1.0.0-x86_64.AppImage`. |
| `ECONNREFUSED` on proxy (`127.0.0.1:...`) | Your local proxy client (e.g. V2Ray/Xray) is not running or is listening on a different port. Verify the proxy host and port in the server settings. |
| `ETIMEDOUT` / `ENOTFOUND` | Check the server address, DNS, firewall rules, or whether the server requires a proxy to reach. |
| `All configured authentication methods failed` | Verify your username, password, or SSH key passphrase and confirm the server accepts that authentication method. |
| Host key warning on connect | The remote server's host key changed (server reinstall or possible MITM). Compare the displayed `SHA256` fingerprint with your server administrator before accepting. |
| OS keyring unavailable on Linux (`basic_text` backend) | PersiaSSH automatically prompts you to create a `scrypt`-derived Master Password to encrypt `master.key` without weakening storage security. |
| Windows SmartScreen warning | Builds are currently unsigned. Verify the installer hash against `SHA256SUMS.txt`, then choose **More info → Run anyway**. |

## Security & Privacy

- **What is stored locally:** Server metadata and `AES-256-GCM`-encrypted secrets in `<userData>/servers.json`, wrapped key in `<userData>/master.key`, trusted host fingerprints in `<userData>/known_hosts.json`, and language preference in `<userData>/ui-prefs.json`.
- **What leaves your machine:** Only connections you explicitly initiate to your configured SSH/SFTP servers and proxies. PersiaSSH makes **zero telemetry, analytics, update-check, or external CDN requests** — `Vazirmatn` fonts and `xterm.js` bundles are packaged locally.
- **Process isolation:** Renderer windows run with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and strict CSP (`connect-src 'none'`). Passwords, passphrases, and private keys never leave the main process.
- **Reporting a vulnerability:** See [SECURITY.md](SECURITY.md) for private reporting instructions.

## Testing

```bash
npm run check:syntax
npm run verify:docs
npm test
```

The test suite runs 10 automated unit and integration suites (`hostkeys`, `store`, `proxy`, `sessions`, `sftp_errors`, `stack`, `sftp`, `ui_ux`, `modules`, `packaging`) using in-process mock `ssh2` servers, SOCKS5/HTTP CONNECT proxies, and ephemeral in-memory Ed25519 keys.

## Contributing & Acknowledgements

- Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, coding guidelines, and PR steps.
- Release history is tracked in [CHANGELOG.md](CHANGELOG.md).
- Built with [Electron](https://www.electronjs.org), [ssh2](https://github.com/mscdex/ssh2), [socks](https://github.com/JoshGlazebrook/socks), [xterm.js](https://xtermjs.org), and [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (SIL Open Font License).

## License

Released under the [MIT License](LICENSE).
