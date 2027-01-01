'use strict';

class TuyaThermostatAccessory {
  constructor(api, accessory, device, config, log) {
    this.api = api;
    this.accessory = accessory;
    this.device = device;
    this.config = config;
    this.log = log;

    this.minTemp = this._numberOrDefault(config.minTemp, 5);
    this.maxTemp = this._numberOrDefault(config.maxTemp, 35);
    if (this.minTemp >= this.maxTemp) {
      this.minTemp = 5;
      this.maxTemp = 35;
    }
    this.scheduleMode = config.scheduleMode !== false;

    const { Service, Characteristic } = this.api.hap;
    this.Service = Service;
    this.Characteristic = Characteristic;

    this._configureInformationService();
    this._configureThermostatService();

    this.device.on('state', (state) => this._updateValues(state));
    this.device.on('state', (state) => this.log.debug(`[${this.device.name}] state ${JSON.stringify(state)}`));
  }

  _numberOrDefault(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  _noResponse() {
    if (this.api.hap.HapStatusError && this.api.hap.HAPStatus) {
      return new this.api.hap.HapStatusError(this.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
    return new Error('No response from thermostat');
  }

  _configureInformationService() {
    const { Service, Characteristic } = this;
    const info = this.accessory.getService(Service.AccessoryInformation)
      || this.accessory.addService(Service.AccessoryInformation);

    info.setCharacteristic(Characteristic.Manufacturer, 'Tuya');
    info.setCharacteristic(Characteristic.Model, 'Floor heating thermostat (local)');
    info.setCharacteristic(Characteristic.SerialNumber, this.device.id);
    info.setCharacteristic(Characteristic.Name, this.config.name || this.device.name);
  }

  _configureThermostatService() {
    const { Service, Characteristic } = this;
    const name = this.config.name || this.device.name;
    const service = this.accessory.getService(Service.Thermostat)
      || this.accessory.addService(Service.Thermostat, name);

    this.service = service;
    service.setCharacteristic(Characteristic.Name, name);

    const currentTemp = service.getCharacteristic(Characteristic.CurrentTemperature);
    currentTemp.setProps({ minValue: -50, maxValue: 100, minStep: 0.1 });
    currentTemp.onGet(async () => {
      const state = await this._stateOrThrow();
      return this._temperature(state['24']);
    });

    const targetTemp = service.getCharacteristic(Characteristic.TargetTemperature);
    targetTemp.setProps({
      minValue: this.minTemp,
      maxValue: this.maxTemp,
      minStep: 0.5,
    });
    targetTemp.onGet(async () => {
      const state = await this._stateOrThrow();
      return this._clamp(this._temperature(state['16']), this.minTemp, this.maxTemp);
    });
    targetTemp.onSet(async (value) => {
      const target = this._clamp(Math.round(Number(value) * 2) / 2, this.minTemp, this.maxTemp);
      await this.device.setDps({ 16: Math.round(target * 10) });
    });

    const targetState = service.getCharacteristic(Characteristic.TargetHeatingCoolingState);
    const { OFF, HEAT, AUTO } = Characteristic.TargetHeatingCoolingState;
    targetState.setProps({
      validValues: this.scheduleMode ? [OFF, HEAT, AUTO] : [OFF, HEAT],
    });
    targetState.onGet(async () => {
      const state = await this._stateOrThrow();
      return this._targetState(state);
    });
    targetState.onSet(async (value) => {
      const state = await this._stateOrThrow();
      if (value === OFF) {
        await this.device.setDps({ 1: false });
        return;
      }

      if (value === HEAT) {
        const dps = {};
        if (state['1'] !== true) {
          dps[1] = true;
        }
        if (this.scheduleMode && state['2'] === 'auto') {
          dps[2] = 'manual';
        }
        if (Object.keys(dps).length > 0) {
          await this.device.setDps(dps);
        }
        return;
      }

      if (value === AUTO && this.scheduleMode) {
        const dps = {};
        if (state['1'] !== true) {
          dps[1] = true;
        }
        if (state['2'] !== 'auto') {
          dps[2] = 'auto';
        }
        if (Object.keys(dps).length > 0) {
          await this.device.setDps(dps);
        }
      }
    });

    const currentState = service.getCharacteristic(Characteristic.CurrentHeatingCoolingState);
    currentState.onGet(async () => {
      const state = await this._stateOrThrow();
      if (state['1'] !== true) {
        return Characteristic.CurrentHeatingCoolingState.OFF;
      }
      return state['36'] === 'open'
        ? Characteristic.CurrentHeatingCoolingState.HEAT
        : Characteristic.CurrentHeatingCoolingState.OFF;
    });

    service.getCharacteristic(Characteristic.TemperatureDisplayUnits)
      .updateValue(Characteristic.TemperatureDisplayUnits.CELSIUS);
  }

  async _stateOrThrow() {
    if (!this.device.state) {
      try {
        await this.device.refresh();
      } catch {
        throw this._noResponse();
      }
    }
    if (!this.device.state) {
      throw this._noResponse();
    }
    return this.device.state;
  }

  _temperature(raw) {
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      throw this._noResponse();
    }
    return value / 10;
  }

  _clamp(value, min, max) {
    if (!Number.isFinite(value)) {
      return min;
    }
    return Math.min(max, Math.max(min, value));
  }

  _targetState(state) {
    const { OFF, HEAT, AUTO } = this.Characteristic.TargetHeatingCoolingState;
    if (state['1'] !== true) {
      return OFF;
    }
    if (this.scheduleMode && state['2'] === 'auto') {
      return AUTO;
    }
    return HEAT;
  }

  _currentState(state) {
    const { OFF, HEAT } = this.Characteristic.CurrentHeatingCoolingState;
    if (state['1'] !== true) {
      return OFF;
    }
    return state['36'] === 'open' ? HEAT : OFF;
  }

  _updateValues(state) {
    state = state || this.device.state;
    if (!state) {
      return;
    }

    const { Characteristic } = this;
    if (typeof state['24'] === 'number') {
      this.service.updateCharacteristic(Characteristic.CurrentTemperature, state['24'] / 10);
    }
    if (typeof state['16'] === 'number') {
      this.service.updateCharacteristic(
        Characteristic.TargetTemperature,
        this._clamp(state['16'] / 10, this.minTemp, this.maxTemp),
      );
    }
    this.service.updateCharacteristic(Characteristic.TargetHeatingCoolingState, this._targetState(state));
    this.service.updateCharacteristic(Characteristic.CurrentHeatingCoolingState, this._currentState(state));
  }
}

module.exports = TuyaThermostatAccessory;
