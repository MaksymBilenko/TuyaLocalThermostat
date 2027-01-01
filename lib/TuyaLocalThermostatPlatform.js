'use strict';

const TuyaThermostatDevice = require('./TuyaThermostatDevice');
const TuyaThermostatAccessory = require('./TuyaThermostatAccessory');

class TuyaLocalThermostatPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config || {};
    this.api = api;

    this.cachedAccessories = [];
    this.devices = new Map();
    this.accessories = new Map();

    if (!api) {
      return;
    }

    this.api.on('didFinishLaunching', () => this._discoverDevices());
    this.api.on('shutdown', () => this._shutdown());
  }

  configureAccessory(accessory) {
    this.cachedAccessories.push(accessory);
  }

  _discoverDevices() {
    const { uuid, Categories } = this.api.hap;
    const configured = Array.isArray(this.config.devices) ? this.config.devices : [];
    const validConfigs = [];
    const seenIds = new Set();

    for (const rawConfig of configured) {
      if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)
        || !rawConfig.id || !rawConfig.ip || !(rawConfig.localKey || rawConfig.key)) {
        this.log.error('Each device needs id, localKey and ip: %s', JSON.stringify({ id: rawConfig?.id, ip: rawConfig?.ip }));
        continue;
      }

      const key = String(rawConfig.localKey || rawConfig.key || '');
      if (key.length !== 16) {
        this.log.error('Skipping device %s: localKey must be 16 characters', String(rawConfig.id));
        continue;
      }

      const id = String(rawConfig.id);
      if (seenIds.has(id)) {
        this.log.warn('Skipping duplicate device id %s', id);
        continue;
      }
      seenIds.add(id);
      validConfigs.push(rawConfig);
    }

    if (validConfigs.length === 0) {
      this.log.warn('No Tuya thermostats configured');
    }

    const validUuids = new Set();

    for (const deviceConfig of validConfigs) {
      const id = String(deviceConfig.id);
      // Preserve the accessory UUID used by the legacy Tuya platform so the
      // existing HomeKit accessory (and its scenes/automations) survives migration.
      const deviceUuid = uuid.generate(id);
      validUuids.add(deviceUuid);

      let accessory = this.cachedAccessories.find((item) => item.UUID === deviceUuid);
      let isNew = false;

      if (!accessory) {
        const name = deviceConfig.name || `Tuya Thermostat ${id.slice(-4)}`;
        accessory = new this.api.platformAccessory(name, deviceUuid, Categories.THERMOSTAT);
        accessory.context.tuyaLocalThermostat = true;
        accessory.context.tuyaDeviceId = id;
        isNew = true;
      } else {
        accessory.context.tuyaLocalThermostat = true;
        accessory.context.tuyaDeviceId = id;
        accessory.displayName = deviceConfig.name || accessory.displayName;
      }

      let device;
      try {
        device = new TuyaThermostatDevice(deviceConfig, this.log);
        const handler = new TuyaThermostatAccessory(
          this.api,
          accessory,
          device,
          deviceConfig,
          this.log,
        );
        this.devices.set(id, device);
        this.accessories.set(id, handler);
      } catch (error) {
        if (device) {
          device.stop();
        }
        this.log.error(`[${deviceConfig.name || id}] failed to configure thermostat: ${error.message}`);
        continue;
      }

      if (isNew) {
        this.api.registerPlatformAccessories(
          'homebridge-tuya-local-thermostat',
          'TuyaLocalThermostat',
          [accessory],
        );
        this.log.info(`Added thermostat "${device.name}" (${device.ip})`);
      } else {
        this.api.updatePlatformAccessories([accessory]);
        this.log.info(`Updated thermostat "${device.name}" (${device.ip})`);
      }

      device.start();
    }

    const stale = this.cachedAccessories.filter((accessory) => (
      accessory.context?.tuyaLocalThermostat && !validUuids.has(accessory.UUID)
    ));

    if (stale.length > 0) {
      this.api.unregisterPlatformAccessories(
        'homebridge-tuya-local-thermostat',
        'TuyaLocalThermostat',
        stale,
      );
      this.log.info(`Removed ${stale.length} stale thermostat accessory(ies)`);
    }
  }

  _shutdown() {
    for (const device of this.devices.values()) {
      device.stop();
    }
    this.devices.clear();
    this.accessories.clear();
  }
}

module.exports = TuyaLocalThermostatPlatform;
