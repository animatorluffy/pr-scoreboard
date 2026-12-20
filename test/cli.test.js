import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DETAIL_LIMIT_WITHOUT_TOKEN, normalizeUser, parseArgs, run } from '../src/cli.js';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const API = 'https://api.github.com';

test('parseArgs reads the username and flags', () => {
  assert.deepEqual(parseArgs(['octo', '--goal', '100', '--since=2026-01-01', '--json']), {
    json: true,
    help: false,
    version: false,
    goal: '100',
    since: '2026-01-01',
    user: 'octo',
  });
});

test('normalizeUser accepts a name, @name or a profile link', () => {
  assert.equal(normalizeUser('octo-cat'), 'octo-cat');
  assert.equal(normalizeUser('@octo-cat'), 'octo-cat');
  assert.equal(normalizeUser('https://github.com/octo-cat/'), 'octo-cat');
  assert.equal(normalizeUser('not a user'), null);
});

function capture() {
  let text = '';
  return { stream: { write: (chunk) => (text += chunk), isTTY: false }, read: () => text };
}

function fakeGitHub(routes) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    // Exact match first; otherwise the longest "prefix*" route that fits.
    const key =
      Object.keys(routes).find((route) => url === route) ??
      Object.keys(routes)
        .filter((route) => route.endsWith('*') && url.startsWith(route.slice(0, -1)))
        .sort((a, b) => b.length - a.length)[0];
    if (!key) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => routes[key] };
  };
  return { fetchImpl, calls };
}

const searchUrl = (query) => `${API}/search/issues?q=${encodeURIComponent(query)}*`;
const base = 'author:octo type:pr -user:octo';
const openItem = (number, repo) => ({
  number,
  title: `Fix bug ${number}`,
  html_url: `https://github.com/${repo}/pull/${number}`,
  repository_url: `${API}/repos/${repo}`,
});
const pull = (extra = {}) => ({
  user: { login: 'octo', type: 'User' },
  head: { sha: 'sha1' },
  draft: false,
  mergeable_state: 'clean',
  comments: 0,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-06T00:00:00Z',
  ...extra,
});

function routesFor({ openCount = 2 } = {}) {
  const items = Array.from({ length: openCount }, (_, i) => openItem(100 + i, i === 0 ? 'acme/app' : 'acme/lib'));
  const routes = {
    [`${API}/users/octo`]: { login: 'octo' },
    [searchUrl(`${base} is:merged`)]: {
      total_count: 3,
      items: [{ ...openItem(7, 'acme/app'), pull_request: { merged_at: '2026-12-04T12:00:00Z' } }],
    },
    [searchUrl(`${base} is:open`)]: { total_count: openCount, items },
    [searchUrl(`${base} is:closed is:unmerged`)]: { total_count: 1, items: [] },
    [`${API}/repos/acme/app/pulls/100`]: pull({ mergeable_state: 'dirty' }),
  };
  for (const item of items.slice(1)) routes[`${API}/repos/acme/lib/pulls/${item.number}`] = pull();
  return routes;
}

