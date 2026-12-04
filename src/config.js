// -----------------------------------------------------------------------------
// Configuration of the integration, as filled in by the user from the
// manifest `config_schema`. DEFAULT_CONFIG mirrors the manifest defaults
// (test/manifest.test.js keeps them equal); normalizeConfig() turns whatever
// the form sends into checked values, so the rest of the code never deals
// with an empty or malformed field.
//
// Up to three KMtronic boards, each in its own slot: an address, the account
// of its web interface, and the relays wired on NC (inverted logic).
// -----------------------------------------------------------------------------

export const LANGUAGE_OPTIONS = ['fr', 'en', 'de', 'es'];
export const SLOTS = [1, 2, 3];

// Refresh intervals offered in the form, in seconds.
export const POLL_INTERVALS_S = [2, 5, 10, 30, 60];

// Bounds of a pulse, in seconds (scene action, widget form).
export const PULSE_RANGE_S = Object.freeze({ min: 1, max: 3600, default: 1 });

export const DEFAULT_CONFIG = {
  board_1_host: '',
  board_1_username: '',
  board_1_password: '',
  board_1_inverted: '',
  board_2_host: '',
  board_2_username: '',
  board_2_password: '',
  board_2_inverted: '',
  board_3_host: '',
  board_3_username: '',
  board_3_password: '',
  board_3_inverted: '',
  poll_interval: '10',
  language: 'fr',
};

/**
 * Turn what the user typed into the base URL of a board.
 * "192.0.2.10", "192.0.2.10:8080", "http://relay.lan/", "https://192.0.2.10"
 * are accepted; a path is dropped, and so are credentials typed in the URL
 * (they must not end up in a log line: the account has its own fields).
 * @returns {{ baseUrl: string, valid: boolean }} baseUrl '' when empty or invalid
 */
export function parseHost(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') {
    return { baseUrl: '', valid: true };
  }
  if (/\s/.test(text)) {
    return { baseUrl: '', valid: false };
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return { baseUrl: '', valid: false };
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.hostname === '') {
    return { baseUrl: '', valid: false };
  }
  return { baseUrl: `${url.protocol}//${url.host}`, valid: true };
}

/**
 * The relays wired on NC: "2, 5" or "2 5" or "2;5"; "all" or "*" for every
 * relay. Anything else makes the whole field invalid (a typo must not
 * silently leave a relay with the wrong logic).
 * @returns {{ relays: Set<number>|'all', valid: boolean }}
 */
export function parseInverted(raw) {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (text === '') return { relays: new Set(), valid: true };
  if (text === 'all' || text === '*') return { relays: 'all', valid: true };
  const tokens = text.split(/[\s,;]+/).filter(Boolean);
  const relays = new Set();
  for (const token of tokens) {
    if (!/^\d{1,2}$/.test(token) || Number(token) < 1) {
      return { relays: new Set(), valid: false };
    }
    relays.add(Number(token));
  }
  return { relays, valid: true };
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * @param {Record<string, unknown>} [raw] the config from the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const boards = [];
  const invalidSlots = [];
  const invalidInverted = [];
  for (const slot of SLOTS) {
    const { baseUrl, valid } = parseHost(source[`board_${slot}_host`]);
    if (!valid) {
      invalidSlots.push(slot);
      continue;
    }
    if (!baseUrl) {
      continue;
    }
    const inverted = parseInverted(source[`board_${slot}_inverted`]);
    if (!inverted.valid) {
      // No relay of this board is controlled until the field is fixed.
      invalidInverted.push(slot);
      continue;
    }
    const password = source[`board_${slot}_password`];
    boards.push({
      slot,
      baseUrl,
      username: text(source[`board_${slot}_username`]),
      // A pasted password often carries a trailing new line; spaces inside are kept.
      password: typeof password === 'string' ? password.replace(/^[\r\n]+|[\r\n]+$/g, '') : '',
      inverted: inverted.relays,
    });
  }
  const interval = Number(source.poll_interval ?? DEFAULT_CONFIG.poll_interval);
  return {
    boards,
    invalidSlots,
    invalidInverted,
    pollIntervalMs:
      (POLL_INTERVALS_S.includes(interval) ? interval : Number(DEFAULT_CONFIG.poll_interval)) *
      1000,
    language: LANGUAGE_OPTIONS.includes(source.language)
      ? source.language
      : DEFAULT_CONFIG.language,
  };
}

/** Whether a relay of a board is wired on NC (its logic inverted). */
export const isInverted = (board, relay) => board.inverted === 'all' || board.inverted.has(relay);
