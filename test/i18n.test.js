// -----------------------------------------------------------------------------
// Every text shown to the user exists in the four languages of the Gladys
// interface (en, fr, de, es), is not empty, fits where it is shown, and the
// German one says "du" (the register chosen for guim31's integrations).
//
// The manifest is walked whole: any object carrying a language key is a
// multi-language text. The code texts all live in src/i18n.js, and a scan of
// the sources makes sure none is written anywhere else. The four user docs
// (docs/<lang>.md) must have the same sections.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import {
  COMMAND_TEXT,
  DEVICE_NAMES,
  ERROR_TEXT,
  FEATURE_NAMES,
  LANGUAGES,
  MESSAGES,
  STATE_TEXT,
  WIDGET_MESSAGES,
  WIDGET_TEXT,
  errorOf,
} from '../src/i18n.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const manifest = JSON.parse(await read('../gladys-assistant-integration.json'));

const LANGUAGE_KEYS = new Set(['en', 'fr', 'de', 'es', 'it', 'nl', 'pt', 'pl']);
// The formal German address, capitalized ("Sie", "Ihr"...): never, German
// says "du". Lowercase "sie"/"ihr" (they, her) stay allowed.
const FORMAL_GERMAN = /\b(Sie|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres|Ihnen)\b/;

/**
 * Check one multi-language object.
 * @param {object} text
 * @param {string} path where it was found, for the messages
 * @param {number} max the bound, in characters per language
 */
function checkText(text, path, max) {
  assert.deepEqual(Object.keys(text).sort(), [...LANGUAGES].sort(), `${path}: en, fr, de, es`);
  for (const lang of LANGUAGES) {
    const value = text[lang];
    assert.equal(typeof value, 'string', `${path}.${lang} is a string`);
    assert.ok(value.trim().length > 0, `${path}.${lang} is empty`);
    assert.ok(value.length <= max, `${path}.${lang} is ${value.length} characters, ${max} max`);
  }
  assert.doesNotMatch(text.de, FORMAL_GERMAN, `${path}.de must say "du"`);
}

/** The bound of a manifest text, from where it sits. */
function manifestBound(path) {
  if (path === 'description') return 100;
  if (/^widgets\[\d+\]\.label$/.test(path)) return 30;
  if (/^widgets\[\d+\]\.description$/.test(path)) return 100;
  if (/\.label$/.test(path)) return 60;
  return 400;
}

/** Every multi-language object of a JSON tree, with its path. */
function* multiLanguageObjects(node, path = '') {
  if (Array.isArray(node)) {
    for (const [index, item] of node.entries()) {
      yield* multiLanguageObjects(item, `${path}[${index}]`);
    }
    return;
  }
  if (node === null || typeof node !== 'object') return;
  if (Object.keys(node).some((key) => LANGUAGE_KEYS.has(key))) {
    yield [path, node];
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    yield* multiLanguageObjects(value, path ? `${path}.${key}` : key);
  }
}

test('every multi-language text of the manifest has en, fr, de and es', () => {
  const found = [...multiLanguageObjects(manifest)];
  // Guard against a walk that silently finds nothing.
  assert.ok(found.length >= 40, `only ${found.length} texts found in the manifest`);
  for (const [path, text] of found) {
    checkText(text, path, manifestBound(path));
  }
});

test('device and feature names, states, commands: four languages, short', () => {
  checkText(DEVICE_NAMES.relay('KMtronic 3', 32), 'DEVICE_NAMES.relay', 60);
  checkText(DEVICE_NAMES.sensor('KMtronic 3', 'abcd'), 'DEVICE_NAMES.sensor', 60);
  for (const [key, name] of Object.entries(FEATURE_NAMES)) {
    checkText(name, `FEATURE_NAMES.${key}`, 40);
  }
  // Status values and widget form options.
  for (const [key, text] of Object.entries(STATE_TEXT)) {
    checkText(text, `STATE_TEXT.${key}`, 24);
  }
  for (const [key, text] of Object.entries(COMMAND_TEXT)) {
    checkText(text, `COMMAND_TEXT.${key}`, 24);
  }
});

