import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { escapeXml, renderCard } from '../src/card.js';
import { run } from '../src/cli.js';

const result = (extra = {}) => ({
  user: 'octo',
  merged: { count: 12, goal: 100, since: null, recent: [{ repo: 'acme/app', number: 7, title: 'Fix <b>', mergedDaysAgo: 1 }] },
  open: { count: 3 },
  closedWithoutMerge: 2,
  ...extra,
});

test('escapeXml makes text safe inside SVG', () => {
  assert.equal(escapeXml(`<a & "b">'`), '&lt;a &amp; &quot;b&quot;&gt;&apos;');
});

test('the card shows the score, the goal bar and recent merges', () => {
  const svg = renderCard(result());
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, />12</);
  assert.match(svg, / of 100 merged</);
  assert.match(svg, /3 open · 2 closed without merging/);
  assert.match(svg, /acme\/app #7/);
  assert.match(svg, /class="fill"/);
  assert.match(svg, /prefers-color-scheme: dark/);
});

test('the card has no goal bar without a goal, and no fill at zero', () => {
  assert.doesNotMatch(renderCard(result({ merged: { count: 0, goal: null, since: null, recent: [] } })), /class="track"/);
  assert.doesNotMatch(renderCard(result({ merged: { count: 0, goal: 10, since: null, recent: [] } })), /class="fill"/);
});

test('--card saves the SVG and skips the per-pull-request checks', async () => {
  const API = 'https://api.github.com';
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === `${API}/users/octo`) return { ok: true, status: 200, json: async () => ({ login: 'octo' }) };
    if (url.startsWith(`${API}/search/issues`)) {
      const open = url.includes('is%3Aopen');
      const items = open ? [{ number: 5, title: 'x', html_url: 'h', repository_url: `${API}/repos/acme/app` }] : [];
      return { ok: true, status: 200, json: async () => ({ total_count: open ? 1 : 4, items }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const file = join(mkdtempSync(join(tmpdir(), 'card-')), 'card.svg');
  let text = '';
  const stream = { write: (c) => (text += c), isTTY: false };
  const code = await run(['octo', '--goal', '100', '--card', file], { stdout: stream, stderr: stream, env: {}, fetchImpl });
  assert.equal(code, 0);
  assert.match(text, /Saved .*card\.svg: 4 of 100 merged, 1 open\./);
  assert.match(readFileSync(file, 'utf8'), /@octo · open-source pull requests/);
  assert.ok(!calls.some((url) => /\/pulls\/\d+$/.test(url)));

  assert.equal(await run(['octo', '--card', 'card.png'], { stdout: stream, stderr: stream, env: {}, fetchImpl }), 1);
  assert.match(text, /--card needs a file name ending in \.svg/);
});
