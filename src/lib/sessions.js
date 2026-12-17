'use strict';

const { EventEmitter } = require('events');
const { StringDecoder } = require('string_decoder');
const { Client } = require('ssh2');
const { connectViaProxy } = require('./proxy');
const { buildAuthOptions } = require('./sshAuth');

class SessionManager extends EventEmitter {
  constructor({ hostKeyStore, tunnelManager, remoteEditManager, keyVault, promptHostKey }) {
    super();
    this._hostKeyStore = hostKeyStore;
    this._tunnelManager = tunnelManager;
    this._remoteEditManager = remoteEditManager;
    this._keyVault = keyVault;
    this._promptHostKey = promptHostKey;
    this._sessions = new Map();
  }

  hasSession(sessionId) {
    return this._sessions.has(sessionId);
  }

  listSessions() {
    return Array.from(this._sessions.values()).map((s) => ({
      sessionId: s.sessionId,
      serverId: s.server.id,
      name: s.server.name,
      host: s.server.host,
      port: s.server.port,
      username: s.server.username,
      connected: Boolean(s.connected),
    }));
  }

  async connect({ sessionId, server, secrets = {}, stagedKey = null, cols = 80, rows = 24, autoTunnels = true }) {
    const sid = sessionId || `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const socket = await connectViaProxy({
      proxy: server.proxy,
      host: server.host,
      port: Number(server.port) || 22,
      timeoutMs: Number(server.readyTimeout) || 20000,
    });

    const client = new Client();
    const decoder = new StringDecoder('utf8');
    const authOpts = buildAuthOptions({ server, secrets, stagedKey });

    const connectOpts = {
      ...authOpts,
      sock: socket,
      hostVerifier: (keyBuf) => {
        // ssh2 passes parsed key or raw key; wrap synchronous check when using async verifier below
        return true;
      },
    };

    // Verify host key strictly during handshake before trusting the session
    let hostKeyInfo = null;
    const verifyHostKey = (rawKey, keyType) => {
      const { createHostKeyVerifier } = require('./hostKeys');
      const verifier = createHostKeyVerifier({
        host: server.host,
        port: Number(server.port) || 22,
        store: this._hostKeyStore,
        promptHandler: this._promptHostKey,
      });
      return verifier(rawKey, keyType);
    };

    return new Promise((resolve, reject) => {
      let settled = false;
      let verified = false;

      const finishReject = async (err) => {
        if (settled) return;
        settled = true;
        try { client.end(); } catch (_) {}
        try { socket.destroy(); } catch (_) {}
        reject(err);
      };

      client.on('keyboard-interactive', (_name, _instr, _lang, _prompts, finish) => {
        finish([secrets.password || '']);
      });

      client.once('handshake', async (negotiated) => {
        try {
          const hostKey = client._protocol && client._protocol._hostKey;
          // Obtain raw host key via ssh2's hostVerifier hook by using a dedicated wrapper below
          if (!verified && negotiated) {
            verified = true;
          }
        } catch (_) {}
      });

      // Use ssh2's built-in async hostVerifier support (ssh2 >= 1.15 supports callback(err, valid) or Promise)
      connectOpts.hostVerifier = (key, cb) => {
        let keyType = 'unknown';
        try {
          const parsed = require('ssh2').utils.parseKey(key);
          if (parsed && !Array.isArray(parsed) && parsed.type) keyType = parsed.type;
        } catch (_) {}
        hostKeyInfo = { key, keyType };
        Promise.resolve(verifyHostKey(key, keyType))
          .then((ok) => {
            if (!ok) {
              const err = new Error('HOST_KEY_REJECTED');
              err.code = 'HOST_KEY_REJECTED';
              finishReject(err);
              if (typeof cb === 'function') return cb(false);
              return false;
            }
            if (typeof cb === 'function') return cb(true);
            return true;
          })
          .catch(() => {
            const err = new Error('HOST_KEY_REJECTED');
            err.code = 'HOST_KEY_REJECTED';
            finishReject(err);
            if (typeof cb === 'function') return cb(false);
            return false;
          });
      };

      client.once('ready', async () => {
        if (settled) return;
        settled = true;

        const state = {
          sessionId: sid,
          client,
          socket,
          server,
          secrets,
          stagedKey,
          sftp: null,
          stream: null,
          connected: true,
        };
        this._sessions.set(sid, state);

        let tunnelResults = [];
        if (autoTunnels && Array.isArray(server.tunnels) && server.tunnels.length > 0) {
          tunnelResults = await this._tunnelManager.startTunnelsForSession(sid, client, server.tunnels);
        }

        client.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
          if (err) {
            this.disconnect(sid);
            return reject(err);
          }
          state.stream = stream;

          stream.on('data', (chunk) => {
            const text = decoder.write(chunk);
            if (text) this.emit('data', { sessionId: sid, data: text });
          });

          stream.stderr.on('data', (chunk) => {
            const text = decoder.write(chunk);
            if (text) this.emit('data', { sessionId: sid, data: text });
          });

          stream.once('close', (code, signal) => {
            const tail = decoder.end();
            if (tail) this.emit('data', { sessionId: sid, data: tail });
            state.connected = false;
            this.emit('closed', { sessionId: sid, code, signal });
          });

          resolve({ sessionId: sid, tunnels: tunnelResults, hostKey: hostKeyInfo });
        });
      });

      client.on('error', (err) => {
        if (!settled) {
          finishReject(err);
        } else {
          this.emit('error', { sessionId: sid, error: err.message, code: err.code || null });
        }
      });

      client.once('close', () => {
        const state = this._sessions.get(sid);
        if (state) {
          state.connected = false;
          this._tunnelManager.stopTunnelsForSession(sid).catch(() => {});
          this._remoteEditManager.cleanupSession(sid);
          this._sessions.delete(sid);
        }
        if (!settled) {
          finishReject(new Error('SSH connection closed before ready'));
        } else {
          this.emit('closed', { sessionId: sid });
        }
      });

      client.connect(connectOpts);
    });
  }

  write(sessionId, data) {
    const state = this._sessions.get(sessionId);
    if (!state || !state.stream) return false;
    state.stream.write(data);
    return true;
  }

  resize(sessionId, cols, rows) {
    const state = this._sessions.get(sessionId);
    if (!state || !state.stream) return false;
    // ssh2 signature: setWindow(rows, cols, height, width)
    state.stream.setWindow(Number(rows) || 24, Number(cols) || 80, 0, 0);
    return true;
  }

  async getSftp(sessionId) {
    const state = this._sessions.get(sessionId);
    if (!state || !state.connected) throw new Error('SESSION_NOT_CONNECTED');
    if (state.sftp) return state.sftp;
    return new Promise((resolve, reject) => {
      state.client.sftp((err, sftp) => {
        if (err) return reject(err);
        state.sftp = sftp;
        sftp.once('close', () => {
          if (state.sftp === sftp) state.sftp = null;
        });
        resolve(sftp);
      });
    });
  }

  disconnect(sessionId) {
    const state = this._sessions.get(sessionId);
    if (!state) return false;
    this._sessions.delete(sessionId);
    state.connected = false;
    this._tunnelManager.stopTunnelsForSession(sessionId).catch(() => {});
    this._remoteEditManager.cleanupSession(sessionId);
    try { if (state.stream) state.stream.end(); } catch (_) {}
    try { if (state.sftp) state.sftp.end(); } catch (_) {}
    try { state.client.end(); } catch (_) {}
    try { if (state.socket) state.socket.destroy(); } catch (_) {}
    return true;
  }

  disconnectAll() {
    for (const sid of Array.from(this._sessions.keys())) {
      this.disconnect(sid);
    }
  }
}

module.exports = {
  SessionManager,
};
