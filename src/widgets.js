// -----------------------------------------------------------------------------
// The "KMtronic relays" dashboard widget: one board (chosen in its settings
// through any of its devices, the first board otherwise), its relays on or
// off, the temperatures of its probes, and a button that opens a form to
// switch a relay on, off, or on for a few seconds (Gladys 5.2+).
//
// A widget never costs a request to the board: the content is built from the
// last cycle. Budget of the core: 8 components; this content uses at most
// 4 tiles, 1 status list and 1 button. The temperatures and the button can be
// hidden (widget settings).
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { FEATURES, relayOn, sensorIds } from './devices.js';
import { PULSE_RANGE_S } from './config.js';
import {
  COMMAND_TEXT,
  STATE_TEXT,
  WIDGET_MESSAGES,
  WIDGET_TEXT,
  formatNumber,
  localize,
  pick,
} from './i18n.js';

export const WIDGET_KEY = 'relays';
export const CONTROL_ACTION = 'control';
export const WIDGET_TTL_SECONDS = 30;
export const WIDGET_SETTINGS_DEFAULTS = { show_temperatures: true, show_control: true };
const MAX_ROWS = 10;
const MAX_TILES = 4;

const setting = (settings, key) =>
  typeof settings?.[key] === 'boolean' ? settings[key] : WIDGET_SETTINGS_DEFAULTS[key];

const message = (text, language) => ({
  ttl_seconds: WIDGET_TTL_SECONDS,
  components: [{ type: 'text', variant: 'body', text: pick(text, language) }],
});

/**
 * @param {object} input
 * @param {object} input.gladys
 * @param {object|null} input.record the board shown (src/app.js)
 * @param {boolean} input.configured
 * @param {{ features: Set<string> }} input.created
 * @param {(relay: number) => string} input.relayName name in Gladys, else the proposed one
 * @param {(sensor: object) => string} input.sensorName
 * @param {string} input.boardName
 * @param {object} [input.settings]
 * @param {string} input.language
 */
export function buildWidgetContent({
  gladys,
  record,
  configured,
  created,
  relayName,
  sensorName,
  boardName,
  settings,
  language,
}) {
  if (!configured || !record) {
    return message(WIDGET_MESSAGES.notConfigured, language);
  }
  if (!record.status) {
    return message(WIDGET_MESSAGES.noData, language);
  }
  const { status, board } = record;
  const components = [];

  if (setting(settings, 'show_temperatures') && !record.error) {
    for (const sensor of status.sensors.slice(0, MAX_TILES)) {
      const featureId = sensorIds(gladys, sensor.id).feature(FEATURES.temperature);
      const label = sensorName(sensor).slice(0, 24);
      if (created.features.has(featureId)) {
        components.push({ type: 'value', label, icon: 'thermometer', device_feature: featureId });
      } else if (sensor.temperature !== null) {
        components.push({
          type: 'value',
          label,
          icon: 'thermometer',
          value: formatNumber(sensor.temperature, 1, language),
          unit: '°C',
        });
      }
    }
  }

  const items = [];
  if (record.error) {
    items.push({
      label: boardName.slice(0, 40),
      value: pick(WIDGET_TEXT.unreachable, language),
      icon: 'alert-triangle',
      color: WIDGET_COLORS.DANGER,
    });
  }
  for (const relay of status.relays.slice(0, MAX_ROWS - items.length)) {
    const on = relayOn(board, relay);
    items.push({
      label: relayName(relay.id).slice(0, 40),
      value: pick(on ? STATE_TEXT.on : STATE_TEXT.off, language),
      icon: 'power',
      color: !record.error && on ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    });
  }
  if (items.length > 0) {
    components.push({ type: 'status', items });
  }

  if (setting(settings, 'show_control') && !record.error && status.relays.length > 0) {
    components.push({
      type: 'button',
      label: pick(WIDGET_TEXT.control, language),
      icon: 'power',
      action: {
        key: CONTROL_ACTION,
        params: { board: board.slot },
        fields: [
          {
            key: 'relay',
            type: 'select',
            required: true,
            label: WIDGET_TEXT.relay,
            default: String(status.relays[0].id),
            options: status.relays.map((relay) => ({
              value: String(relay.id),
              label: localize(() => relayName(relay.id).slice(0, 60)),
            })),
          },
          {
            key: 'command',
            type: 'select',
            required: true,
            label: WIDGET_TEXT.command,
            default: 'on',
            options: ['on', 'off', 'pulse'].map((command) => ({
              value: command,
              label: COMMAND_TEXT[command],
            })),
          },
          {
            key: 'duration',
            type: 'number',
            required: false,
            label: WIDGET_TEXT.duration,
            min: PULSE_RANGE_S.min,
            max: PULSE_RANGE_S.max,
            default: PULSE_RANGE_S.default,
          },
        ],
      },
    });
  }
  return { ttl_seconds: WIDGET_TTL_SECONDS, components };
}
