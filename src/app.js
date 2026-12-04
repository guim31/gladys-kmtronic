// -----------------------------------------------------------------------------
// The integration, wired to a Gladys client (the SDK's GladysIntegration, or
// its fake Gladys in the tests).
//
// Life of the integration:
// 1. On connection and on every configuration change, each configured board
//    is read (GET /status.xml) and its devices are published to the
//    Discovery tab.
// 2. Every refresh interval (2 to 60 s), the container's own timer reads
//    every board again: the relays that changed are published at once, the
//    temperatures at most once a minute, only for the devices the user
//    added. Gladys never polls these devices (should_poll: false); onPoll is
//    only a fallback.
// 3. A board that stops answering, or answers again, fires a scene event.
// 4. Commands (the switch, the "pulse" scene action, the widget): the relay
//    is switched (GET /FFxxyy), then status.xml is read again: a command the
//    board did not apply is reported as failed. A pulse switches the relay
//    on, and off again after its length; another command on the same relay
//    cancels the pending "off". A pulse still running when the integration
//    stops is ended at once.
//
// Logs: info for the life cycle only (start, board found, lost and back, one
// line per user command); a normal cycle writes debug lines only.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { DEFAULT_CONFIG, PULSE_RANGE_S, isInverted, normalizeConfig } from './config.js';
import { createClient, httpRequest } from './kmtronic/client.js';
import {
  FEATURES,
  boardName,
  buildDevices,
  buildStates,
  parseDeviceId,
  relayIds,
  relayName,
  sensorIds,
  sensorName,
} from './devices.js';
import { createIssueLog } from './issues.js';
import { MESSAGES, errorOf, localize, pick } from './i18n.js';
import { WIDGET_KEY, buildWidgetContent, CONTROL_ACTION } from './widgets.js';

export const ACTIONS = { testConnection: 'test_connection' };
export const SCENE_ACTIONS = { pulseRelay: 'pulse_relay' };
export const SCENE_TRIGGERS = {
  unreachable: 'kmtronic_unreachable',
  reachable: 'kmtronic_reachable_again',
};
export const WIDGETS = [WIDGET_KEY];

// Command keys (widget form): permanent once published.
export const COMMANDS = Object.freeze({ ON: 'on', OFF: 'off', PULSE: 'pulse' });

export const TIMINGS = {
  // The temperatures go out at most this often.
  measuresEveryMs: 60 * 1000,
  // An unchanged value is published again after this long (Gladys shows
  // "no recent value" past 48 hours).
  heartbeatMs: 6 * 60 * 60 * 1000,
  // The end of a pulse that failed (board unreachable) is tried again,
  // 5 s later, then twice as late each time, every minute at most, until
  // it works or another command on the relay replaces it.
  pulseRetryMs: 5000,
  pulseRetryMaxMs: 60 * 1000,
  // A command not yet shown by status.xml is read again this often.
  confirmRetries: 2,
  confirmRetryMs: 300,
};

/**
 * A failed action: Gladys shows the thrown message in red, the returned one
 * in green. The message is the multi-language object.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

const signature = (board) =>
  JSON.stringify([
    board.baseUrl,
    board.username,
    board.password,
    board.inverted === 'all' ? 'all' : [...board.inverted].sort(),
  ]);

/** A whole number of seconds within the pulse bounds, else null. */
export function pulseSeconds(value) {
  const seconds = typeof value === 'string' ? Number(value.trim()) : value;
  return Number.isInteger(seconds) && seconds >= PULSE_RANGE_S.min && seconds <= PULSE_RANGE_S.max
    ? seconds
    : null;
}

/**
 * @param {object} options
 * @param {object} options.gladys GladysIntegration or the SDK's fake Gladys
 * @param {Function} [options.transport] HTTP request (node:http by default)
 * @param {object} [options.logger]
 * @param {() => number} [options.now]
 * @param {boolean} [options.timers] run the refresh timer (tests drive cycles by hand)
 * @param {{ set: Function, clear: Function }} [options.pulseTimer] timers of the pulses
 * @param {number} [options.gapMs] pause between two requests to a board
 * @param {(ms: number) => Promise<void>} [options.sleep] the wait between two read-backs
 * @param {object} [options.timings] TIMINGS overrides
 */
