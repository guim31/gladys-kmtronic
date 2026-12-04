// -----------------------------------------------------------------------------
// Commands: the switch of Gladys, the "pulse" scene action, the widget button
// and the "test the connection" action. Every failure is thrown (red in
// Gladys, `success: false` with the multi-language message), only real
// successes are returned (green).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBoard, fixture } from './helpers/fakeKmtronic.js';
import { ACCOUNT, HOST_1, HOST_2, createWorld, slot1 } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const failure = (ack, pattern) => {
  assert.equal(ack.success, false);
  assert.equal(typeof ack.error.fr, 'string');
  assert.ok(ack.error.en && ack.error.de && ack.error.es);
  if (pattern) assert.match(ack.error.en, pattern);
};

const stateFeature = (device) => device.features.find((f) => f.external_id.endsWith(':state'));

test('the switch: FFxx01 / FFxx00, read back, published at once', async (t) => {
  const w = await world(t);
  const relay3 = w.device('board1-3');
  assert.deepEqual(await w.gladys.fake.setValue(relay3, stateFeature(relay3), 1), {
    success: true,
  });
  assert.equal(w.board.relays[3], 1);
  assert.deepEqual(w.board.requests.slice(-2), ['/FF0301', '/status.xml']);
  assert.equal(w.state('board1-3', 'state'), 1);
  assert.deepEqual(await w.gladys.fake.setValue(relay3, stateFeature(relay3), 0), {
    success: true,
  });
  assert.equal(w.board.relays[3], 0);
  assert.equal(w.state('board1-3', 'state'), 0);
  assert.equal(w.logs.at('info').at(-1).text, 'Switch: off KMtronic relais 3');
});

test('the switch on a relay wired on NC sends the opposite command', async (t) => {
  const w = await world(t, { config: slot1({ board_1_inverted: 'all' }) });
  const relay2 = w.device('board1-2');
  assert.equal(w.state('board1-2', 'state'), 1, 'released: on');
  await w.gladys.fake.setValue(relay2, stateFeature(relay2), 0);
  assert.equal(w.board.requests.at(-2), '/FF0201', 'off = energised');
  assert.equal(w.state('board1-2', 'state'), 0);
});

test('a command the board does not apply fails, and the real state is sent again', async (t) => {
  const w = await world(t);
  const relay1 = w.device('board1-1');
  w.board.ignoreCommands = true;
  const ack = await w.gladys.fake.setValue(relay1, stateFeature(relay1), 1);
  assert.equal(ack.success, false);
  assert.equal(w.state('board1-1', 'state'), 0);

  w.board.down = true;
  const down = await w.gladys.fake.setValue(relay1, stateFeature(relay1), 1);
  assert.equal(down.success, false);
});

test('pulse scene action: on, then off after its length; green only on success', async (t) => {
  const w = await world(t);
  const relay4 = w.device('board1-4').external_id;
  const ack = await w.gladys.fake.sceneAction('pulse_relay', { relay: relay4, duration: 3 });
  assert.equal(ack.success, true);
  assert.equal(w.board.relays[4], 1);
  const [pending] = [...w.pulseTimer.pending.values()];
  assert.equal(pending.ms, 3000);
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[4], 0);
  assert.equal(w.state('board1-4', 'state'), 0);
  assert.equal(w.app.pulses.size, 0);

  failure(
    await w.gladys.fake.sceneAction('pulse_relay', { relay: relay4, duration: 0 }),
    /whole number of seconds/,
  );
  failure(
    await w.gladys.fake.sceneAction('pulse_relay', { relay: relay4, duration: 1.5 }),
    /whole number/,
  );
  failure(
    await w.gladys.fake.sceneAction('pulse_relay', { relay: 'kmtronic:unknown', duration: 1 }),
    /Choose a relay/,
  );
  w.board.down = true;
  const down = await w.gladys.fake.sceneAction('pulse_relay', { relay: relay4, duration: 1 });
  failure(down, /command not applied/);
  assert.match(down.error.fr, /ne répond pas/);
  // No answer: the board may have taken it, the end is still sent.
  assert.equal(w.pulseTimer.pending.size, 1, 'the end of an uncertain pulse is still due');
});

test('pulse: another command cancels the pending end; a new pulse restarts it', async (t) => {
  const w = await world(t);
  const relay5 = w.device('board1-5');
  const id = relay5.external_id;
  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 60 });
  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 2 });
  assert.equal(w.pulseTimer.pending.size, 1);
  assert.equal([...w.pulseTimer.pending.values()][0].ms, 2000);
  await w.gladys.fake.setValue(relay5, stateFeature(relay5), 1);
  assert.equal(w.pulseTimer.pending.size, 0, 'switched on by hand: stays on');
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[5], 1);
});

test('pulse end retried while the board is away; ended at once when stopping', async () => {
  const w = await createWorld();
  const id = w.device('board1-6').external_id;
  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 1 });
  w.board.down = true;
  await w.pulseTimer.fire();
  assert.equal(w.pulseTimer.pending.size, 1, 'tried again');
  w.board.down = false;
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[6], 0);

  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 600 });
  assert.equal(w.board.relays[6], 1);
  await w.app.stop();
  assert.equal(w.board.relays[6], 0, 'not left on');
  assert.equal(w.pulseTimer.pending.size, 0);
});

