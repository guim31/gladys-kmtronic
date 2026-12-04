// -----------------------------------------------------------------------------
// A fake KMtronic LAN board, faithful to the KMtronic documentation:
// `GET /status.xml` answers the page of the fixture with the current relay
// states, `GET /FFxx01` / `GET /FFxx00` energise / release relay xx,
// `GET /relays.cgi?relay=N` toggles it; HTTP Basic (401 on a wrong account),
// 404 elsewhere. The answer to a command is not documented: a short HTML
// page here, the integration never reads it.
//
// No hardware was available: the pages come from test/fixtures/kmtronic/
// (the example of the KMtronic page "Read Status xml KMtronic WEB relays",
// the format of the Home Assistant tests for a two-relay board, and a
// DS18B20 temperature monitor after the KMtronic code examples), the
// 1-Wire ids invented.
//
// Used by the tests through `request` (no socket), and served for real by
// dev/fake-kmtronic-server.js in a `gladys-test-*` container.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export function fixture(name) {
  return readFileSync(new URL(`../fixtures/kmtronic/${name}.xml`, import.meta.url), 'utf8');
}

/**
 * @param {string} xml a status page
 * @param {[string, string]} [account] user and password; none: open board
 */
export function createFakeBoard(xml, account) {
  const relays = {};
  for (const [, id, value] of xml.matchAll(/<relay(\d+)>([01])<\/relay\1>/g)) {
    relays[id] = Number(value);
  }
  const fake = {
    xml,
    relays,
    account,
    down: false,
    /** Accept the commands without applying them (a board that misbehaves). */
    ignoreCommands: false,
    requests: [],

    /** The status page as the board serves it now. */
    page() {
      return fake.xml.replace(
        /<relay(\d+)>[01]<\/relay\1>/g,
        (_, id) => `<relay${id}>${fake.relays[id]}</relay${id}>`,
      );
    },

    setTemperature(id, text) {
      fake.xml = fake.xml.replace(
        new RegExp(`(<id>${id}</id>[\\s\\S]*?<temp>)[^<]*(</temp>)`),
        `$1${text}$2`,
      );
    },

    authorized(headers = {}) {
      const { account } = fake;
      if (!account) return true;
      const match = /^Basic (.+)$/.exec(headers.authorization ?? '');
      if (!match) return false;
      const decoded = Buffer.from(match[1], 'base64').toString('utf8');
      const [user, ...rest] = decoded.split(':');
      return user === account[0] && rest.join(':') === account[1];
    },

    /** @returns {{ status: number, body: string }} */
    handle(path, headers) {
      fake.requests.push(path);
      if (!fake.authorized(headers)) return { status: 401, body: 'Unauthorized' };
      const url = new URL(path, 'http://board');
      if (url.pathname === '/status.xml') return { status: 200, body: fake.page() };
      const command = url.pathname.match(/^\/FF(\d{2})(0[01])$/);
      if (command && String(Number(command[1])) in fake.relays && command[1] !== '00') {
        if (!fake.ignoreCommands) fake.relays[Number(command[1])] = Number(command[2]);
        return { status: 200, body: '<html><body>OK</body></html>' };
      }
      const relay = url.searchParams.get('relay');
      if (url.pathname === '/relays.cgi' && relay in fake.relays && relay !== '0') {
        if (!fake.ignoreCommands) fake.relays[relay] = fake.relays[relay] ? 0 : 1;
        return { status: 200, body: '<html><body>OK</body></html>' };
      }
      return { status: 404, body: 'Not Found' };
    },

    /** The transport of src/kmtronic/client.js, without any socket. */
    async request(url, { headers } = {}) {
      if (fake.down) {
        throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      }
      const { pathname, search } = new URL(url);
      return fake.handle(`${pathname}${search}`, headers);
    },
  };
  return fake;
}

/** One transport for several fakes, by host name. */
export function createNetwork(fakes) {
  return async (url, options) => {
    const fake = fakes[new URL(url).host];
    if (!fake) {
      throw Object.assign(new Error('connect EHOSTUNREACH'), { code: 'EHOSTUNREACH' });
    }
    return fake.request(url, options);
  };
}
