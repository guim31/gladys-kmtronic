// -----------------------------------------------------------------------------
// The integration against the SDK's fake Gladys and fake KMtronic boards:
// discovery, states (the devices added only, relays at once, temperatures
// once a minute, everything when a device is added), relays wired on NC,
// the scene events when a board is lost and back, the transport badges, the
// connection status, the container's own timer, quiet logs.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBoard, fixture } from './helpers/fakeKmtronic.js';
import { ACCOUNT, HOST_1, HOST_2, createWorld, slot1 } from './helpers/world.js';

const id = (device) => device.external_id.split(':').slice(2).join(':');

test('discovery: one device per relay and per probe, should_poll false', async (t) => {
  const world = await createWorld({
    boards: {
      [HOST_1]: createFakeBoard(fixture('w2cr-2-relays'), ACCOUNT),
      [HOST_2]: createFakeBoard(fixture('ds18b20-monitor')),
    },
    config: slot1({ board_2_host: HOST_2 }),
  });
  t.after(() => world.app.stop());
  const devices = world.gladys.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((device) => [id(device), device.name]),
    [
      ['kmtronic-relay:board1-1', 'KMtronic relais 1'],
      ['kmtronic-relay:board1-2', 'KMtronic relais 2'],
      ['kmtronic-sensor:28ff4a1b2c3d0001', 'Boiler room'],
      ['kmtronic-sensor:28ff4a1b2c3d0002', 'Outside'],
      ['kmtronic-sensor:28ff4a1b2c3d0003', 'KMtronic 2 sonde 0003'],
    ],
  );
  assert.ok(devices.every((device) => device.should_poll === false));
  assert.deepEqual(world.device('board1-1').params, [
    { name: 'Relay', value: '1' },
    { name: 'Wiring', value: 'NO' },
  ]);
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  // A probe without reading publishes nothing.
  assert.equal(world.state('28ff4a1b2c3d0001', 'temperature'), 21.5);
  assert.equal(world.state('28ff4a1b2c3d0002', 'temperature'), -3.3);
  assert.equal(
    world.gladys.fake.lastState(`${world.device('0003').external_id}:temperature`),
    undefined,
  );
});

test('states: nothing before a device is added, everything when it is', async (t) => {
  const world = await createWorld({ create: false });
  t.after(() => world.app.stop());
  assert.equal(world.gladys.fake.states.length, 0, 'no device added yet');
  await world.gladys.fake.deviceCreated(world.device('board1-7'));
  assert.equal(world.state('board1-7', 'state'), 1);
  assert.equal(world.gladys.fake.states.length, 1, 'only the device added');
  assert.ok(world.gladys.fake.widgetRefreshes.length > 0, 'the widget is refreshed');
});

test('relays wired on NC: shown on when released, and the reverse', async (t) => {
  const world = await createWorld({ config: slot1({ board_1_inverted: '1, 7' }) });
  t.after(() => world.app.stop());
  assert.equal(world.state('board1-1', 'state'), 1, 'released, NC closed: on');
  assert.equal(world.state('board1-7', 'state'), 0, 'energised, NC open: off');
  assert.equal(world.state('board1-8', 'state'), 1, 'not inverted');
  assert.deepEqual(world.device('board1-7').params[1], { name: 'Wiring', value: 'NC' });
});

test('cycle: a relay goes out at once, the temperatures once a minute', async (t) => {
  const world = await createWorld({
    boards: {
      [HOST_1]: createFakeBoard(
        fixture('ds18b20-monitor').replace('</response>', '<relay1>0</relay1></response>'),
      ),
    },
    config: slot1(),
  });
  t.after(() => world.app.stop());
  const count = () => world.gladys.fake.states.length;
  const before = count();
  world.clock.advance(10_000);
  await world.app.cycle();
  assert.equal(count(), before, 'nothing changed');

  world.board.relays[1] = 1; // switched from its web page
  world.board.setTemperature('28FF4A1B2C3D0001', '22.00');
  world.clock.advance(10_000);
  await world.app.cycle();
  assert.equal(world.state('board1-1', 'state'), 1, 'the relay at once');
  assert.equal(world.state('28ff4a1b2c3d0001', 'temperature'), 21.5, 'the temperature waits');

  world.clock.advance(60_000);
  await world.app.cycle();
  assert.equal(world.state('28ff4a1b2c3d0001', 'temperature'), 22);
});

