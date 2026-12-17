# Changelog

All notable changes to PersiaSSH are documented in this file.

## [1.0.0] — 2026-12-17

Initial official release of PersiaSSH.

### Added
- **Multi-tab SSH terminal (`xterm.js`)** with UTF-8 decoding (`StringDecoder`), proper PTY resize (`rows, cols`), scrollback search (`@xterm/addon-search`), and auto-fit (`@xterm/addon-fit`).
- **Per-server proxy routing** supporting Direct, SOCKS4, SOCKS5 (with username/password), and HTTP CONNECT (Basic Auth, explicit HTTP 407 handling).
- **SSH port forwarding** supporting Local (`-L`), Remote (`-R`), and Dynamic SOCKS5 (`-D`) tunnels bound to `127.0.0.1` by default with live connection stats.
- **Explorer-style SFTP manager** in an isolated sandboxed window with drag-and-drop recursive folder upload, concurrent transfer queue (max 2, cancel/retry), and conflict-safe remote file editing (`mtime` + `SHA-256` verification).
- **TOFU SSH host key verification** (`known_hosts.json`, `SHA256` fingerprints) with blocking warnings on changed host keys and key revocation in Settings.
- **Main-process SSH key vault** (file picker + `~/.ssh` discovery, TTL staged tokens, passphrase-protected key support) ensuring private keys, passphrases, and passwords never reach renderer processes.
- **Encrypted local storage & portable backups** using `AES-256-GCM` with OS keyring (`safeStorage`) or `scrypt` Master Password fallback on systems without a strong keyring.
- **Bilingual Persian (RTL) and English (LTR) UI** with bundled local `Vazirmatn` fonts (zero external CDN requests), server groups, live search, command palette, reusable snippets, and 8 synchronized UI/terminal themes.
- **Cross-platform packaging & CI** for Windows (NSIS Setup + Portable `.exe`) and Linux (`.deb` + `.AppImage`) with automated SHA-256 checksums and 10 automated unit/integration test suites plus a real Electron smoke test.
