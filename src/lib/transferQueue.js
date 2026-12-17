'use strict';

const { EventEmitter } = require('events');
const crypto = require('crypto');

class TransferQueue extends EventEmitter {
  constructor(options = {}) {
    super();
    this.concurrency = Math.max(1, Number(options.concurrency) || 2);
    this._pending = [];
    this._running = new Map();
    this._history = new Map();
  }

  enqueue({ type, label, remotePath, localPath, size = 0, runner }) {
    const item = {
      id: crypto.randomBytes(6).toString('hex'),
      type,
      label: label || remotePath || localPath || 'transfer',
      remotePath,
      localPath,
      size,
      transferred: 0,
      status: 'queued',
      error: null,
      runner,
      createdAt: Date.now(),
    };
    this._history.set(item.id, item);
    this._pending.push(item);
    this._emitUpdate();
    this._pump();
    return this.snapshot(item.id);
  }

  _pump() {
    while (this._running.size < this.concurrency && this._pending.length > 0) {
      const item = this._pending.shift();
      if (!item || item.status === 'cancelled') continue;
      this._startItem(item);
    }
  }

  _startItem(item) {
    item.status = 'running';
    this._running.set(item.id, item);
    this._emitUpdate();

    const ctx = {
      onProgress: (transferred, total) => {
        item.transferred = transferred;
        if (total !== undefined) item.size = total;
        this._emitUpdate();
      },
      isCancelled: () => item.status === 'cancelled',
    };

    Promise.resolve()
      .then(() => item.runner(ctx))
      .then(() => {
        if (item.status === 'cancelled') return;
        item.status = 'done';
        if (item.size > 0) item.transferred = item.size;
      })
      .catch((err) => {
        if (item.status === 'cancelled') return;
        item.status = 'error';
        item.error = err ? err.message : String(err);
      })
      .finally(() => {
        this._running.delete(item.id);
        this._emitUpdate();
        this._pump();
      });
  }

  cancel(id) {
    const item = this._history.get(id);
    if (!item) return false;
    item.status = 'cancelled';
    this._pending = this._pending.filter((p) => p.id !== id);
    this._emitUpdate();
    return true;
  }

  retry(id) {
    const item = this._history.get(id);
    if (!item || (item.status !== 'error' && item.status !== 'cancelled')) return null;
    item.status = 'queued';
    item.error = null;
    item.transferred = 0;
    this._pending.push(item);
    this._emitUpdate();
    this._pump();
    return this.snapshot(id);
  }

  list() {
    return Array.from(this._history.values()).map((item) => this.snapshot(item.id));
  }

  snapshot(id) {
    const item = this._history.get(id);
    if (!item) return null;
    return {
      id: item.id,
      type: item.type,
      label: item.label,
      remotePath: item.remotePath,
      localPath: item.localPath,
      size: item.size,
      transferred: item.transferred,
      status: item.status,
      error: item.error,
    };
  }

  _emitUpdate() {
    this.emit('updated', this.list());
  }
}

module.exports = {
  TransferQueue,
};