test('a board lost and back: one event each, badges, status, one log line each', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const events = () => world.gladys.fake.sceneEvents.map((event) => event.key);
  world.board.down = true;
  await world.app.cycle();
  await world.app.cycle();
  assert.deepEqual(events(), ['kmtronic_unreachable']);
  assert.deepEqual(world.gladys.fake.sceneEvents[0].data, { board: 'KMtronic' });
  assert.equal(world.gladys.fake.connectionStatus.connected, false);
  assert.match(world.gladys.fake.connectionStatus.message.fr, /^KMtronic : ne répond pas/);
  assert.ok(world.gladys.fake.transports.some((entry) => entry.transport === 'unreachable'));
  assert.equal(world.logs.at('warn').length, 1, 'one warning, not one per cycle');

  world.board.down = false;
  await world.app.cycle();
  assert.deepEqual(events(), ['kmtronic_unreachable', 'kmtronic_reachable_again']);
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  assert.equal(world.gladys.fake.transports.at(-1).transport, 'local');
  assert.match(world.logs.at('info').at(-1).text, /answers again/);
});

test('a wrong account is said in the status, never written in the logs', async (t) => {
  const world = await createWorld({ config: slot1({ board_1_password: 'bad-pass-123' }) });
  t.after(() => world.app.stop());
  assert.deepEqual(world.gladys.fake.sceneEvents, []);
  assert.equal(world.gladys.fake.discoveredDevices.length, 0);
  assert.equal(world.gladys.fake.connectionStatus.connected, false);
  assert.equal(typeof world.gladys.fake.connectionStatus.message, 'object', 'the object');
  assert.match(world.gladys.fake.connectionStatus.message.en, /wrong user name or password/);
  for (const line of world.logs.lines) {
    assert.doesNotMatch(line.text, /bad-pass-123|relay-secret/, 'no password in the logs');
  }
});

test('configuration: nothing, an invalid address, an invalid NC list, then a board', async (t) => {
  const world = await createWorld({ config: {} });
  t.after(() => world.app.stop());
  assert.equal(world.gladys.fake.connectionStatus.connected, false);
  assert.match(world.gladys.fake.connectionStatus.message.en, /Enter the address/);
  await world.gladys.fake.configUpdated({ board_1_host: 'bad host' });
  assert.match(world.gladys.fake.connectionStatus.message.en, /not valid/);
  await world.gladys.fake.configUpdated(slot1({ board_1_inverted: '2,x' }));
  assert.match(world.gladys.fake.connectionStatus.message.en, /wired on NC is not valid/);
  assert.ok(!world.board.requests.some((path) => path.startsWith('/FF')));
  await world.gladys.fake.configUpdated(slot1({ language: 'en' }));
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  assert.equal(world.device('board1-3').name, 'KMtronic relay 3');
});

test('the container reads the boards on its own timer, without onPoll', async (t) => {
  const world = await createWorld({ config: slot1({ poll_interval: '2' }), timers: true });
  t.after(() => world.app.stop());
  world.board.relays[2] = 1;
  await new Promise((resolve) => setTimeout(resolve, 2400));
  assert.equal(world.state('board1-2', 'state'), 1);
});

test('a normal cycle writes nothing at the info level', async (t) => {
  const world = await createWorld({
    boards: { [HOST_1]: createFakeBoard(fixture('ds18b20-monitor'), ACCOUNT) },
  });
  t.after(() => world.app.stop());
  const before = world.logs.at('info').length;
  for (let i = 0; i < 3; i += 1) {
    world.clock.advance(70_000);
    world.board.setTemperature('28FF4A1B2C3D0001', `${20 + i}.50`);
    await world.app.cycle();
  }
  assert.equal(world.state('28ff4a1b2c3d0001', 'temperature'), 22.5);
  assert.equal(world.logs.at('info').length, before);
  assert.equal(world.logs.at('warn').length, 0);
});

test('a reconnection of Gladys publishes everything again', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const before = world.gladys.fake.states.length;
  await world.gladys.disconnect();
  await world.gladys.connect();
  assert.ok(world.gladys.fake.states.length > before, 'states sent again');
});
