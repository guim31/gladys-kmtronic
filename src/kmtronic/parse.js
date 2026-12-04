// -----------------------------------------------------------------------------
// Parser of `/status.xml`, the state page of the KMtronic LAN boards.
//
// Relay boards (LAN Ethernet IP 1/2/4/8 relays, WEB relays), as documented by
// KMtronic ("Read Status xml KMtronic WEB relays"):
//
//   <response>
//     <relay0>0</relay0>      reserved by KMtronic, "do not use"
//     <relay1>0</relay1>
//     ...
//     <relay8>1</relay8>
//   </response>
//
// 1 means the coil is energised (COM connected to NO). <relay0> is skipped,
// like pykmtronic and Home Assistant do.
//
// LAN DS18B20 temperature monitors: one child of <response> per sensor,
// carrying the 1-Wire id of the probe, the name given in the board and the
// temperature in °C (KMtronic examples read `$sensor->id`, `->name`, `->temp`):
//
//   <response>
//     <sensor1><id>28006D2307000061</id><name>Office</name><temp>21.50</temp></sensor1>
//   </response>
//
// Both may live on one board; anything else in the page is ignored. The
// parser is a small tolerant one (no dependency): the pages are a few
// hundred bytes of flat XML.
// -----------------------------------------------------------------------------

const MAX_RELAYS = 32;

/** The temperature range of a DS18B20, in °C: anything outside is a read error. */
export const TEMPERATURE_RANGE = Object.freeze({ min: -55, max: 125 });

const decode = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/**
 * A minimal XML reader: `{ tag, text, children }` for the root element.
 * Attributes, comments, the prolog and processing instructions are ignored.
 * @returns {object|null} null when the text is not XML
 */
export function parseXml(text) {
  const source = String(text ?? '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, data) =>
      data.replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    );
  const token = /<(\/?)([A-Za-z_][\w.-]*)[^>]*?(\/?)>|([^<]+)/g;
  const root = { tag: null, text: '', children: [] };
  const stack = [root];
  let match;
  while ((match = token.exec(source)) !== null) {
    const [, closing, tag, selfClosing, text] = match;
    const current = stack[stack.length - 1];
    if (text !== undefined) {
      current.text += text;
    } else if (closing) {
      if (current.tag !== tag || stack.length === 1) return null;
      stack.pop();
    } else {
      const element = { tag, text: '', children: [] };
      current.children.push(element);
      if (!selfClosing) stack.push(element);
    }
  }
  if (stack.length !== 1 || root.children.length !== 1) return null;
  const clean = (element) => ({
    tag: element.tag,
    text: decode(element.text).trim(),
    children: element.children.map(clean),
  });
  return clean(root.children[0]);
}

/** A temperature as the board writes it ("21.50", "-3.1"); null otherwise. */
export function parseTemperature(text) {
  const value = Number(
    String(text ?? '')
      .trim()
      .replace(',', '.'),
  );
  if (String(text ?? '').trim() === '' || !Number.isFinite(value)) return null;
  // 85 °C is the power-on value of a DS18B20 that was never converted.
  if (value < TEMPERATURE_RANGE.min || value > TEMPERATURE_RANGE.max || value === 85) return null;
  return value;
}

/**
 * The state of a board, from its status page.
 * @returns {{ relays: Array<{ id: number, energised: boolean }>,
 *   sensors: Array<{ id: string, name: string|null, temperature: number|null }> } | null}
 *   null when the page is not a KMtronic status page
 */
export function parseStatus(text) {
  const root = parseXml(text);
  if (!root || root.tag.toLowerCase() !== 'response') return null;
  const relays = new Map();
  const sensors = new Map();
  for (const child of root.children) {
    const relay = child.tag.match(/^relay(\d{1,2})$/i);
    if (relay) {
      const id = Number(relay[1]);
      if (id >= 1 && id <= MAX_RELAYS && /^[01]$/.test(child.text)) {
        relays.set(id, { id, energised: child.text === '1' });
      }
      continue;
    }
    const field = (name) =>
      child.children.find((element) => element.tag.toLowerCase() === name)?.text ?? null;
    const sensorId = field('id');
    if (sensorId !== null && field('temp') !== null) {
      // The 1-Wire ROM id: 16 hex digits, unique in the world (written
      // 28-FF... or 28:FF... by some tools).
      const id = sensorId.toLowerCase().replace(/[^0-9a-f]/g, '');
      if (/^[0-9a-f]{16}$/.test(id) && !sensors.has(id)) {
        sensors.set(id, {
          id,
          name: field('name') || null,
          temperature: parseTemperature(field('temp')),
        });
      }
    }
  }
  if (relays.size === 0 && sensors.size === 0) return null;
  return {
    relays: [...relays.values()].sort((a, b) => a.id - b.id),
    sensors: [...sensors.values()],
  };
}
