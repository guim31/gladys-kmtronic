// -----------------------------------------------------------------------------
// The status.xml parser and the HTTP client, against the pages of the
// KMtronic documentation, of the Home Assistant / pykmtronic tests, and a
// DS18B20 temperature monitor; the command paths of the W2CR user guide;
// the errors (wrong account, not a KMtronic, unreachable).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStatus, parseTemperature, parseXml } from '../src/kmtronic/parse.js';
import { ERROR_KINDS, createClient } from '../src/kmtronic/client.js';
import { createFakeBoard, fixture } from './helpers/fakeKmtronic.js';

test('status.xml of the KMtronic documentation: relays 1 to 8, relay0 skipped', () => {
  const status = parseStatus(fixture('lan-8-relays'));
  assert.deepEqual(
    status.relays.map((relay) => [relay.id, relay.energised]),
    [
      [1, false],
      [2, false],
      [3, false],
      [4, false],
      [5, false],
      [6, false],
      [7, true],
      [8, true],
    ],
  );
  assert.deepEqual(status.sensors, []);
});

test('the formats of the Home Assistant and pykmtronic tests', () => {
  assert.deepEqual(parseStatus(fixture('w2cr-2-relays')).relays, [
    { id: 1, energised: true },
    { id: 2, energised: false },
  ]);
  // pykmtronic's tests start with an <id> element: ignored.
  const status = parseStatus(
    '<response>\n  <id>KMTronic</id>\n  <relay1>1</relay1>\n  <relay2>0</relay2>\n</response>',
  );
  assert.deepEqual(status.relays, [
    { id: 1, energised: true },
    { id: 2, energised: false },
  ]);
});

test('temperature monitor: probes by 1-Wire id, name, temperature; 85 °C is no reading', () => {
  const status = parseStatus(fixture('ds18b20-monitor'));
  assert.deepEqual(status.relays, []);
  assert.deepEqual(status.sensors, [
    { id: '28ff4a1b2c3d0001', name: 'Boiler room', temperature: 21.5 },
    { id: '28ff4a1b2c3d0002', name: 'Outside', temperature: -3.25 },
    { id: '28ff4a1b2c3d0003', name: null, temperature: null },
  ]);
  assert.deepEqual(
    parseStatus('<response><s><id>28-FF4A1B2C3D0009</id><temp>1.0</temp></s></response>').sensors,
    [{ id: '28ff4a1b2c3d0009', name: null, temperature: 1 }],
  );
  assert.equal(parseTemperature('21,5'), 21.5);
  assert.equal(parseTemperature('---'), null);
  assert.equal(parseTemperature(''), null);
  assert.equal(parseTemperature('-127.00'), null, 'a disconnected probe');
});

test('anything else is not a status page', () => {
  for (const text of [
    '',
    'Not Found',
    '<html><body>Login</body></html>',
    '<response></response>',
    '<response><relay1>1</relay1>',
    '<response><relay1>2</relay1></response>',
    '{"Outputs": []}',
  ]) {
    assert.equal(parseStatus(text), null, text);
  }
  assert.equal(parseXml('<a><![CDATA[x &amp; <y>]]></a>').text, 'x &amp; <y>');
  assert.deepEqual(parseXml('<a x="1"><b>1 &amp; 2</b><c/></a>'), {
    tag: 'a',
    text: '',
    children: [
      { tag: 'b', text: '1 & 2', children: [] },
      { tag: 'c', text: '', children: [] },
    ],
  });
});

test('client: Basic account, command paths of the user guide, one request at a time', async () => {
  const board = createFakeBoard(fixture('lan-8-relays'), ['admin', 'admin']);
  const order = [];
  let inFlight = 0;
  const client = createClient({
    baseUrl: 'http://192.0.2.10',
    username: 'admin',
    password: 'admin',
    gapMs: 0,
    request: async (url, options) => {
      inFlight += 1;
      assert.equal(inFlight, 1, 'never two requests at once');
      order.push(new URL(url).pathname);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight -= 1;
      return board.request(url, options);
    },
  });
  await Promise.all([client.setRelay(1, true), client.setRelay(8, false), client.read()]);
  assert.deepEqual(order, ['/FF0101', '/FF0800', '/status.xml']);
  assert.equal(board.relays[1], 1);
  assert.equal(board.relays[8], 0);
  await assert.rejects(client.setRelay(0, true), RangeError);
});

test('client errors: wrong account, not a KMtronic, unreachable; never the password', async () => {
  const board = createFakeBoard(fixture('lan-8-relays'), ['admin', 'admin']);
  const wrong = createClient({
    baseUrl: 'http://192.0.2.10',
    username: 'admin',
    password: 'p4ss-word',
    gapMs: 0,
    request: board.request,
  });
  await assert.rejects(wrong.read(), (err) => {
    assert.equal(err.kind, ERROR_KINDS.AUTH);
    assert.doesNotMatch(err.message, /p4ss-word/);
    return true;
  });
  await assert.rejects(wrong.setRelay(1, true), { kind: ERROR_KINDS.AUTH });

  const html = createClient({
    baseUrl: 'http://192.0.2.10',
    gapMs: 0,
    request: async () => ({ status: 200, body: '<html><body>router</body></html>' }),
  });
  await assert.rejects(html.read(), { kind: ERROR_KINDS.NOT_KMTRONIC });
  const missing = createClient({
    baseUrl: 'http://192.0.2.10',
    gapMs: 0,
    request: async () => ({ status: 404, body: '' }),
  });
  await assert.rejects(missing.read(), { kind: ERROR_KINDS.NOT_KMTRONIC });
  const server = createClient({
    baseUrl: 'http://192.0.2.10',
    gapMs: 0,
    request: async () => ({ status: 500, body: '' }),
  });
  await assert.rejects(server.read(), { kind: ERROR_KINDS.HTTP });

  board.down = true;
  const down = createClient({ baseUrl: 'http://192.0.2.10', gapMs: 0, request: board.request });
  await assert.rejects(down.read(), { kind: ERROR_KINDS.UNREACHABLE });
  // A failed request does not block the next ones.
  board.down = false;
  board.account = undefined;
  assert.equal((await down.read()).relays.length, 8);
});
