# Contributing to PersiaSSH

Thank you for your interest in contributing to PersiaSSH.

## Development Setup

Prerequisites: [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/Mahdips/PersiaSSH.git
cd PersiaSSH
npm ci
npm start
```

## Architecture Overview

| Directory | Role |
|---|---|
| `src/main.js` | Electron main process lifecycle, window creation, and single-instance lock |
| `src/preload.js` | Sandboxed `contextBridge` API exposed to renderer windows (zero raw secrets) |
| `src/lib/` | Core backend modules (`store`, `hostKeys`, `sshAuth`, `sshKeys`, `proxy`, `sessions`, `tunnels`, `sftp`, `sftpWindow`, `remoteEdit`, `transferQueue`, `reconnect`, `backupCrypto`, `i18n`, `ipc`) |
| `renderer/` | Vanilla HTML/CSS/JS renderer (`index.html`, `sftp.html`, 8 themes, bundled `Vazirmatn` fonts, Persian/English i18n) |
| `scripts/` | Asset sync, syntax check, doc verification, checksum generator, and Electron smoke harness |
| `test/` | Automated unit & integration tests (`npm test`) |
| `build/icons/` | Master vector app icon (`icon.svg`) and generated PNG/ICO launcher icons |

## Security Rules

- Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `connect-src 'none'` in every renderer window.
- Never pass passwords, passphrases, or private keys to the renderer.
- Do not use `innerHTML` with dynamic strings in `renderer/js/`; use `textContent` and DOM builders.
- Keep dependencies minimal — PersiaSSH intentionally uses vanilla HTML/CSS/JS and CommonJS with no frontend framework.

## Running Checks Before a Pull Request

```bash
npm run check:syntax
npm run verify:docs
npm test
```

On Linux with `xvfb`, you can also run the real Electron smoke test:

```bash
xvfb-run -a ./node_modules/.bin/electron --no-sandbox scripts/electron-smoke.js
```

## Pull Request Process

1. Fork the repository and create a feature branch (`feat/my-change` or `fix/my-fix`).
2. Add or update automated tests in `test/run_tests.js` for any behavior change.
3. Keep user-facing strings translated in both Persian (`fa`) and English (`en`) in `src/lib/i18n.js` and `renderer/js/i18n.js`.
4. Open a pull request using the repository PR template.
