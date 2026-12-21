import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DETAIL_LIMIT_WITHOUT_TOKEN, normalizeUser, parseArgs, run } from '../src/cli.js';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const API = 'https://api.github.com';

test('parseArgs reads the username and flags', () => {
  assert.deepEqual(parseArgs(['octo', '--goal', '100', '--since=2026-01-01', '--json']), {
    json: true,
    help: false,
    version: false,
    setupCard: false,
    excludeOwners: [],
    goal: '100',
    since: '2026-01-01',
    user: 'octo',
  });
  const more = parseArgs(['octo', '--exclude-owner', 'work,corp', '--exclude-owner=lab', '--readme', 'README.md', '--setup-card']);
  assert.deepEqual(more.excludeOwners, ['work', 'corp', 'lab']);
  assert.equal(more.readme, 'README.md');
  assert.equal(more.setupCard, true);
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

test('"Do this next" names the most urgent pull request that waits on you', async () => {
  const out = capture();
  const routes = routesFor({ openCount: 3 });
  // #101 has a reply waiting; #100 has merge conflicts, which come first.
  routes[`${API}/repos/acme/lib/pulls/101`] = pull({ comments: 1 });
  routes[`${API}/repos/acme/lib/issues/101/comments*`] = [{ user: { login: 'maint', type: 'User' }, created_at: '2026-12-06T00:00:00Z' }];
  const { fetchImpl } = fakeGitHub(routes);
  await run(['octo'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW });
  assert.match(out.read(), /Do this next: acme\/app #100\n {2}Fix the merge conflicts/);
});

test('three or more open pull requests in one project get a PR limit note', async () => {
  const out = capture();
  const routes = routesFor({ openCount: 4 });
  const { fetchImpl } = fakeGitHub(routes);
  await run(['octo', '--json'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW });
  const result = JSON.parse(out.read());
  const lib = [...result.open.yourTurn, ...result.open.waiting].filter((pr) => pr.repo === 'acme/lib');
  assert.equal(lib.length, 3);
  assert.ok(lib.every((pr) => pr.notes.some((note) => /3 open pull requests in this project/.test(note))));
  const app = result.open.yourTurn.find((pr) => pr.repo === 'acme/app');
  assert.ok(!app.notes.some((note) => /open pull requests in this project/.test(note)));
});

test('--exclude-owner leaves those projects out of every search', async () => {
  const { fetchImpl, calls } = fakeGitHub({});
  const out = capture();
  await run(['octo', '--exclude-owner', 'work,corp'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW });
  const searches = calls.filter((url) => url.includes('/search/issues'));
  assert.equal(searches.length, 0); // unknown user: stops before searching
  const routes = routesFor();
  const ok = fakeGitHub(
    Object.fromEntries(Object.entries(routes).map(([url, body]) => [url.replace(encodeURIComponent(base), encodeURIComponent(`${base} -user:work -user:corp`)), body])),
  );
  const code = await run(['octo', '--exclude-owner', 'work,corp'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl: ok.fetchImpl, now: NOW });
  assert.equal(code, 0);
  assert.equal(ok.calls.filter((url) => url.includes(encodeURIComponent('-user:work -user:corp'))).length, 3);
  assert.equal(await run(['octo', '--exclude-owner', 'not a name'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl }), 1);
  assert.match(out.read(), /--exclude-owner needs a GitHub user or organization name/);
});

test('--readme writes the merged list between the markers and skips the checks', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'readme-'));
  writeFileSync(join(dir, 'README.md'), '# Hi\n\n<!-- pr-scoreboard:start -->\nold\n<!-- pr-scoreboard:end -->\n\nBye\n');
  const out = capture();
  const { fetchImpl, calls } = fakeGitHub(routesFor());
  const code = await run(['octo', '--goal', '100', '--readme', 'README.md'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW, cwd: dir });
  assert.equal(code, 0);
  const text = readFileSync(join(dir, 'README.md'), 'utf8');
  assert.match(text, /^# Hi\n\n<!-- pr-scoreboard:start -->\n\*\*3 merged pull requests\*\* to other people's open-source projects \(goal: 100\)/);
  assert.match(text, /- \[acme\/app \\#7\]\(https:\/\/github\.com\/acme\/app\/pull\/7\): Fix bug 7 \(2026-12-04\)/);
  assert.match(text, /<!-- pr-scoreboard:end -->\n\nBye\n$/);
  assert.doesNotMatch(text, /old/);
  assert.ok(!calls.some((url) => /\/pulls\/\d+$/.test(url)));
  assert.match(out.read(), /Updated README\.md: 3 merged\./);

  writeFileSync(join(dir, 'NOMARK.md'), '# Hi\n');
  assert.equal(await run(['octo', '--readme', 'NOMARK.md'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW, cwd: dir }), 1);
  assert.match(out.read(), /has no place for the list yet/);
  assert.equal(readFileSync(join(dir, 'NOMARK.md'), 'utf8'), '# Hi\n');
});

test('--setup-card writes the workflow with your options, once, inside a repository', async () => {
  const out = capture();
  const outside = mkdtempSync(join(tmpdir(), 'setup-'));
  assert.equal(await run(['--setup-card'], { stdout: out.stream, stderr: out.stream, env: {}, cwd: outside }), 1);
  assert.match(out.read(), /inside your profile repository/);

  const repo = mkdtempSync(join(tmpdir(), 'setup-'));
  mkdirSync(join(repo, '.git'));
  const fetchImpl = async () => {
    throw new Error('setup needs no network');
  };
  const args = ['--setup-card', '--goal', '100', '--since', '2026-01-01', '--readme', 'README.md'];
  assert.equal(await run(args, { stdout: out.stream, stderr: out.stream, env: {}, cwd: repo, fetchImpl }), 0);
  const file = join(repo, '.github/workflows/pr-scoreboard.yml');
  assert.ok(existsSync(file));
  const yaml = readFileSync(file, 'utf8');
  assert.match(yaml, /npx -y pr-scoreboard@latest \$\{\{ github\.repository_owner \}\} --goal 100 --since 2026-01-01 --card pr-scoreboard\.svg --readme README\.md/);
  assert.match(yaml, /GITHUB_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.match(yaml, /git add pr-scoreboard\.svg README\.md/);
  assert.match(out.read(), /Run workflow[\s\S]*\[!\[My open-source pull requests\]\(pr-scoreboard\.svg\)\][\s\S]*<!-- pr-scoreboard:start -->/);

  assert.equal(await run(['--setup-card'], { stdout: out.stream, stderr: out.stream, env: {}, cwd: repo, fetchImpl }), 1);
  assert.match(out.read(), /already exists/);
});

test('the README list keeps Windows line endings', async () => {
  const { replaceSection } = await import('../src/readme.js');
  const out = replaceSection('a\r\n<!-- pr-scoreboard:start -->\r\n<!-- pr-scoreboard:end -->\r\n', 'one\ntwo');
  assert.equal(out, 'a\r\n<!-- pr-scoreboard:start -->\r\none\r\ntwo\r\n<!-- pr-scoreboard:end -->\r\n');
});

test('unknown options, options without a value and extra words stop with a message', async () => {
  const { fetchImpl, calls } = fakeGitHub(routesFor());
  const cases = [
    [['octo', '--jsno'], /Unknown option: --jsno/],
    [['--goall', '100', 'octo'], /Unknown option: --goall/],
    [['octo', '--card'], /--card needs a value/],
    [['octo', '--goal', '--json'], /--goal needs a value/],
    [['octo', 'other'], /not sure what to do with: other/],
  ];
  for (const [args, expected] of cases) {
    const out = capture();
    assert.equal(await run(args, { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW }), 1, args.join(' '));
    assert.match(out.read(), expected);
  }
  assert.equal(calls.length, 0, 'nothing is fetched before the options are checked');
  // A negative number is a value, so it gets the --goal message.
  const out = capture();
  assert.equal(await run(['octo', '--goal', '-5'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW }), 1);
  assert.match(out.read(), /--goal needs a whole number/);
});

test('--card makes missing folders, and --readme refuses a folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'card-'));
  const { fetchImpl } = fakeGitHub(routesFor());
  const out = capture();
  assert.equal(await run(['octo', '--card', 'images/sub/card.svg'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW, cwd: dir }), 0);
  assert.ok(existsSync(join(dir, 'images/sub/card.svg')));
  assert.equal(await run(['octo', '--readme', '.'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW, cwd: dir }), 1);
  assert.match(out.read(), /\. is a folder \(give the README file/);
});

test('--setup-card quotes file names with spaces and uses a username you give', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'setup-'));
  mkdirSync(join(repo, '.git'));
  const out = capture();
  assert.equal(await run(['some-one', '--setup-card', '--card', 'my card.svg', '--readme', 'README #1.md'], { stdout: out.stream, stderr: out.stream, env: {}, cwd: repo }), 0);
  const yaml = readFileSync(join(repo, '.github/workflows/pr-scoreboard.yml'), 'utf8');
  assert.match(yaml, /run: \|\n\s+npx -y pr-scoreboard@latest some-one --card 'my card\.svg' --readme 'README #1\.md'\n/);
  assert.match(yaml, /git add 'my card\.svg' 'README #1\.md'/);
  assert.match(out.read(), /\(my%20card\.svg\)\]/);
});

