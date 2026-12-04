import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  isInverted,
  normalizeConfig,
  parseHost,
  parseInverted,
} from '../src/config.js';

test('addresses: IP, port, scheme; path and credentials dropped; invalid ones flagged', () => {
  assert.deepEqual(parseHost('192.0.2.10'), { baseUrl: 'http://192.0.2.10', valid: true });
  assert.deepEqual(parseHost(' 192.0.2.10:8080/ '), {
    baseUrl: 'http://192.0.2.10:8080',
    valid: true,
  });
  assert.deepEqual(parseHost('http://user:pw@relay.lan/status.xml'), {
    baseUrl: 'http://relay.lan',
    valid: true,
  });
  assert.deepEqual(parseHost(''), { baseUrl: '', valid: true });
  assert.equal(parseHost('bad host').valid, false);
  assert.equal(parseHost('ftp://192.0.2.10').valid, false);
});

test('relays wired on NC: numbers, all, and a typo refuses the whole field', () => {
  assert.deepEqual([...parseInverted('2, 5;7 8').relays], [2, 5, 7, 8]);
  assert.equal(parseInverted('ALL').relays, 'all');
  assert.equal(parseInverted('*').relays, 'all');
  assert.equal(parseInverted('').relays.size, 0);
  assert.equal(parseInverted('1,3a').valid, false);
  assert.equal(parseInverted('0').valid, false);
});

test('normalizeConfig: defaults, slots, invalid fields, intervals', () => {
  const empty = normalizeConfig(DEFAULT_CONFIG);
  assert.deepEqual(empty.boards, []);
  assert.equal(empty.pollIntervalMs, 10_000);
  assert.equal(empty.language, 'fr');

  const config = normalizeConfig({
    board_1_host: '192.0.2.10',
    board_1_username: ' admin ',
    board_1_password: 'secret\n',
    board_1_inverted: '3',
    board_2_host: 'not valid',
    board_3_host: '192.0.2.12',
    board_3_inverted: 'three',
    poll_interval: '2',
    language: 'de',
  });
  assert.equal(config.boards.length, 1);
  const [board] = config.boards;
  assert.equal(board.username, 'admin');
  assert.equal(board.password, 'secret');
  assert.ok(isInverted(board, 3));
  assert.ok(!isInverted(board, 1));
  assert.deepEqual(config.invalidSlots, [2]);
  assert.deepEqual(config.invalidInverted, [3]);
  assert.equal(config.pollIntervalMs, 2000);
  assert.equal(config.language, 'de');
  assert.equal(normalizeConfig({ poll_interval: '7', language: 'it' }).pollIntervalMs, 10_000);
});