export function createApp({
  gladys,
  transport = httpRequest,
  logger = createLogger({ name: 'kmtronic' }),
  now = () => Date.now(),
  timers = true,
  pulseTimer = { set: setTimeout, clear: clearTimeout },
  gapMs = 100,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  timings: timingOverrides,
}) {
  const timings = { ...TIMINGS, ...timingOverrides };
  const issues = createIssueLog(logger);
  let config = normalizeConfig(DEFAULT_CONFIG);
  /** @type {Map<number, object>} by slot */
  const records = new Map();
  let timer = null;
  let stopped = false;
  let running = null;
  let lastCycleAt = -Infinity;
  let discoveredKey = null;
  let connectionKey = null;
  const transports = new Map();
  /** Pending pulse ends, by relay device external id. */
  const pulses = new Map();
  /** Commands under way (stop() waits for them). */
  const inflight = new Set();

  // --- Records ---------------------------------------------------------------------

  function newRecord(board) {
    return {
      board,
      signature: signature(board),
      client: createClient({
        baseUrl: board.baseUrl,
        username: board.username,
        password: board.password,
        request: transport,
        gapMs,
      }),
      status: null,
      error: null,
      reachable: null, // null: not known yet
      measuresAt: -Infinity,
      // Bumped around every command: a read sent before a command and
      // answered after it carries the old state, and is dropped.
      commandSeq: 0,
      dropped: false,
    };
  }

  const sortedRecords = () => [...records.values()].sort((a, b) => a.board.slot - b.board.slot);

  /** A board in the logs: never its account. */
  const label = (record) => `Board ${record.board.slot} (${record.board.baseUrl})`;

  const nameOf = (record) => boardName(record.board.slot);

  /** Our devices the user added to Gladys, and their feature ids. */
  function created() {
    const devices = new Map();
    const features = new Set();
    for (const device of gladys.devices ?? []) {
      if (parseDeviceId(gladys, device.external_id)) {
        devices.set(device.external_id, device);
        for (const feature of device.features ?? []) {
          features.add(feature.external_id);
        }
      }
    }
    return { devices, features };
  }

  const gladysName = (externalId) =>
    (gladys.devices ?? []).find((device) => device.external_id === externalId)?.name || null;

  /** The name of a relay: given in Gladys, else the one it was proposed with. */
  const relayDisplayName = (slot, relay, language = config.language) =>
    gladysName(relayIds(gladys, slot, relay).device) || relayName(slot, relay, language);

  const sensorDisplayName = (slot, sensor, language = config.language) =>
    gladysName(sensorIds(gladys, sensor.id).device) || sensorName(slot, sensor, language);

  /** The board of a device: a relay by its slot, a probe by the board that reports it. */
  function recordOfDevice(externalId) {
    const target = parseDeviceId(gladys, externalId);
    if (!target) return null;
    if (target.kind === 'relay') return records.get(target.slot) ?? null;
    return (
      sortedRecords().find((record) =>
        record.status?.sensors.some((sensor) => sensor.id === target.sensorId),
      ) ?? null
    );
  }

  // --- Reading ----------------------------------------------------------------------

  async function fire(key, data) {
    try {
      await gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Scene event ${key} refused by Gladys (${err.message})`);
    }
  }

  async function applyStatus(record, status) {
    const firstRead = record.status === null;
    record.status = status;
    record.error = null;
    issues.ok(`board ${record.board.slot}`, `${label(record)} answers again`);
    if (firstRead) {
      logger.info(
        `${label(record)}: ${status.relays.length} relay(s)` +
          `${status.sensors.length ? `, ${status.sensors.length} temperature probe(s)` : ''}`,
      );
    }
    if (record.reachable === false) {
      await fire(SCENE_TRIGGERS.reachable, { board: nameOf(record) });
    }
    record.reachable = true;
  }

  /** Read one board. @returns {Promise<boolean>} whether it answered */
  async function read(record) {
    const seq = record.commandSeq;
    try {
      const status = await record.client.read();
      if (record.dropped) return false;
      if (record.commandSeq !== seq) {
        logger.debug(`${label(record)}: reading older than a command, dropped`);
        return record.error === null;
      }
      await applyStatus(record, status);
      return true;
    } catch (err) {
      if (record.dropped) return false;
      if (record.commandSeq !== seq) return record.error === null;
      if (!err.kind) throw err;
      record.error = { kind: err.kind, message: err.message };
      issues.fail(`board ${record.board.slot}`, `${label(record)}: ${err.message}`);
      if (record.reachable === true) {
        await fire(SCENE_TRIGGERS.unreachable, { board: nameOf(record) });
      }
      record.reachable = false;
      return false;
    }
  }

  // --- Publishing -------------------------------------------------------------------

  async function publishDevices({ force = false } = {}) {
    const devices = sortedRecords()
      .filter((record) => record.status)
      .flatMap((record) => buildDevices(gladys, record.board, record.status, config.language));
    // The same probe reported by two boards would be two devices with one id.
    const unique = [...new Map(devices.map((device) => [device.external_id, device])).values()];
    const key = JSON.stringify(unique);
    if (!force && key === discoveredKey) return;
    try {
      await gladys.publishDiscoveredDevices(unique);
      discoveredKey = key;
      issues.ok('publish', 'Devices accepted by Gladys again');
    } catch (err) {
      issues.fail('publish', `Gladys refused the devices (${err.message})`);
    }
  }

  /** The states of a board, for the devices the user added. */
  async function publishStates(record, { force = false, stale = false } = {}) {
    // `stale`: the last known states even when the last read failed (the
    // dashboard toggle must go back to the real position).
    if (!record.status || (record.error && !stale)) return;
    const { features } = created();
    const measuresDue = force || now() - record.measuresAt >= timings.measuresEveryMs;
    const states = buildStates(gladys, record.board, record.status)
      .filter((state) => features.has(state.device_feature_external_id))
      .filter((state) => measuresDue || !state.measure)
      .map(({ device_feature_external_id, state }) => ({ device_feature_external_id, state }));
    if (states.length === 0) return;
    try {
      const { count } = await gladys.publishChangedStates(states, {
        heartbeat: timings.heartbeatMs,
      });
      if (measuresDue) record.measuresAt = now();
      issues.ok('states', 'States accepted by Gladys again');
      logger.debug(`${label(record)}: ${count} state(s) published out of ${states.length}`);
    } catch (err) {
      issues.fail('states', `States not published (${err.message})`);
    }
  }

  /** The badge of the added devices: local, or unreachable with their board. */
  async function publishTransports() {
    const { devices } = created();
    const entries = [];
    for (const externalId of devices.keys()) {
      const record = recordOfDevice(externalId);
      if (!record || record.reachable === null) continue;
      const transport = record.error ? DEVICE_TRANSPORTS.UNREACHABLE : DEVICE_TRANSPORTS.LOCAL;
      if (transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    if (entries.length === 0) return;
    try {
      await gladys.publishTransports(entries);
      for (const entry of entries) transports.set(entry.external_id, entry.transport);
    } catch (err) {
      logger.debug(`Transport badges not sent (${err.message})`);
    }
  }

  /** The status under the integration name: connected while one board answers. */
  function connectionStatus() {
    const { boards, invalidSlots, invalidInverted } = config;
    const configErrors = [
      ...(invalidSlots.length ? [MESSAGES.invalidHost] : []),
      ...(invalidInverted.length ? [MESSAGES.invalidInverted] : []),
    ];
    if (boards.length === 0) {
      return { connected: false, message: configErrors[0] ?? MESSAGES.notConfigured };
    }
    const failing = sortedRecords().filter((record) => record.error);
    if (failing.length === 0 && configErrors.length === 0) {
      return { connected: true };
    }
    const message = localize((language) =>
      [
        ...failing.map((record) => pick(errorOf(nameOf(record), record.error.kind), language)),
        ...configErrors.map((text) => pick(text, language)),
      ]
        .join(' · ')
        .slice(0, 300),
    );
    return { connected: failing.length < records.size, message };
  }

  async function publishConnectionStatus() {
    const status = connectionStatus();
    const key = JSON.stringify(status);
    if (key === connectionKey) return;
    try {
      await gladys.setConnectionStatus(status.connected, status.message);
      connectionKey = key;
    } catch (err) {
      logger.debug(`Connection status not sent (${err.message})`);
    }
  }

  function nudgeWidget() {
    try {
      gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget nudge not sent (${err.message})`);
    }
  }

  /** Signature of what the widget shows: relays and reachability. */
  const widgetKey = () =>
    JSON.stringify(
      sortedRecords().map((record) => [
        record.error?.kind ?? null,
        record.status?.relays.map((relay) => relay.energised) ?? null,
      ]),
    );

  // --- The cycle --------------------------------------------------------------------

  async function runCycle({ forceDevices = false } = {}) {
    const before = widgetKey();
    await Promise.all(sortedRecords().map((record) => read(record)));
    lastCycleAt = now();
    await publishDevices({ force: forceDevices });
    for (const record of sortedRecords()) {
      await publishStates(record);
    }
    await publishTransports();
    await publishConnectionStatus();
    if (widgetKey() !== before) nudgeWidget();
  }

  function cycle(options) {
    if (!running) {
      running = runCycle(options)
        .catch((err) => logger.error(`Refresh cycle failed (${err.message})`))
        .finally(() => {
          running = null;
        });
    }
    return running;
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!timers || stopped || records.size === 0) return;
    timer = setTimeout(async () => {
      timer = null;
      await cycle();
      schedule();
    }, config.pollIntervalMs);
  }

  // --- Configuration ----------------------------------------------------------------

  async function applyConfig(raw) {
    // The cycle in progress finishes on the records it started with.
    await running;
    const previous = config;
    config = normalizeConfig(raw ?? {});
    const wanted = new Map(config.boards.map((board) => [board.slot, board]));
    for (const [slot, record] of records) {
      const board = wanted.get(slot);
      if (!board || record.signature !== signature(board)) {
        record.dropped = true;
        records.delete(slot);
      }
    }
    for (const board of config.boards) {
      if (!records.has(board.slot)) records.set(board.slot, newRecord(board));
    }
    if (config.boards.length === 0) {
      logger.info(
        config.invalidSlots.length || config.invalidInverted.length
          ? 'Invalid board configuration'
          : 'Waiting for a board address',
      );
    }
    if (previous.language !== config.language) nudgeWidget();
    // The feature names follow the language, the wiring parameter the
    // inverted relays: publish the list again.
    await running;
    await cycle({ forceDevices: true });
    schedule();
  }

  // --- Commands ---------------------------------------------------------------------

  /**
   * The record and relay of a relay device external id, or the reason why
   * there is none (a multi-language text).
   */
  function lookupRelay(externalId) {
    const target = parseDeviceId(gladys, externalId);
    const unknown = config.boards.length ? MESSAGES.unknownRelay : MESSAGES.notConfigured;
    if (!target || target.kind !== 'relay') return { failure: unknown };
    if (config.invalidInverted.includes(target.slot)) return { failure: MESSAGES.invalidInverted };
    if (config.invalidSlots.includes(target.slot)) return { failure: MESSAGES.invalidHost };
    const record = records.get(target.slot);
    if (!record) return { failure: unknown };
    if (!record.status) {
      return { failure: errorOf(nameOf(record), record.error?.kind ?? 'unreachable') };
    }
    const relay = record.status.relays.find((entry) => entry.id === target.relay);
    return relay ? { record, relay } : { failure: MESSAGES.unknownRelay };
  }

  function cancelPulse(externalId) {
    const pulse = pulses.get(externalId);
    if (pulse) {
      if (pulse.handle !== null) pulseTimer.clear(pulse.handle);
      pulses.delete(externalId);
    }
  }

  /** Read a board right after a command: always applied (it is queued after the command). */
  async function readBack(record) {
    try {
      const status = await record.client.read();
      if (!record.dropped) await applyStatus(record, status);
      return status;
    } catch (err) {
      if (!err.kind) throw err;
      logger.debug(`${label(record)}: read after a command failed (${err.message})`);
      return null;
    }
  }

  /**
   * Energise or release a relay, then read it back (a few times: the board
   * may take a moment to show it). Throws an ActionFailure; `sent` tells
   * whether the board took the command.
   */
  async function switchRelay(record, relayId, energise, name, { quiet = false } = {}) {
    const warn = quiet ? logger.debug : logger.warn;
    record.commandSeq += 1;
    try {
      await record.client.setRelay(relayId, energise);
    } catch (err) {
      record.commandSeq += 1;
      warn(`${label(record)}: relay ${relayId} not switched (${err.message})`);
      // No answer (timeout, connection cut): the board may have taken it.
      throw Object.assign(new ActionFailure(MESSAGES.commandFailed(name, err.kind ?? 'http')), {
        sent: (err.kind ?? 'unreachable') === 'unreachable' ? 'maybe' : false,
      });
    }
    record.commandSeq += 1;
    // A board removed from the configuration meanwhile (end of a pulse):
    // the command went through, there is nothing to read back.
    if (record.dropped) return;
    let confirmed = false;
    for (let attempt = 0; attempt <= timings.confirmRetries && !confirmed; attempt += 1) {
      if (attempt > 0) await sleep(timings.confirmRetryMs);
      const status = await readBack(record);
      const relay = status?.relays.find((entry) => entry.id === relayId);
      confirmed = relay?.energised === energise;
    }
    await publishStates(record, { stale: true });
    nudgeWidget();
    if (!confirmed) {
      warn(`${label(record)}: relay ${relayId} did not confirm the command`);
      throw Object.assign(new ActionFailure(MESSAGES.notConfirmed(name)), { sent: true });
    }
  }

  function schedulePulseEnd(externalId, pulse, delayMs) {
    pulse.handle = pulseTimer.set(() => endPulse(externalId, pulse), delayMs);
  }

  /**
   * The end of a pulse: release (or energise, on NC) the relay. While the
   * board does not answer, tried again, less and less often, until it
   * works or another command on the relay replaces it. The pulse stays in
   * `pulses` during an attempt, so that a newer command cancels the retry.
   */
  async function endPulse(externalId, pulse) {
    if (pulses.get(externalId) !== pulse) return;
    pulse.handle = null;
    // The board of today in that slot (its address may have been corrected).
    const record = records.get(pulse.slot) ?? pulse.record;
    const key = `pulse ${externalId}`;
    try {
      await switchRelay(record, pulse.relayId, pulse.energiseOff, pulse.name, { quiet: true });
      if (pulses.get(externalId) === pulse) pulses.delete(externalId);
      issues.ok(key, `Pulse: ${pulse.name} finally off`);
      logger.info(`Pulse: ${pulse.name} off`);
    } catch {
      if (pulses.get(externalId) !== pulse || stopped) return;
      if (!records.has(pulse.slot) && pulse.attempt >= 3) {
        // The board left the configuration and its old address stays silent.
        pulses.delete(externalId);
        logger.error(`Pulse: ${pulse.name} could not be switched off (board removed)`);
        return;
      }
      issues.fail(key, `Pulse: ${pulse.name} not switched off yet, trying again`);
      const delay = Math.min(timings.pulseRetryMs * 2 ** pulse.attempt, timings.pulseRetryMaxMs);
      pulse.attempt += 1;
      schedulePulseEnd(externalId, pulse, delay);
    }
  }

  /**
   * Send a command to a relay. Throws an ActionFailure.
   * @returns {Promise<object>} the success message
   */
  async function command(externalId, commandKey, origin, duration) {
    if (stopped) throw new ActionFailure(MESSAGES.stopping);
    if (!Object.values(COMMANDS).includes(commandKey)) {
      throw new ActionFailure(MESSAGES.unknownCommand);
    }
    const seconds = commandKey === COMMANDS.PULSE ? pulseSeconds(duration) : null;
    if (commandKey === COMMANDS.PULSE && seconds === null) {
      throw new ActionFailure(MESSAGES.invalidDuration);
    }
    const found = lookupRelay(externalId);
    if (found.failure) throw new ActionFailure(found.failure);
    const { record, relay } = found;
    const name = relayDisplayName(record.board.slot, relay.id).slice(0, 60);
    const inverted = isInverted(record.board, relay.id);
    const on = commandKey !== COMMANDS.OFF;
    logger.info(`${origin}: ${commandKey}${seconds ? ` ${seconds} s` : ''} ${name}`);
    cancelPulse(externalId);
    const job = (async () => {
      let unconfirmed = null;
      try {
        await switchRelay(record, relay.id, inverted ? !on : on, name);
      } catch (err) {
        // Taken by the board but not confirmed, or no answer at all: the
        // end of the pulse is still due, the relay may be on.
        if (commandKey !== COMMANDS.PULSE || !err.sent) throw err;
        unconfirmed = err;
      }
      if (commandKey === COMMANDS.PULSE) {
        const pulse = {
          slot: record.board.slot,
          record,
          relayId: relay.id,
          energiseOff: inverted,
          name,
          attempt: 0,
          handle: null,
        };
        pulses.set(externalId, pulse);
        schedulePulseEnd(externalId, pulse, seconds * 1000);
      }
      if (unconfirmed) throw unconfirmed;
    })();
    inflight.add(job);
    try {
      await job;
    } finally {
      inflight.delete(job);
    }
    return MESSAGES.done(name, commandKey, seconds);
  }

  // --- Handlers ---------------------------------------------------------------------

  const handlers = {
    async scanRequest() {
      await cycle({ forceDevices: true });
    },

    /** The core's onPoll: a fallback, skipped while the timer is on time. */
    async poll() {
      if (now() - lastCycleAt >= config.pollIntervalMs * 0.5) await cycle();
    },

    async setValue(device, feature, value) {
      if (!feature?.external_id?.endsWith(`:${FEATURES.state}`)) {
        throw new Error(pick(MESSAGES.unknownRelay, config.language));
      }
      const wanted = Number(value);
      if (wanted !== 0 && wanted !== 1) {
        throw new Error(pick(MESSAGES.unknownCommand, config.language));
      }
      try {
        await command(device.external_id, wanted === 1 ? COMMANDS.ON : COMMANDS.OFF, 'Switch');
      } catch (err) {
        // The dashboard flipped its toggle already: send the real state again.
        const { record } = lookupRelay(device.external_id);
        if (record) {
          gladys.forgetPublishedStates?.(feature.external_id);
          await publishStates(record, { force: true, stale: true });
        }
        throw err instanceof ActionFailure ? new Error(pick(err.message, config.language)) : err;
      }
    },

    /** A device was just added or updated: Gladys needs all its states now. */
    async deviceChanged(device) {
      const record = recordOfDevice(device?.external_id);
      if (!record) return;
      transports.delete(device.external_id);
      await publishStates(record, { force: true });
      await publishTransports();
      nudgeWidget();
    },

    deviceDeleted(device) {
      transports.delete(device?.external_id);
      nudgeWidget();
    },

    async testConnection() {
      logger.info('Action: test the connection');
      if (config.boards.length === 0) {
        throw new ActionFailure(connectionStatus().message);
      }
      await cycle({ forceDevices: true });
      const failed =
        sortedRecords().some((record) => record.error || !record.status) ||
        config.invalidSlots.length > 0 ||
        config.invalidInverted.length > 0;
      const message = localize((language) => {
        const lines = sortedRecords().map((record) =>
          record.error || !record.status
            ? pick(errorOf(nameOf(record), record.error?.kind ?? 'unreachable'), language)
            : pick(
                MESSAGES.found({
                  name: nameOf(record),
                  relays: record.status.relays.length,
                  sensors: record.status.sensors.length,
                }),
                language,
              ),
        );
        if (config.invalidSlots.length) lines.push(pick(MESSAGES.invalidHost, language));
        if (config.invalidInverted.length) lines.push(pick(MESSAGES.invalidInverted, language));
        return lines.join('\n').slice(0, 1000);
      });
      if (failed) throw new ActionFailure(message);
      return message;
    },

    async pulseRelayScene(fields) {
      await command(fields?.relay, COMMANDS.PULSE, 'Scene', fields?.duration);
    },

    async widgetGet({ settings, language } = {}) {
      const lang = ['en', 'fr', 'de', 'es'].includes(language) ? language : config.language;
      const record =
        recordOfDevice(settings?.device) ??
        sortedRecords().find((entry) => entry.status) ??
        sortedRecords()[0] ??
        null;
      return buildWidgetContent({
        gladys,
        record,
        configured: config.boards.length > 0,
        created: created(),
        relayName: (relay) => relayDisplayName(record.board.slot, relay, lang),
        sensorName: (sensor) => sensorDisplayName(record.board.slot, sensor, lang),
        boardName: record ? nameOf(record) : '',
        settings,
        language: lang,
      });
    },

    async widgetAction(actionKey, params, { values } = {}) {
      if (actionKey !== CONTROL_ACTION) {
        throw new ActionFailure(MESSAGES.unknownCommand);
      }
      const slot = Number(params?.board);
      const relay = Number(values?.relay);
      const externalId =
        records.has(slot) && Number.isInteger(relay) ? relayIds(gladys, slot, relay).device : null;
      return command(
        externalId,
        values?.command,
        'Widget',
        values?.duration ?? PULSE_RANGE_S.default,
      );
    },
  };

  return {
    handlers,
    records,
    pulses,
    get config() {
      return config;
    },
    cycle,
    connectionStatus,

    /** Register every handler on the Gladys client (before connect()). */
    register() {
      gladys.onScanRequest(() => handlers.scanRequest());
      gladys.onPoll(() => handlers.poll());
      gladys.onSetValue((device, feature, value) => handlers.setValue(device, feature, value));
      gladys.onDeviceCreated((device) => handlers.deviceChanged(device));
      gladys.onDeviceUpdated((device) => handlers.deviceChanged(device));
      gladys.onDeviceDeleted((device) => handlers.deviceDeleted(device));
      gladys.onAction(ACTIONS.testConnection, () => handlers.testConnection());
      gladys.onSceneAction(SCENE_ACTIONS.pulseRelay, (fields) => handlers.pulseRelayScene(fields));
      gladys.onWidgetGet(WIDGET_KEY, (context) => handlers.widgetGet(context));
      gladys.onWidgetAction(WIDGET_KEY, (actionKey, params, context) =>
        handlers.widgetAction(actionKey, params, context),
      );
      gladys.onConfigUpdated(async (raw) => {
        logger.info('Configuration updated');
        await applyConfig(raw);
      });
      gladys.on('connected', async () => {
        try {
          // A reconnection (Gladys restarted): send everything again.
          discoveredKey = null;
          connectionKey = null;
          transports.clear();
          gladys.forgetPublishedStates?.();
          await applyConfig(await gladys.getConfig());
        } catch (err) {
          logger.error(`Initialization failed (${err.message})`);
        }
      });
    },

    async stop() {
      stopped = true;
      clearTimeout(timer);
      timer = null;
      await running;
      // A command under way may still start a pulse: wait for it.
      await Promise.allSettled([...inflight]);
      // A pulse still running is ended now: its relay must not stay on.
      const pending = [...pulses.values()];
      pulses.clear();
      await Promise.all(
        pending.map(async (pulse) => {
          if (pulse.handle !== null) pulseTimer.clear(pulse.handle);
          const record = records.get(pulse.slot) ?? pulse.record;
          try {
            await record.client.setRelay(pulse.relayId, pulse.energiseOff);
            logger.info(`Pulse: ${pulse.name} off (stopping)`);
          } catch (err) {
            logger.error(`Pulse: ${pulse.name} could not be switched off (${err.message})`);
          }
        }),
      );
    },
  };
}
