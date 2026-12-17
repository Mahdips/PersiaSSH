'use strict';

const net = require('net');
const { SocksClient } = require('socks');
const { EventEmitter } = require('events');

class TunnelManager extends EventEmitter {
  constructor() {
    super();
    // sessionId -> Map(ruleId -> { rule, server, stats })
    this._active = new Map();
  }

  async startTunnelsForSession(sessionId, sshClient, rules = []) {
    const activeList = [];
    const map = new Map();
    this._active.set(sessionId, map);

    for (const rule of rules) {
      if (!rule || rule.enabled === false) continue;
      try {
        const entry = await this._startSingleRule(sessionId, sshClient, rule);
        map.set(rule.id, entry);
        activeList.push({ id: rule.id, ok: true, bindHost: entry.bindHost, bindPort: entry.bindPort });
      } catch (err) {
        activeList.push({ id: rule.id, ok: false, error: err.message });
        this.emit('tunnel-error', { sessionId, ruleId: rule.id, error: err.message });
      }
    }
    return activeList;
  }

  async _startSingleRule(sessionId, sshClient, rule) {
    const bindHost = String(rule.bindHost || '127.0.0.1').trim();
    const bindPort = Number(rule.bindPort);
    if (!bindPort || bindPort < 1 || bindPort > 65535) {
      throw new Error(`Invalid bindPort: ${rule.bindPort}`);
    }

    const stats = { activeConnections: 0, totalConnections: 0, bytesIn: 0, bytesOut: 0 };

    if (rule.type === 'L') {
      const destHost = String(rule.destHost || '127.0.0.1').trim();
      const destPort = Number(rule.destPort);
      const server = net.createServer((localSocket) => {
        stats.activeConnections++;
        stats.totalConnections++;
        this.emit('tunnel-stats', { sessionId, ruleId: rule.id, stats: { ...stats } });

        sshClient.forwardOut(
          localSocket.remoteAddress || '127.0.0.1',
          localSocket.remotePort || 0,
          destHost,
          destPort,
          (err, remoteStream) => {
            if (err) {
              stats.activeConnections = Math.max(0, stats.activeConnections - 1);
              localSocket.destroy();
              this.emit('tunnel-stats', { sessionId, ruleId: rule.id, stats: { ...stats } });
              return;
            }
            localSocket.on('data', (chunk) => {
              stats.bytesOut += chunk.length;
            });
            remoteStream.on('data', (chunk) => {
              stats.bytesIn += chunk.length;
            });
            localSocket.pipe(remoteStream).pipe(localSocket);
            const done = () => {
              stats.activeConnections = Math.max(0, stats.activeConnections - 1);
              this.emit('tunnel-stats', { sessionId, ruleId: rule.id, stats: { ...stats } });
            };
            localSocket.once('close', done);
            remoteStream.once('close', done);
            localSocket.once('error', () => remoteStream.destroy());
            remoteStream.once('error', () => localSocket.destroy());
          }
        );
      });

      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(bindPort, bindHost, resolve);
      });

