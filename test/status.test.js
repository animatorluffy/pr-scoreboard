import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isBot, pickNext, waitingOn } from '../src/status.js';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const user = (login, type = 'User') => ({ login, type });
const pr = (extra = {}) => ({
  user: user('me'),
  head: { sha: 'abc' },
  draft: false,
  mergeable_state: 'clean',
  created_at: '2026-12-01T12:00:00Z',
  updated_at: '2026-12-05T12:00:00Z',
  ...extra,
});
const review = (login, state, extra = {}) => ({
  user: user(login),
  state,
  body: '',
  commit_id: 'abc',
  submitted_at: '2026-12-03T12:00:00Z',
  ...extra,
});
const comment = (login, created_at = '2026-12-04T12:00:00Z', type = 'User') => ({ user: user(login, type), created_at });

const check = (input) => waitingOn({ now: NOW, ...input });

test('a fresh pull request with nothing else going on waits for a review', () => {
  const result = check({ pr: pr() });
  assert.equal(result.turn, 'maintainers');
  assert.equal(result.code, 'review');
  assert.equal(result.openedDaysAgo, 6);
  assert.deepEqual(result.notes, []);
});

test('an unsigned CLA comes first, from a commit status or a check', () => {
  const fromStatus = check({ pr: pr(), statuses: [{ context: 'license/cla', state: 'pending' }] });
  assert.equal(fromStatus.code, 'cla');
  assert.equal(fromStatus.turn, 'you');

  const fromCheck = check({ pr: pr(), checkRuns: [{ name: 'EasyCLA', status: 'completed', conclusion: 'action_required' }] });
  assert.equal(fromCheck.code, 'cla');

  const signed = check({ pr: pr(), statuses: [{ context: 'license/cla', state: 'success' }] });
  assert.equal(signed.code, 'review');
});

test('merge conflicts, then failing checks, are your turn', () => {
  assert.equal(check({ pr: pr({ mergeable_state: 'dirty' }) }).code, 'conflicts');

  const failing = check({
    pr: pr(),
    checkRuns: [
      { name: 'lint', status: 'completed', conclusion: 'failure' },
      { name: 'clang-format', status: 'completed', conclusion: 'success' },
    ],
    statuses: [{ context: 'ci/circleci', state: 'error' }],
  });
  assert.equal(failing.code, 'failing-checks');
  assert.match(failing.text, /lint, ci\/circleci/);
});

test('requested changes on the current code are your turn; after a new push they wait for the reviewer', () => {
  const onCurrent = check({ pr: pr(), reviews: [review('maintainer', 'CHANGES_REQUESTED')] });
  assert.equal(onCurrent.code, 'changes-requested');
  assert.match(onCurrent.text, /@maintainer asked for changes/);

  const afterPush = check({ pr: pr(), reviews: [review('maintainer', 'CHANGES_REQUESTED', { commit_id: 'old' })] });
  assert.equal(afterPush.turn, 'maintainers');
  assert.equal(afterPush.code, 're-review');
});

test('a later approval replaces an earlier change request from the same reviewer', () => {
  const result = check({
    pr: pr(),
    reviews: [
      review('maintainer', 'CHANGES_REQUESTED', { submitted_at: '2026-12-02T00:00:00Z' }),
      review('maintainer', 'APPROVED', { submitted_at: '2026-12-04T00:00:00Z' }),
    ],
  });
  assert.equal(result.code, 'approved');
  assert.match(result.text, /Approved by @maintainer/);
});

test('when a person (not a bot) commented last, it is your turn to reply', () => {
  const result = check({ pr: pr(), comments: [comment('me', '2026-12-02T00:00:00Z'), comment('maintainer', '2026-12-05T00:00:00Z')] });
  assert.equal(result.code, 'reply');
  assert.match(result.text, /@maintainer commented 2 days ago/);

  const youRepliedLast = check({ pr: pr(), comments: [comment('maintainer', '2026-12-02T00:00:00Z'), comment('me', '2026-12-05T00:00:00Z')] });
  assert.equal(youRepliedLast.code, 'review');
});

test('bots never count as a reply, even when they look like normal users', () => {
  const comments = [comment('CLAassistant'), comment('github-actions[bot]', undefined, 'Bot'), comment('codecov-commenter')];
  assert.equal(check({ pr: pr(), comments }).code, 'review');
  assert.equal(isBot(user('CLAassistant')), true);
  assert.equal(isBot(user('abbot')), false);
});

