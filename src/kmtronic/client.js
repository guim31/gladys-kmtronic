// -----------------------------------------------------------------------------
// HTTP client of a KMtronic LAN board (web relays, temperature monitors), as
// documented by KMtronic (W2CR user guide, "Read Status xml KMtronic WEB
// relays") and used by pykmtronic / Home Assistant:
//
// - `GET /status.xml`: the state of the relays (and of the temperature
//   probes on a temperature monitor), see parse.js.
// - `GET /FF0101`: relay 1 on (coil energised); `GET /FF0100`: relay 1 off.
//   The relay number has two digits (`/FF0801` for relay 8).
// - HTTP Basic authentication (admin / admin by default): 401 when wrong.
//
// The boards run a small embedded web server: requests to one board go one
// at a time, a short pause between them (pykmtronic waits 100 ms too).
// The answer to a command is not documented: the caller reads the status
// page again to know the real state.
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';
import { parseStatus } from './parse.js';

export const ERROR_KINDS = Object.freeze({
  UNREACHABLE: 'unreachable',
  AUTH: 'auth',
  NOT_KMTRONIC: 'not_kmtronic',
  HTTP: 'http',
});

export class KmtronicError extends Error {
  /**
   * @param {string} message never carries the password
   * @param {{ kind: string, status?: number }} details
   */
  constructor(message, { kind, status }) {
    super(message);
    this.name = 'KmtronicError';
    this.kind = kind;
    this.status = status;
  }
}

const MAX_BODY_BYTES = 64 * 1024;

/**
 * One HTTP GET: `{ status, body }`. Injected in the tests (the fake board
 * answers without any socket).
 * @param {string} url
 * @param {{ headers?: object, timeoutMs: number }} options
 */
export function httpRequest(url, { headers = {}, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const secure = url.startsWith('https:');
    const options = { method: 'GET', timeout: timeoutMs, headers };
    if (secure) {
      options.rejectUnauthorized = false; // self-signed certificate on the local network
    }
    const request = (secure ? https : http).request(url, options, (response) => {
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          request.destroy(
            new KmtronicError('response too large', { kind: ERROR_KINDS.NOT_KMTRONIC }),
          );
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () =>
        resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }),
      );
      response.on('error', reject);
    });
    request.on('timeout', () =>
      request.destroy(
        new KmtronicError(`no answer within ${timeoutMs} ms`, { kind: ERROR_KINDS.UNREACHABLE }),
      ),
    );
    request.on('error', reject);
    request.end();
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} options
 * @param {string} options.baseUrl e.g. http://192.0.2.20 (no trailing slash)
 * @param {string} [options.username]
 * @param {string} [options.password]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.gapMs] pause between two requests to the board
 * @param {typeof httpRequest} [options.request] the transport
 */
export function createClient({
  baseUrl,
  username = '',
  password = '',
  timeoutMs = 5000,
  gapMs = 100,
  request = httpRequest,
}) {
  const headers =
    username || password
      ? { authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` }
      : {};
  let queue = Promise.resolve();

  async function get(path) {
    let response;
    try {
      response = await request(`${baseUrl}${path}`, { headers, timeoutMs });
    } catch (err) {
      if (err instanceof KmtronicError) throw err;
      throw new KmtronicError(err.code || err.message, { kind: ERROR_KINDS.UNREACHABLE });
    }
    const { status } = response;
    if (status === 401 || status === 403) {
      throw new KmtronicError(`HTTP ${status}: wrong user name or password`, {
        kind: ERROR_KINDS.AUTH,
        status,
      });
    }
    if (status === 404) {
      throw new KmtronicError(`HTTP 404 on ${path}: is this a KMtronic board?`, {
        kind: ERROR_KINDS.NOT_KMTRONIC,
        status,
      });
    }
    if (status < 200 || status >= 300) {
      throw new KmtronicError(`HTTP ${status}`, { kind: ERROR_KINDS.HTTP, status });
    }
    return response.body;
  }

  /** Run one request after the previous ones to the same board. */
  function serialized(task) {
    const run = queue.then(task);
    queue = run.catch(() => {}).then(() => (gapMs > 0 ? wait(gapMs) : undefined));
    return run;
  }

  return {
    baseUrl,

    /** The parsed status page. Throws a KmtronicError. */
    read: () =>
      serialized(async () => {
        const status = parseStatus(await get('/status.xml'));
        if (!status) {
          throw new KmtronicError('unexpected status.xml: is this a KMtronic board?', {
            kind: ERROR_KINDS.NOT_KMTRONIC,
          });
        }
        return status;
      }),

    /**
     * Energise (true) or release (false) the coil of a relay.
     * @param {number} relay 1 to 99
     * @param {boolean} energise
     */
    setRelay: (relay, energise) => {
      if (!Number.isInteger(relay) || relay < 1 || relay > 99) {
        return Promise.reject(new RangeError(`relay ${relay} out of range`));
      }
      const path = `/FF${String(relay).padStart(2, '0')}${energise ? '01' : '00'}`;
      return serialized(async () => {
        await get(path);
      });
    },
  };
}
