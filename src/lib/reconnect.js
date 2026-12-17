'use strict';

class ReconnectPolicy {
  constructor(options = {}) {
    this.baseDelayMs = Number(options.baseDelayMs) || 1000;
    this.maxDelayMs = Number(options.maxDelayMs) || 30000;
    this.maxAttempts = Number(options.maxAttempts) || 5;
    this._attempts = 0;
    this._cancelled = false;
  }

  reset() {
    this._attempts = 0;
    this._cancelled = false;
  }

  cancel() {
    this._cancelled = true;
  }

  isCancelled() {
    return this._cancelled;
  }

  nextDelay() {
    if (this._cancelled || this._attempts >= this.maxAttempts) {
      return null;
    }
    const delay = Math.min(this.maxDelayMs, this.baseDelayMs * Math.pow(2, this._attempts));
    this._attempts++;
    return { attempt: this._attempts, maxAttempts: this.maxAttempts, delayMs: delay };
  }
}

module.exports = {
  ReconnectPolicy,
};