test('drafts are your turn', () => {
  assert.equal(check({ pr: pr({ draft: true }) }).code, 'draft');
});

test('notes: tests waiting for approval, running checks, and a nudge after 14 quiet days', () => {
  const waiting = check({ pr: pr(), workflowRuns: [{ name: 'CI', conclusion: 'action_required' }] });
  assert.match(waiting.notes[0], /Tests have not run yet/);

  const running = check({ pr: pr(), checkRuns: [{ name: 'test', status: 'in_progress', conclusion: null }] });
  assert.deepEqual(running.notes, ['Checks are still running.']);

  const quiet = check({ pr: pr({ updated_at: '2026-11-20T12:00:00Z' }) });
  assert.equal(quiet.idleDays, 17);
  assert.match(quiet.notes.at(-1), /No activity for 17 days/);

  const quietButYourTurn = check({ pr: pr({ updated_at: '2026-11-20T12:00:00Z', draft: true }) });
  assert.deepEqual(quietButYourTurn.notes, []);
});

test('a "Comment" review from a maintainer is your turn, with text or only line comments', () => {
  const withText = check({ pr: pr(), reviews: [review('maint', 'COMMENTED', { body: 'Could you rename this?' })] });
  assert.equal(withText.turn, 'you');
  assert.equal(withText.code, 'reply');
  const lineCommentsOnly = check({ pr: pr(), reviews: [review('maint', 'COMMENTED')] });
  assert.equal(lineCommentsOnly.code, 'reply');
  // Your own answer to the line comments hands it back to the maintainers.
  const answered = check({
    pr: pr(),
    reviews: [review('maint', 'COMMENTED'), review('me', 'COMMENTED', { submitted_at: '2026-12-04T12:00:00Z' })],
  });
  assert.equal(answered.turn, 'maintainers');
  // An approval with a message is still an approval.
  assert.equal(check({ pr: pr(), reviews: [review('maint', 'APPROVED', { body: 'Thanks!' })] }).code, 'approved');
});

test('known bot names match whole, so people with similar names are not bots', () => {
  assert.equal(isBot(user('stalewater')), false);
  assert.equal(isBot(user('welcomer')), false);
  assert.equal(isBot(user('codecov-commenter')), true);
  assert.equal(isBot(user('stale')), true);
});

test('a branch that is behind is your turn; approved but blocked still waits on maintainers', () => {
  const behind = check({ pr: pr({ mergeable_state: 'behind' }) });
  assert.equal(behind.turn, 'you');
  assert.equal(behind.code, 'behind');
  assert.match(behind.text, /Update branch/);

  const blocked = check({ pr: pr({ mergeable_state: 'blocked' }), reviews: [review('maint', 'APPROVED')] });
  assert.equal(blocked.turn, 'maintainers');
  assert.equal(blocked.code, 'approved-blocked');
  assert.match(blocked.text, /Approved by @maint, but the project's rules still block merging/);
});

test('a stale label gets a warning note; similar words do not', () => {
  const stale = check({ pr: pr({ labels: [{ name: 'bug' }, { name: 'Stale' }] }) });
  assert.ok(stale.notes.some((note) => /"Stale" label, so a bot may close it soon/.test(note)));
  const lifecycle = check({ pr: pr({ labels: [{ name: 'lifecycle/stale' }] }) });
  assert.ok(lifecycle.notes.some((note) => /lifecycle\/stale/.test(note)));
  const other = check({ pr: pr({ labels: [{ name: 'stalemate-fix' }] }) });
  assert.ok(!other.notes.some((note) => /label/.test(note)));
});

test('pickNext chooses the most urgent your-turn pull request, else the quietest one to nudge', () => {
  const entry = (number, extra) => ({ repo: 'a/b', number, url: `u${number}`, text: `t${number}`, ...extra });
  assert.equal(pickNext([entry(1, { turn: 'you', code: 'draft' }), entry(2, { turn: 'you', code: 'cla' })]).number, 2);
  const quiet = pickNext([entry(3, { turn: 'maintainers', idleDays: 20 }), entry(4, { turn: 'maintainers', idleDays: 30 }), entry(5, { turn: 'maintainers', idleDays: 2 })]);
  assert.equal(quiet.number, 4);
  assert.match(quiet.text, /Quiet for 30 days/);
  assert.equal(pickNext([entry(6, { turn: 'maintainers', idleDays: 2 })]), null);
});
