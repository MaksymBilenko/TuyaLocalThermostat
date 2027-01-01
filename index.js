'use strict';

const TuyaLocalThermostatPlatform = require('./lib/TuyaLocalThermostatPlatform');

module.exports = function (api) {
  api.registerPlatform('TuyaLocalThermostat', TuyaLocalThermostatPlatform);
};
