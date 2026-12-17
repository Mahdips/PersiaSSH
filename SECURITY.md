# Security Policy

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report vulnerabilities privately using GitHub Private Vulnerability Reporting:

- https://github.com/Mahdips/PersiaSSH/security/advisories/new

Include reproduction steps, affected version, and potential impact. You will receive a response as soon as possible.

## Security Architecture

- **Process isolation:** Both the main window and the SFTP window run with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a strict Content Security Policy (`default-src 'self'; connect-src 'none'`).
- **Credential isolation:** Passwords, SSH key passphrases, and private keys remain strictly in the Electron main process. Staged private keys live in main-process memory under TTL tokens and are zeroed on clear or exit.
- **Encryption at rest:** Stored credentials in `servers.json` are encrypted with `AES-256-GCM`. The wrapping key (`master.key`) is protected by the OS keyring (`safeStorage`) or a `scrypt`-derived Master Password when no strong OS keyring is available (`basic_text` fallback is rejected).
- **Host key verification:** SSH host keys are verified using TOFU (`known_hosts.json`, `SHA256` fingerprints). Unknown or changed host keys require explicit user approval before authentication proceeds.
- **Temporary files:** Remote file edits use per-session private directories (`0700` dir / `0600` file on POSIX) and are deleted on session close and application quit.
- **Network privacy:** PersiaSSH makes no telemetry, analytics, update-check, or external CDN requests.