      return {
        type: 'L',
        bindHost,
        bindPort,
        server,
        stats,
        close: () => new Promise((resolve) => server.close(() => resolve())),
      };
    }

    if (rule.type === 'R') {
      const destHost = String(rule.destHost || '127.0.0.1').trim();
      const destPort = Number(rule.destPort);
      await new Promise((resolve, reject) => {
        sshClient.forwardIn(bindHost, bindPort, (err, actualPort) => {
          if (err) return reject(err);
          if (actualPort) rule._boundPort = actualPort;
          resolve();
        });
      });

      const onTcpConn = (details, accept, reject) => {
        stats.activeConnections++;
        stats.totalConnections++;
        this.emit('tunnel-stats', { sessionId, ruleId: rule.id, stats: { ...stats } });
        const stream = accept();
        const local = net.connect(destPort, destHost, () => {
          stream.pipe(local).pipe(stream);
        });
        stream.on('data', (c) => { stats.bytesIn += c.length; });
        local.on('data', (c) => { stats.bytesOut += c.length; });
        const cleanup = () => {
          stats.activeConnections = Math.max(0, stats.activeConnections - 1);
          this.emit('tunnel-stats', { sessionId, ruleId: rule.id, stats: { ...stats } });
        };
        stream.once('close', cleanup);
        local.once('close', cleanup);
        stream.once('error', () => local.destroy());
        local.once('error', () => stream.destroy());
      };

      sshClient.on('tcp connection', onTcpConn);

      return {
        type: 'R',
        bindHost,
        bindPort: rule._boundPort || bindPort,
        stats,
        close: () =>
          new Promise((resolve) => {
            sshClient.removeListener('tcp connection', onTcpConn);
            sshClient.unforwardIn(bindHost, bindPort, () => resolve());
          }),
      };
    }

    if (rule.type === 'D') {
      const server = net.createServer((localSocket) => {
        localSocket.once('error', () => {});
        // Minimal SOCKS5 greeting & CONNECT handshake for Dynamic Forwarding (-D)
        let stage = 'greeting';
        let buf = Buffer.alloc(0);

        const onData = async (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          try {
            if (stage === 'greeting') {
              if (buf.length < 2) return;
              const nmethods = buf[1];
              if (buf.length < 2 + nmethods) return;
              buf = buf.subarray(2 + nmethods);
              // Reply: SOCKS5, NO AUTH (0x00)
              localSocket.write(Buffer.from([0x05, 0x00]));
              stage = 'request';
            }
            if (stage === 'request') {
              if (buf.length < 7) return;
              if (buf[0] !== 0x05 || buf[1] !== 0x01) {
                localSocket.end(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
                return;
              }
              const atyp = buf[3];
              let destHost;
              let offset;
              if (atyp === 0x01) {
                if (buf.length < 10) return;
                destHost = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
                offset = 8;
              } else if (atyp === 0x03) {
                const len = buf[4];
                if (buf.length < 5 + len + 2) return;
                destHost = buf.subarray(5, 5 + len).toString('utf8');
                offset = 5 + len;
              } else if (atyp === 0x04) {
                if (buf.length < 22) return;
                const parts = [];
                for (let i = 4; i < 20; i += 2) {
                  parts.push(buf.readUInt16BE(i).toString(16));
                }
                destHost = parts.join(':');
                offset = 20;
              } else {
                localSocket.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
                return;
              }
              const destPort = buf.readUInt16BE(offset);
              const rest = buf.subarray(offset + 2);
              localSocket.removeListener('data', onData);
              localSocket.pause();
              stage = 'connected';

              stats.activeConnections++;
              stats.totalConnections++;
              this.emit('tunnel-stats', { sessionId, ruleId: rule.id, stats: { ...stats } });

              sshClient.forwardOut(
                localSocket.remoteAddress || '127.0.0.1',
                localSocket.remotePort || 0,
                destHost,
                destPort,
                (err, remoteStream) => {
                  if (err) {
                    stats.activeConnections = Math.max(0, stats.activeConnections - 1);
                    localSocket.end(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
                    this.emit('tunnel-stats', { sessionId, ruleId: rule.id, stats: { ...stats } });
                    return;
                  }
                  localSocket.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
                  if (rest.length > 0) remoteStream.write(rest);
                  localSocket.on('data', (c) => { stats.bytesOut += c.length; });
                  remoteStream.on('data', (c) => { stats.bytesIn += c.length; });
                  localSocket.pipe(remoteStream).pipe(localSocket);
                  localSocket.resume();
                  const done = () => {
                    stats.activeConnections = Math.max(0, stats.activeConnections - 1);
                    this.emit('tunnel-stats', { sessionId, ruleId: rule.id, stats: { ...stats } });
                  };
                  localSocket.once('close', done);
                  remoteStream.once('close', done);
                  localSocket.once('error', () => remoteStream.destroy());
                  remoteStream.once('error', () => localSocket.destroy());
                }
              );
            }
          } catch (_) {
            localSocket.destroy();
          }
        };

        localSocket.on('data', onData);
      });

      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(bindPort, bindHost, resolve);
      });

      return {
        type: 'D',
        bindHost,
        bindPort,
        server,
        stats,
        close: () => new Promise((resolve) => server.close(() => resolve())),
      };
    }

    throw new Error(`Unsupported tunnel type: ${rule.type}`);
  }

  getStats(sessionId) {
    const map = this._active.get(sessionId);
    if (!map) return [];
    return Array.from(map.entries()).map(([ruleId, entry]) => ({
      ruleId,
      type: entry.type,
      bindHost: entry.bindHost,
      bindPort: entry.bindPort,
      stats: { ...entry.stats },
    }));
  }

  async stopTunnelsForSession(sessionId) {
    const map = this._active.get(sessionId);
    if (!map) return;
    this._active.delete(sessionId);
    for (const entry of map.values()) {
      try {
        await entry.close();
      } catch (_) {
        // ignore close error
      }
    }
  }

  async stopAll() {
    const ids = Array.from(this._active.keys());
    await Promise.all(ids.map((id) => this.stopTunnelsForSession(id)));
  }
}

module.exports = {
  TunnelManager,
};