test('the report shows the score, your turn and what waits on maintainers', async () => {
  const out = capture();
  const { fetchImpl } = fakeGitHub(routesFor());
  const code = await run(['octo', '--goal', '10'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW });
  const text = out.read();
  assert.equal(code, 0);
  assert.match(text, /Merged {3}3 \/ 10 {2}\[█{6}░{14}\] 30%/);
  assert.match(text, /Open {5}2/);
  assert.match(text, /Closed without merging {2}1/);
  assert.match(text, /Your turn \(1\)\n {2}! acme\/app #100 {2}Fix bug 100\n {6}Fix the merge conflicts/);
  assert.match(text, /Waiting on maintainers \(1\)\n {2}• acme\/lib #101 {2}Fix bug 101\n {6}Waiting for a review\. Opened 6 days ago\./);
  assert.match(text, /✓ acme\/app #7 {2}Fix bug 7 {2}\(3 days ago\)/);
});

test('--since is added to the searches, and --json prints JSON', async () => {
  const out = capture();
  const routes = routesFor();
  routes[searchUrl(`${base} is:merged merged:>=2026-12-01`)] = routes[searchUrl(`${base} is:merged`)];
  routes[searchUrl(`${base} is:closed is:unmerged closed:>=2026-12-01`)] = { total_count: 0, items: [] };
  const { fetchImpl, calls } = fakeGitHub(routes);
  await run(['octo', '--since', '2026-12-01', '--json'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW });
  const result = JSON.parse(out.read());
  assert.equal(result.merged.since, '2026-12-01');
  assert.equal(result.closedWithoutMerge, 0);
  assert.equal(result.open.yourTurn[0].code, 'conflicts');
  assert.ok(calls.some((url) => url.includes(encodeURIComponent('merged:>=2026-12-01'))));
});

test('without a token only the most recently updated pull requests are checked', async () => {
  const out = capture();
  const { fetchImpl, calls } = fakeGitHub(routesFor({ openCount: DETAIL_LIMIT_WITHOUT_TOKEN + 2 }));
  await run(['octo'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW });
  assert.match(out.read(), /Not checked \(2\)/);
  assert.equal(calls.filter((url) => /\/pulls\/\d+$/.test(url)).length, DETAIL_LIMIT_WITHOUT_TOKEN);

  const withToken = fakeGitHub(routesFor({ openCount: DETAIL_LIMIT_WITHOUT_TOKEN + 2 }));
  await run(['octo'], { stdout: capture().stream, stderr: capture().stream, env: { GITHUB_TOKEN: 't' }, fetchImpl: withToken.fetchImpl, now: NOW });
  assert.equal(withToken.calls.filter((url) => /\/pulls\/\d+$/.test(url)).length, DETAIL_LIMIT_WITHOUT_TOKEN + 2);
});

test('clear errors for a bad goal, a bad date and an unknown user', async () => {
  const out = capture();
  const { fetchImpl } = fakeGitHub({});
  assert.equal(await run(['octo', '--goal', 'lots'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl }), 1);
  assert.equal(await run(['octo', '--since', '31/12/2026'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl }), 1);
  assert.equal(await run(['ghost-user'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl }), 1);
  assert.match(out.read(), /--goal needs a whole number[\s\S]*--since needs a date[\s\S]*GitHub user "ghost-user" not found/);
});

test('--since rejects dates that do not exist', async () => {
  const out = capture();
  const { fetchImpl } = fakeGitHub({});
  assert.equal(await run(['octo', '--since', '2026-02-31'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl }), 1);
  assert.match(out.read(), /--since needs a date/);
});

test('recently merged is ordered by merge date, not by last activity', async () => {
  const out = capture();
  const routes = routesFor();
  routes[searchUrl(`${base} is:merged`)] = {
    total_count: 2,
    items: [
      { ...openItem(1, 'acme/old'), pull_request: { merged_at: '2026-06-01T12:00:00Z' } },
      { ...openItem(2, 'acme/new'), pull_request: { merged_at: '2026-12-06T12:00:00Z' } },
    ],
  };
  const { fetchImpl } = fakeGitHub(routes);
  await run(['octo', '--json'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW });
  assert.deepEqual(JSON.parse(out.read()).merged.recent.map((pr) => pr.number), [2, 1]);
});

test('a pull request GitHub refuses to show does not stop the report', async () => {
  const out = capture();
  const { fetchImpl: ok } = fakeGitHub(routesFor());
  const fetchImpl = async (url) => (url === `${API}/repos/acme/lib/pulls/101` ? { ok: false, status: 451, json: async () => ({}) } : ok(url));
  const code = await run(['octo'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW });
  assert.equal(code, 0);
  assert.match(out.read(), /acme\/lib #101 {2}Fix bug 101\n {6}Could not read this pull request\./);
});

test('an expired token gets a clear message', async () => {
  const out = capture();
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
  assert.equal(await run(['octo'], { stdout: out.stream, stderr: out.stream, env: { GITHUB_TOKEN: 'old' }, fetchImpl }), 1);
  assert.match(out.read(), /did not accept your GITHUB_TOKEN/);
});

test('no internet connection gets a plain message', async () => {
  const out = capture();
  const fetchImpl = async () => {
    throw new TypeError('fetch failed');
  };
  assert.equal(await run(['octo'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl }), 1);
  assert.match(out.read(), /Could not reach GitHub/);
});