test('widget texts: tile, button and status labels within the SDK bounds', () => {
  for (const [key, text] of Object.entries(WIDGET_TEXT)) {
    checkText(text, `WIDGET_TEXT.${key}`, 24);
  }
  for (const [key, text] of Object.entries(WIDGET_MESSAGES)) {
    checkText(text, `WIDGET_MESSAGES.${key}`, 300);
  }
});

test('connection status and action messages, built with values as long as real ones', () => {
  const name = 'x'.repeat(40);
  for (const key of [
    'notConfigured',
    'invalidHost',
    'invalidInverted',
    'unknownRelay',
    'unknownCommand',
    'invalidDuration',
    'stopping',
  ]) {
    checkText(MESSAGES[key], `MESSAGES.${key}`, 200);
  }
  for (const kind of Object.keys(ERROR_TEXT)) {
    checkText(errorOf(name, kind), `errorOf ${kind}`, 200);
    checkText(MESSAGES.commandFailed(name, kind), `MESSAGES.commandFailed ${kind}`, 200);
  }
  checkText(MESSAGES.found({ name, relays: 8, sensors: 4 }), 'MESSAGES.found', 300);
  checkText(MESSAGES.notConfirmed(name), 'MESSAGES.notConfirmed', 200);
  // A toast is cut at 200 characters.
  for (const command of ['on', 'off', 'pulse']) {
    checkText(MESSAGES.done(name, command, 3600), `MESSAGES.done ${command}`, 200);
  }
});

test('no multi-language text is written outside src/i18n.js', async () => {
  const sources = ['../index.js'];
  for (const dir of ['../src/', '../src/kmtronic/']) {
    for (const entry of await readdir(new URL(dir, import.meta.url), { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.js') && entry.name !== 'i18n.js') {
        sources.push(`${dir}${entry.name}`);
      }
    }
  }
  assert.ok(sources.length >= 8, 'every source file is scanned');
  for (const path of sources) {
    const source = await read(path);
    assert.doesNotMatch(
      source,
      /\b(en|fr|de|es)\s*:\s*['"`]/,
      `${path} writes a text by hand: move it to src/i18n.js`,
    );
  }
});

/** The outline of a Markdown doc: the level of each heading, in order. */
function outline(markdown) {
  return markdown
    .split('\n')
    .filter((line) => /^#{1,3} /.test(line))
    .map((line) => line.match(/^#+/)[0].length);
}

test('the four user docs exist and have the same sections', async () => {
  const docs = {};
  for (const lang of LANGUAGES) {
    docs[lang] = await read(`../docs/${lang}.md`);
  }
  const reference = outline(docs.en);
  assert.ok(reference.filter((level) => level === 2).length >= 8, 'en: at least 8 sections');
  for (const lang of LANGUAGES) {
    assert.deepEqual(outline(docs[lang]), reference, `docs/${lang}.md: same sections as en`);
    assert.ok(docs[lang].length >= 3000, `docs/${lang}.md is complete`);
    // Developed without the hardware: said in every language.
    assert.match(docs[lang], /KMtronic/);
    assert.match(docs[lang], /feedback|retours|Rückmeldungen|comentarios/i);
  }
  assert.doesNotMatch(docs.de, FORMAL_GERMAN, 'docs/de.md must say "du"');
});

test('the checks catch a missing language and the formal German address', () => {
  assert.throws(() => checkText({ en: 'Play', fr: 'Lecture', de: 'Abspielen' }, 'x', 24));
  assert.throws(() => checkText({ en: 'a', fr: 'a', de: 'a', es: '' }, 'x', 24));
  assert.throws(() => checkText({ en: 'a', fr: 'a', de: 'a'.repeat(25), es: 'a' }, 'x', 24));
  assert.throws(() =>
    checkText({ en: 'a', fr: 'a', de: 'Geben Sie Ihre IP-Adresse ein', es: 'a' }, 'x', 60),
  );
  checkText({ en: 'a', fr: 'a', de: 'Gib deine IP-Adresse ein', es: 'a' }, 'x', 60);
  assert.notDeepEqual(outline('# A\n## B\n## C'), outline('# A\n## B\n### C'));
});
