// -----------------------------------------------------------------------------
// The Gladys devices of a KMtronic board, and their states.
//
// - One device per relay: its switch (switch/binary, writable, read back
//   from status.xml after every command). "On" means the load is powered:
//   the coil energised (COM-NO closed), or released for a relay listed as
//   wired on NC in the configuration (Home Assistant's "reverse" option).
// - One device per DS18B20 probe of a LAN temperature monitor: its
//   temperature (temperature-sensor/decimal, °C).
//
// External ids (forever):
// - a relay: `kmtronic-relay:board<slot>-<relay>`. status.xml gives no serial
//   nor MAC address, and the IP address may change: the slot of the
//   configuration (1 to 3) names the board. Keep each board in its slot.
// - a probe: `kmtronic-sensor:<1-Wire id>`, the unique id of the probe
//   itself (it follows the probe if it moves to another board).
// Feature keys (forever): FEATURES below.
//
// Published with should_poll: false: the container reads the boards on its
// own timer (src/app.js), at the interval chosen in the configuration.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { DEVICE_NAMES, FEATURE_NAMES, pick } from './i18n.js';
import { TEMPERATURE_RANGE } from './kmtronic/parse.js';
import { isInverted } from './config.js';

export const RELAY_TYPE = 'kmtronic-relay';
export const SENSOR_TYPE = 'kmtronic-sensor';

export const FEATURES = Object.freeze({ state: 'state', temperature: 'temperature' });

export const boardPlatformId = (slot) => `board${slot}`;
export const relayIds = (gladys, slot, relay) =>
  gladys.externalIds(RELAY_TYPE, `${boardPlatformId(slot)}-${relay}`);
export const sensorIds = (gladys, sensorId) => gladys.externalIds(SENSOR_TYPE, sensorId);

/**
 * What a device external id names: `{ kind: 'relay', slot, relay }` or
 * `{ kind: 'sensor', sensorId }`; null when not ours.
 */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') return null;
  const relayPrefix = gladys.externalIds(RELAY_TYPE, '').device;
  const sensorPrefix = gladys.externalIds(SENSOR_TYPE, '').device;
  if (externalId.startsWith(relayPrefix)) {
    const match = externalId.slice(relayPrefix.length).match(/^board(\d)-(\d{1,2})$/);
    return match ? { kind: 'relay', slot: Number(match[1]), relay: Number(match[2]) } : null;
  }
  if (externalId.startsWith(sensorPrefix)) {
    const match = externalId.slice(sensorPrefix.length).match(/^([0-9a-f]{16})$/);
    return match ? { kind: 'sensor', sensorId: match[1] } : null;
  }
  return null;
}

/** The name of a board in device names and messages: "KMtronic", "KMtronic 2"... */
export const boardName = (slot) => (slot === 1 ? 'KMtronic' : `KMtronic ${slot}`);

export const relayName = (slot, relay, language) =>
  pick(DEVICE_NAMES.relay(boardName(slot), relay), language);

export const sensorName = (slot, sensor, language) =>
  sensor.name || pick(DEVICE_NAMES.sensor(boardName(slot), sensor.id.slice(-4)), language);

/** The logical state of a relay: on when the load is powered. */
export const relayOn = (board, relay) =>
  isInverted(board, relay.id) ? !relay.energised : relay.energised;

/**
 * The devices of a board, ready for publishDiscoveredDevices.
 * @param {object} gladys
 * @param {object} board the normalized configuration of the board
 * @param {object} status parsed (src/kmtronic/parse.js)
 * @param {string} language feature names language
 */
export function buildDevices(gladys, board, status, language) {
  const devices = [];
  for (const relay of status.relays) {
    const ids = relayIds(gladys, board.slot, relay.id);
    devices.push({
      name: relayName(board.slot, relay.id, language).slice(0, 255),
      external_id: ids.device,
      model: 'KMtronic LAN relay',
      should_poll: false,
      params: [
        { name: 'Relay', value: String(relay.id) },
        { name: 'Wiring', value: isInverted(board, relay.id) ? 'NC' : 'NO' },
      ],
      features: [
        {
          name: pick(FEATURE_NAMES.state, language),
          external_id: ids.feature(FEATURES.state),
          category: C.SWITCH,
          type: T.SWITCH.BINARY,
          min: 0,
          max: 1,
          read_only: false,
          has_feedback: true,
          keep_history: true,
        },
      ],
    });
  }
  for (const sensor of status.sensors) {
    const ids = sensorIds(gladys, sensor.id);
    devices.push({
      name: sensorName(board.slot, sensor, language).slice(0, 255),
      external_id: ids.device,
      model: 'KMtronic DS18B20',
      should_poll: false,
      params: [{ name: '1-Wire id', value: sensor.id }],
      features: [
        {
          name: pick(FEATURE_NAMES.temperature, language),
          external_id: ids.feature(FEATURES.temperature),
          category: C.TEMPERATURE_SENSOR,
          type: T.SENSOR.DECIMAL,
          unit: U.CELSIUS,
          min: TEMPERATURE_RANGE.min,
          max: TEMPERATURE_RANGE.max,
          read_only: true,
          has_feedback: false,
          keep_history: true,
        },
      ],
    });
  }
  return devices;
}

/**
 * The states of a board, as `{ device_feature_external_id, state, measure }`:
 * `measure` marks the temperatures (src/app.js publishes them at most once a
 * minute), the relays go out at once.
 */
export function buildStates(gladys, board, status) {
  const states = [];
  for (const relay of status.relays) {
    states.push({
      device_feature_external_id: relayIds(gladys, board.slot, relay.id).feature(FEATURES.state),
      state: relayOn(board, relay) ? 1 : 0,
      measure: false,
    });
  }
  for (const sensor of status.sensors) {
    if (sensor.temperature !== null) {
      states.push({
        device_feature_external_id: sensorIds(gladys, sensor.id).feature(FEATURES.temperature),
        state: Number(sensor.temperature.toFixed(1)),
        measure: true,
      });
    }
  }
  return states;
}
