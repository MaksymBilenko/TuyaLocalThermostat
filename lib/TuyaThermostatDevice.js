'use strict';

const EventEmitter = require('events');
const TuyAPI = require('tuyapi');

class TuyaThermostatDevice extends EventEmitter {
  constructor(config, log) {
    super();
    this.config = config;
    this.log = log;

    this.id = String(config.id);
    this.name = config.name || `Tuya Thermostat ${this.id.slice(-4)}`;
    this.key = String(config.localKey || config.key || '');
    this.ip = String(config.ip);
    const version = String(config.version || '3.5');
    this.version = ['3.1', '3.2', '3.3', '3.4', '3.5'].includes(version) ? version : '3.5';
    const pollSeconds = Number(config.pollInterval);
    this.pollInterval = (Number.isFinite(pollSeconds) && pollSeconds >= 5 ? pollSeconds : 15) * 1000;

    this.state = null;
    this.lastError = null;
    this._announced = false;
    this._stopped = false;
    this._timer = null;
    this._queue = Promise.resolve();
    this._client = null;
    this._createClient();
  }

  _createClient() {
    if (this._client) {
      try {
        this._client.removeAllListeners();
        this._client.disconnect();
      } catch {
        // ignore cleanup errors
      }
    }

    const client = new TuyAPI({
      id: this.id,
      key: this.key,
      ip: this.ip,
      version: this.version,
      issueGetOnConnect: false,
      issueRefreshOnConnect: false,
    });

    client.on('error', (error) => {
      this._handleError(error);
    });

    client.on('data', (data) => {
      this._handleData(data);
    });

    client.on('dp-refresh', (data) => {
      this._handleData(data);
    });

    client.on('disconnected', () => {
      if (!this._stopped && this.lastError) {
        this.log.debug(`[${this.name}] disconnected`);
      }
    });

    this._client = client;
  }

  _handleError(error) {
    const message = error && error.message ? error.message : String(error);
    if (message !== this.lastError) {
      this.lastError = message;
      this.log.warn(`[${this.name}] ${message}`);
    }
  }

  _handleData(data) {
    if (!data || !data.dps || typeof data.dps !== 'object') {
      return;
    }
    this._applyState(data.dps);
  }

  _applyState(partial) {
    const normalized = {};
    for (const [key, value] of Object.entries(partial)) {
      normalized[String(key)] = value;
    }

    let changed = !this.state;
    if (!changed) {
      for (const [key, value] of Object.entries(normalized)) {
        if (this.state[key] !== value) {
          changed = true;
          break;
        }
      }
    }

    this.state = { ...(this.state || {}), ...normalized };
    if (changed) {
      this.lastError = null;
      if (!this._announced) {
        this._announced = true;
        this.log.info(`[${this.name}] connected via local Tuya protocol (${this.ip})`);
      }
      this.emit('state', this.state);
    }
  }

  _enqueue(operation) {
    const next = this._queue.then(operation);
    this._queue = next.catch(() => undefined);
    return next;
  }

  async _ensureConnected() {
    if (this._client.isConnected()) {
      return;
    }
    await this._client.connect();
  }

  async refresh() {
    return this._enqueue(async () => {
      try {
        await this._ensureConnected();
        const response = await this._client.get({ schema: true });
        if (response && response.dps && typeof response.dps === 'object') {
          this._applyState(response.dps);
        } else if (response && typeof response === 'object' && typeof response['1'] !== 'undefined') {
          this._applyState(response);
        }
        return this.state;
      } catch (error) {
        this._handleError(error);
        try {
          this._client.disconnect();
        } catch {
          // ignore
        }
        throw error;
      }
    });
  }

  async setDps(dps) {
    const entries = Object.entries(dps);
    if (entries.length === 0) {
      return this.state;
    }

    return this._enqueue(async () => {
      try {
        await this._ensureConnected();
        if (entries.length === 1) {
          const [dp, value] = entries[0];
          await this._client.set({ dps: Number(dp), set: value });
        } else {
          const data = {};
          for (const [dp, value] of entries) {
            data[String(dp)] = value;
          }
          await this._client.set({ multiple: true, data });
        }
        this._applyState(dps);
        return this.state;
      } catch (error) {
        this._handleError(error);
        try {
          this._client.disconnect();
        } catch {
          // ignore
        }
        throw error;
      }
    });
  }

  start() {
    if (this._stopped) {
      this._stopped = false;
    }
    this._schedule(0);
  }

  _schedule(delayMs) {
    if (this._stopped) {
      return;
    }
    clearTimeout(this._timer);
    this._timer = setTimeout(async () => {
      try {
        await this.refresh();
      } catch {
        // error is already logged by refresh()
      }
      this._schedule(this.pollInterval);
    }, delayMs);
  }

  stop() {
    this._stopped = true;
    clearTimeout(this._timer);
    this._timer = null;
    try {
      this._client.removeAllListeners();
      this._client.disconnect();
    } catch {
      // ignore
    }
  }
}

module.exports = TuyaThermostatDevice;