test('the card title fits a long username', async () => {
  const { renderCard } = await import('../src/card.js');
  const result = { user: 'a'.repeat(39), merged: { count: 1, goal: null, since: null, recent: [] }, open: { count: 0 }, closedWithoutMerge: 0 };
  const title = renderCard(result).match(/class="title">([^<]*)</)[1];
  assert.ok(title.length <= 50, title);
  assert.equal(renderCard({ ...result, user: 'octo' }).match(/class="title">([^<]*)</)[1], '@octo · open-source pull requests');
});

test('a profile link with ?tab= works, an organization is refused, and a future --since is refused', async () => {
  const { normalizeUser } = await import('../src/cli.js');
  assert.equal(normalizeUser('https://github.com/octo?tab=repositories'), 'octo');
  assert.equal(normalizeUser('github.com/octo#top'), 'octo');
  const routes = routesFor();
  routes[`${API}/users/acme`] = { login: 'acme', type: 'Organization' };
  const { fetchImpl, calls } = fakeGitHub(routes);
  const out = capture();
  assert.equal(await run(['acme'], { stdout: out.stream, stderr: out.stream, env: {}, fetchImpl, now: NOW }), 1);
  assert.match(out.read(), /"acme" is an organization/);
  assert.ok(!calls.some((url) => url.includes('/search/')), 'no searches for an organization');
  const later = capture();
  assert.equal(await run(['octo', '--since', '2099-01-01'], { stdout: later.stream, stderr: later.stream, env: {}, fetchImpl, now: NOW }), 1);
  assert.match(later.read(), /in the future/);
});

test('--json with --card prints only JSON on stdout, and a missing README is caught before any request', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'json-'));
  const { fetchImpl, calls } = fakeGitHub(routesFor());
  const out = capture();
  const err = capture();
  assert.equal(await run(['octo', '--card', 'c.svg', '--json'], { stdout: out.stream, stderr: err.stream, env: {}, fetchImpl, now: NOW, cwd: dir }), 0);
  assert.equal(JSON.parse(out.read()).merged.count, 3);
  assert.match(err.read(), /Saved c\.svg/);
  const before = calls.length;
  const miss = capture();
  assert.equal(await run(['octo', '--card', 'd.svg', '--readme', 'NOPE.md'], { stdout: miss.stream, stderr: miss.stream, env: {}, fetchImpl, now: NOW, cwd: dir }), 1);
  assert.match(miss.read(), /NOPE\.md not found/);
  assert.equal(calls.length, before, 'nothing fetched');
  assert.ok(!existsSync(join(dir, 'd.svg')), 'no card written');
});
