// -----------------------------------------------------------------------------
// A whole integration under test: the app wired to the SDK's fake Gladys and
// to fake KMtronic boards, a clock the test moves, pulse timers the test
// fires by hand, and a logger that records every line.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../../src/app.js';
import { createFakeBoard, createNetwork, fixture } from './fakeKmtronic.js';

export const HOST_1 = '192.0.2.10';
export const HOST_2 = '192.0.2.11';
export const ACCOUNT = ['admin', 'relay-secret'];
export const START = Date.parse('2026-11-20T12:00:00Z');

/** A logger recording its lines: `{ level, text }`. */
export function createRecordingLogger() {
  const lines = [];
  const write =
    (level) =>
    (...args) =>
      lines.push({
        level,
        text: args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' '),
      });
  const logger = {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
    child: () => logger,
  };
  return { logger, lines, at: (level) => lines.filter((line) => line.level === level) };
}

export function createClock(start = START) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

/** Pulse timers fired by the test: `pending` lists `{ fn, ms }`. */
export function createManualTimers() {
  const timers = {
    pending: new Map(),
    next: 1,
    set(fn, ms) {
      const handle = timers.next++;
      timers.pending.set(handle, { fn, ms });
      return handle;
    },
    clear(handle) {
      timers.pending.delete(handle);
    },
    /** Fire every pending timer, and wait for their work. */
    async fire() {
      const due = [...timers.pending.values()];
      timers.pending.clear();
      await Promise.all(due.map(({ fn }) => fn()));
    },
  };
  return timers;
}

/** The configuration of one board with its account. */
export const slot1 = (overrides = {}) => ({
  board_1_host: HOST_1,
  board_1_username: ACCOUNT[0],
  board_1_password: ACCOUNT[1],
  ...overrides,
});

/**
 * @param {object} [options]
 * @param {object} [options.config] config values (one board by default)
 * @param {object} [options.boards] fakes by host (an 8-relay board at HOST_1 by default)
 * @param {boolean} [options.create] the user adds every discovered device
 * @param {object} [options.clock]
 */
export async function createWorld({
  config = slot1(),
  boards,
  create = true,
  clock = createClock(),
  timers = false,
} = {}) {
  const fakes = boards ?? { [HOST_1]: createFakeBoard(fixture('lan-8-relays'), ACCOUNT) };
  const logs = createRecordingLogger();
  const pulseTimer = createManualTimers();
  const gladys = createFakeGladys({ config });
  const app = createApp({
    gladys,
    transport: createNetwork(fakes),
    logger: logs.logger,
    now: clock.now,
    timers,
    pulseTimer,
    gapMs: 0,
    sleep: async () => {},
  });
  app.register();
  await gladys.connect();
  if (create) {
    for (const device of gladys.fake.discoveredDevices) {
      await gladys.fake.deviceCreated(device);
    }
  }
  return {
    gladys,
    app,
    fakes,
    board: fakes[HOST_1],
    logs,
    clock,
    pulseTimer,
    /** The published device whose external id ends with `suffix`. */
    device(suffix) {
      return gladys.fake.discoveredDevices.find((device) => device.external_id.endsWith(suffix));
    },
    /** The last state of a feature: `<device suffix>`, `<feature key>`. */
    state(suffix, key) {
      return gladys.fake.lastState(`${this.device(suffix).external_id}:${key}`);
    },
  };
}
