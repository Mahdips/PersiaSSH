'use strict';

const http = require('http');
const net = require('net');
const { SocksClient } = require('socks');

function connectDirect({ host, port, timeoutMs = 20000 }) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port: Number(port) || 22 });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      const err = new Error(`Connection timed out to ${host}:${port}`);
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);

    socket.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(socket);
    });

    socket.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    });
  });
}

function connectHttpProxy({ proxy, destHost, destPort, timeoutMs = 20000 }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const headers = {
      Host: `${destHost}:${destPort}`,
      'Proxy-Connection': 'Keep-Alive',
    };
    if (proxy.username) {
      const creds = Buffer.from(`${proxy.username}:${proxy.password || ''}`, 'utf8').toString('base64');
      headers['Proxy-Authorization'] = `Basic ${creds}`;
    }

    const req = http.request({
      host: proxy.host,
      port: Number(proxy.port) || 8080,
      method: 'CONNECT',
      path: `${destHost}:${destPort}`,
      headers,
      timeout: timeoutMs,
    });

    req.once('connect', (res, socket, head) => {
      if (settled) {
        socket.destroy();
        return;
      }
      if (res.statusCode === 407) {
        settled = true;
        socket.destroy();
        const err = new Error('Proxy authentication failed (HTTP 407)');
        err.code = 'PROXY_AUTH_FAILED';
        return reject(err);
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        settled = true;
        socket.destroy();
        return reject(new Error(`HTTP proxy CONNECT failed with status ${res.statusCode}`));
      }
      settled = true;
      if (head && head.length > 0) {
        socket.unshift(head);
      }
      resolve(socket);
    });

    req.once('timeout', () => {
      if (settled) return;
      settled = true;
      req.destroy();
      const err = new Error(`HTTP proxy timed out (${proxy.host}:${proxy.port})`);
      err.code = 'ETIMEDOUT';
      reject(err);
    });

    req.once('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });

    req.end();
  });
}

async function connectViaProxy({ proxy, host, port, timeoutMs = 20000 }) {
  if (!proxy || !proxy.type || proxy.type === 'none') {
    return connectDirect({ host, port, timeoutMs });
  }

  const type = String(proxy.type).toLowerCase();
  const destPort = Number(port) || 22;

  if (type === 'socks5' || type === 'socks4' || type === 'socks4a') {
    const socksType = type === 'socks5' ? 5 : 4;
    const options = {
      proxy: {
        host: proxy.host || '127.0.0.1',
        port: Number(proxy.port) || 1080,
        type: socksType,
      },
      command: 'connect',
      timeout: timeoutMs,
      destination: {
        host,
        port: destPort,
      },
    };
    if (proxy.username) {
      options.proxy.userId = proxy.username;
      if (type === 'socks5' && proxy.password) {
        options.proxy.password = proxy.password;
      }
    }
    try {
      const info = await SocksClient.createConnection(options);
      return info.socket;
    } catch (err) {
      if (/auth|407|unauthorized|rejected/i.test(String(err.message || ''))) {
        const wrapped = new Error(`SOCKS proxy authentication failed: ${err.message}`);
        wrapped.code = 'PROXY_AUTH_FAILED';
        throw wrapped;
      }
      throw err;
    }
  }

  if (type === 'http' || type === 'https') {
    return connectHttpProxy({ proxy, destHost: host, destPort, timeoutMs });
  }

  throw new Error(`Unsupported proxy type: ${proxy.type}`);
}

module.exports = {
  connectDirect,
  connectHttpProxy,
  connectViaProxy,
};
