// -----------------------------------------------------------------------------
// The "KMtronic relays" widget: valid for the core (vocabulary and budget),
// tiles bound to features that exist, the names given in Gladys, the
// optional blocks that can be hidden, the messages without configuration or
// reading.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeBoard, fixture } from './helpers/fakeKmtronic.js';
import { HOST_1, HOST_2, createWorld, slot1 } from './helpers/world.js';

async function content(world, settings = {}, language = 'en') {
  const ack = await world.gladys.fake.widgetGet('relays', { settings, language });
  assert.equal(ack.success, true);
  const value = ack.data.content;
  assert.deepEqual(validateWidgetContent(value), [], 'rendered exactly as sent');
  return value;
}

const boards = () => ({
  [HOST_1]: createFakeBoard(fixture('lan-8-relays')),
  [HOST_2]: createFakeBoard(
    fixture('ds18b20-monitor').replace('</response>', '<relay1>1</relay1></response>'),
  ),
});

test('relay board: one line per relay with the names of Gladys, and the form', async (t) => {
  const w = await createWorld();
  t.after(() => w.app.stop());
  await w.gladys.fake.deviceUpdated({ ...w.device('board1-7'), name: 'Pump' });
  const widget = await content(w);
  const status = widget.components.find((c) => c.type === 'status');
  assert.equal(status.items.length, 8);
  assert.deepEqual(status.items[6], {
    label: 'Pump',
    value: 'On',
    icon: 'power',
    color: 'success',
  });
  assert.equal(status.items[0].value, 'Off');
  const button = widget.components.find((c) => c.type === 'button');
  assert.deepEqual(button.action.params, { board: 1 });
  assert.deepEqual(
    button.action.fields.map((f) => f.key),
    ['relay', 'command', 'duration'],
  );
  assert.equal(button.action.fields[0].options[6].label.en, 'Pump');
  assert.equal(widget.components.filter((c) => c.type === 'value').length, 0);
});

test('a board chosen by a device: temperatures bound to added features, hidden on demand', async (t) => {
  const w = await createWorld({ boards: boards(), config: slot1({ board_2_host: HOST_2 }) });
  t.after(() => w.app.stop());
  const probe = w.device('28ff4a1b2c3d0001').external_id;
  const widget = await content(w, { device: probe }, 'fr');
  const tiles = widget.components.filter((c) => c.type === 'value');
  // The probe without reading has no tile value; the added ones are bound.
  assert.equal(tiles.length, 3);
  const features = new Set(
    w.gladys.fake.discoveredDevices.flatMap((d) => d.features.map((f) => f.external_id)),
  );
  for (const tile of tiles) assert.ok(features.has(tile.device_feature));
  assert.equal(tiles[0].label, 'Boiler room');
  const status = widget.components.find((c) => c.type === 'status');
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [['KMtronic 2 relais 1', 'Allumé']],
  );

  const bare = await content(w, { device: probe, show_temperatures: false, show_control: false });
  assert.deepEqual(
    bare.components.map((c) => c.type),
    ['status'],
  );
});

test('probes not added: their last reading as plain values', async (t) => {
  const w = await createWorld({
    boards: boards(),
    config: slot1({ board_2_host: HOST_2 }),
    create: false,
  });
  t.after(() => w.app.stop());
  const widget = await content(w, { device: w.device('28ff4a1b2c3d0002').external_id }, 'fr');
  const tiles = widget.components.filter((c) => c.type === 'value');
  assert.deepEqual(
    tiles.map((tile) => [tile.label, tile.value, tile.unit]),
    [
      ['Boiler room', '21,5', '°C'],
      ['Outside', '-3,3', '°C'],
    ],
  );
});

test('a board that does not answer: a red line, no button', async (t) => {
  const w = await createWorld();
  t.after(() => w.app.stop());
  w.board.down = true;
  await w.app.cycle();
  const widget = await content(w);
  const status = widget.components.find((c) => c.type === 'status');
  assert.deepEqual(status.items[0], {
    label: 'KMtronic',
    value: 'Not answering',
    icon: 'alert-triangle',
    color: 'danger',
  });
  assert.ok(!widget.components.some((c) => c.type === 'button'));
});

test('no configuration, no reading yet: a message', async (t) => {
  const w = await createWorld({ config: {} });
  t.after(() => w.app.stop());
  const empty = await content(w);
  assert.match(empty.components[0].text, /Enter the address/);
  w.board.down = true;
  await w.gladys.fake.configUpdated(slot1());
  const waiting = await content(w);
  assert.match(waiting.components[0].text, /No reading/);
});