test('widget button: on, off and pulse through the form', async (t) => {
  const w = await world(t);
  const send = (values, params = { board: 1 }) =>
    w.gladys.fake.widgetAction('relays', 'control', params, { settings: {}, values });
  const on = await send({ relay: '2', command: 'on' });
  assert.equal(on.success, true);
  assert.equal(w.board.relays[2], 1);
  assert.equal((await send({ relay: '2', command: 'off' })).success, true);
  assert.equal(w.board.relays[2], 0);
  const pulse = await send({ relay: '2', command: 'pulse', duration: 5 });
  assert.equal(pulse.success, true);
  assert.equal(w.board.relays[2], 1);
  assert.equal([...w.pulseTimer.pending.values()][0].ms, 5000);
  failure(await send({ relay: '2', command: 'explode' }), /Unknown command/);
  failure(await send({ relay: '2', command: 'on' }, { board: 3 }), /Choose a relay/);
  failure(await send({ relay: '9', command: 'on' }), /Choose a relay/);
});

test('test the connection: green with what was found, red with what failed', async (t) => {
  const w = await world(t);
  const ok = await w.gladys.fake.action('test_connection', {});
  assert.equal(ok.success, true);
  assert.equal(ok.data.message.fr, 'KMtronic : OK, 8 relais');

  w.board.down = true;
  failure(await w.gladys.fake.action('test_connection', {}), /does not answer/);

  await w.gladys.fake.configUpdated({});
  failure(await w.gladys.fake.action('test_connection', {}), /Enter the address/);
});

test('commands in parallel on one board are all confirmed (a scene, "everything on")', async (t) => {
  const w = await world(t);
  const relays = [1, 2, 3, 4, 5, 6].map((n) => w.device(`board1-${n}`));
  const acks = await Promise.all(
    relays.map((device) => w.gladys.fake.setValue(device, stateFeature(device), 1)),
  );
  assert.deepEqual(
    acks.map((ack) => ack.success),
    [true, true, true, true, true, true],
  );
  for (const n of [1, 2, 3, 4, 5, 6]) assert.equal(w.state(`board1-${n}`, 'state'), 1);
});

test('a board slow to show a command is read again before saying it failed', async (t) => {
  const w = await world(t);
  const relay1 = w.device('board1-1');
  const original = w.board.handle;
  let lagging = 1;
  w.board.handle = (path, headers) => {
    if (path === '/status.xml' && lagging > 0) {
      lagging -= 1;
      return { status: 200, body: w.board.page().replace('<relay1>1', '<relay1>0') };
    }
    return original(path, headers);
  };
  assert.equal((await w.gladys.fake.setValue(relay1, stateFeature(relay1), 1)).success, true);
});

test('a pulse end failing does not override a newer command; retried until it works', async (t) => {
  const w = await world(t);
  const relay3 = w.device('board1-3');
  await w.gladys.fake.sceneAction('pulse_relay', { relay: relay3.external_id, duration: 2 });
  w.board.down = true;
  for (let i = 0; i < 20; i += 1) await w.pulseTimer.fire();
  const delays = [...w.pulseTimer.pending.values()].map((timer) => timer.ms);
  assert.deepEqual(delays, [60_000], 'still retried, at most once a minute');
  assert.equal(w.logs.at('warn').filter((l) => /Pulse/.test(l.text)).length, 1, 'said once');
  w.board.down = false;
  // The user switches it on meanwhile: the pending end is dropped.
  await w.gladys.fake.setValue(relay3, stateFeature(relay3), 1);
  assert.equal(w.pulseTimer.pending.size, 0);
  assert.equal(w.board.relays[3], 1);
});

test('a pulse end goes to the corrected address of its board', async (t) => {
  const moved = createFakeBoard(fixture('lan-8-relays'), ACCOUNT);
  const w = await world(t, {
    boards: { [HOST_1]: createFakeBoard(fixture('lan-8-relays'), ACCOUNT), [HOST_2]: moved },
  });
  await w.gladys.fake.sceneAction('pulse_relay', {
    relay: w.device('board1-1').external_id,
    duration: 5,
  });
  w.board.down = true;
  moved.relays[1] = 1; // same board, new address
  await w.gladys.fake.configUpdated(slot1({ board_1_host: HOST_2 }));
  await w.pulseTimer.fire();
  assert.equal(moved.relays[1], 0);
});

test('stopping during a pulse command: the relay is not left on, new commands refused', async () => {
  const w = await createWorld();
  const id = w.device('board1-8').external_id;
  w.board.relays[8] = 0;
  const pending = w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 600 });
  await w.app.stop();
  assert.equal((await pending).success, true, 'the pulse had started');
  assert.ok(w.board.requests.includes('/FF0801'));
  assert.equal(w.board.relays[8], 0);
  assert.equal(w.pulseTimer.pending.size, 0);
  failure(await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 1 }), /stopping/);
});

test('a board not answering since the start, or with an invalid NC list: said as such', async (t) => {
  const w = await world(t, { create: false });
  const id = w.device('board1-1').external_id;
  w.board.down = true;
  await w.gladys.fake.configUpdated(slot1({ board_1_password: 'other' }));
  failure(await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 1 }), /answer/);
  await w.gladys.fake.configUpdated(slot1({ board_1_inverted: '2,x' }));
  failure(
    await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 1 }),
    /wired on NC/,
  );
});

test('a pulse whose answer is lost: red, but its end is still sent', async (t) => {
  const w = await world(t);
  const id = w.device('board1-2').external_id;
  const original = w.board.request;
  w.board.request = async (url, options) => {
    const answer = await original(url, options);
    if (url.endsWith('/FF0201')) {
      throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    }
    return answer;
  };
  const ack = await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 2 });
  assert.equal(ack.success, false);
  assert.equal(w.board.relays[2], 1, 'the board took it');
  w.board.request = original;
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[2], 0);
});

test('a wrong account: no pulse end scheduled (nothing was switched)', async (t) => {
  const w = await world(t);
  const id = w.device('board1-2').external_id;
  w.board.account = ['admin', 'changed'];
  failure(await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 2 }), /wrong/);
  assert.equal(w.pulseTimer.pending.size, 0);
});
