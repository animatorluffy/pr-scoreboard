// Decides what an open pull request is waiting on: you (the author), or
// the maintainers. The checks run in order, and the first one that applies
// becomes the main answer. Extra facts go in `notes`.

const DAY = 24 * 60 * 60 * 1000;
export const NUDGE_DAYS = 14;

// Some bots (like CLAassistant) are normal GitHub accounts, so names count too.
// The known names must match whole (or before a "-" or "_"), so a person called
// "stalewater" or "welcomer" is not taken for a bot.
const BOT_NAME =
  /\[bot\]$|(?:^|[-_])bot$|^(?:claassistant|cla-assistant|codecov|netlify|vercel|github-actions|dependabot|renovate|coderabbitai|sonarcloud|changeset-bot|linux-foundation-easycla|easycla|allcontributors|stale|welcome|mergify|socket-security|pkg-pr-new|cloudflare-workers-and-pages)(?:$|[-_])/i;

export const isBot = (user) => !user || user.type === 'Bot' || BOT_NAME.test(user.login ?? '');

const CLA_NAME = /(?:^|[^a-z])cla(?:[^a-z]|$)|contributor license|easycla|cla-assistant/i;
const FAILED_CHECK = new Set(['failure', 'timed_out', 'startup_failure']);
// A CLA app marks its check "action required" until you sign.
const CLA_NOT_DONE = new Set(['failure', 'timed_out', 'action_required']);
const FAILED_STATUS = new Set(['failure', 'error']);
// Labels that stale bots add before they close a pull request.
const STALE_LABEL = /(?:^|[^a-z])(?:stale|inactive|no[- ]?activity)(?:[^a-z]|$)/i;

const daysSince = (date, now) => (date ? Math.max(0, Math.floor((now - Date.parse(date)) / DAY)) : null);
const unique = (list) => [...new Set(list)];

function latestReviewStates(reviews, author) {
  const byReviewer = new Map();
  for (const review of [...reviews].sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at))) {
    const login = review.user?.login;
    if (!login || login === author || isBot(review.user)) continue;
    // A plain comment does not cancel an earlier approval or change request.
    if (!['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) continue;
    byReviewer.set(login, review);
  }
  return [...byReviewer.values()].filter((review) => review.state !== 'DISMISSED');
}

function lastHumanMessage(comments, reviews, author) {
  const messages = [
    ...comments.map((c) => ({ user: c.user, date: c.created_at, url: c.html_url })),
    // A "Comment" review can hold only line comments, with no text of its own.
    ...reviews
      .filter((r) => r.body || r.state === 'CHANGES_REQUESTED' || r.state === 'COMMENTED')
      .map((r) => ({ user: r.user, date: r.submitted_at, url: r.html_url, review: r.state })),
  ].filter((m) => m.date && !isBot(m.user));
  messages.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const last = messages.at(-1);
  return last ? { ...last, login: last.user.login, byAuthor: last.user.login === author } : null;
}

export function waitingOn({ pr, reviews = [], comments = [], statuses = [], checkRuns = [], workflowRuns = [], now = Date.now() }) {
  const author = pr.user?.login;
  const headSha = pr.head?.sha;
  const notes = [];

  const claStatus = statuses.find((s) => CLA_NAME.test(s.context ?? '') && s.state !== 'success');
  const claCheck = checkRuns.find((c) => CLA_NAME.test(c.name ?? '') && CLA_NOT_DONE.has(c.conclusion));
  const failedChecks = unique([
    ...checkRuns.filter((c) => FAILED_CHECK.has(c.conclusion) && !CLA_NAME.test(c.name ?? '')).map((c) => c.name),
    ...statuses.filter((s) => FAILED_STATUS.has(s.state) && !CLA_NAME.test(s.context ?? '')).map((s) => s.context),
  ]);
  const runningChecks =
    checkRuns.some((c) => c.status === 'queued' || c.status === 'in_progress') ||
    statuses.some((s) => s.state === 'pending' && !CLA_NAME.test(s.context ?? ''));
  const awaitingApproval = unique(workflowRuns.filter((r) => r.conclusion === 'action_required').map((r) => r.name));

  const decided = latestReviewStates(reviews, author);
  const changesRequested = decided.filter((r) => r.state === 'CHANGES_REQUESTED');
  const changesOnCurrentCode = changesRequested.filter((r) => !r.commit_id || r.commit_id === headSha);
  const approvals = decided.filter((r) => r.state === 'APPROVED');
  const lastMessage = lastHumanMessage(comments, reviews, author);

  const you = (code, text) => ({ turn: 'you', code, text });
  const them = (code, text) => ({ turn: 'maintainers', code, text });
  const names = (list) => unique(list.map((r) => `@${r.user.login}`)).join(', ');

  let result;
  if (claStatus || claCheck) {
    result = you('cla', `Sign the CLA (the "${claStatus?.context ?? claCheck.name}" check is not passing).`);
  } else if (pr.mergeable_state === 'dirty') {
    result = you('conflicts', 'Fix the merge conflicts: your branch clashes with newer changes in the project.');
  } else if (failedChecks.length) {
    result = you('failing-checks', `Fix the failing checks: ${failedChecks.slice(0, 4).join(', ')}${failedChecks.length > 4 ? ', ...' : ''}.`);
  } else if (changesOnCurrentCode.length) {
    result = you('changes-requested', `${names(changesOnCurrentCode)} asked for changes. Make them, push, and reply.`);
  } else if (lastMessage && !lastMessage.byAuthor && (!lastMessage.review || lastMessage.review === 'COMMENTED')) {
    result = you('reply', `@${lastMessage.login} commented ${ago(daysSince(lastMessage.date, now))}. Reply to them.`);
  } else if (pr.mergeable_state === 'behind') {
    result = you('behind', 'Update your branch: the project only merges branches that include its latest changes. Click "Update branch" on the pull request page.');
  } else if (pr.draft) {
    result = you('draft', 'It is still a draft. Mark it "Ready for review" when it is done.');
  } else if (approvals.length && !changesRequested.length && pr.mergeable_state === 'blocked') {
    result = them('approved-blocked', `Approved by ${names(approvals)}, but the project's rules still block merging (often it needs another approval).`);
  } else if (approvals.length && !changesRequested.length) {
    result = them('approved', `Approved by ${names(approvals)}. Waiting for someone to merge it.`);
  } else if (changesRequested.length) {
    result = them('re-review', `You pushed changes after ${names(changesRequested)} asked for them. Waiting for another look.`);
  } else {
    result = them('review', 'Waiting for a review.');
  }

  if (awaitingApproval.length) {
    notes.push('Tests have not run yet: a maintainer has to approve running them first (normal for first-time contributors).');
  } else if (runningChecks) {
    notes.push('Checks are still running.');
  }

  const staleLabel = (pr.labels ?? []).map((label) => label?.name ?? '').find((name) => STALE_LABEL.test(name));
  if (staleLabel) {
    notes.push(`It has the "${staleLabel}" label, so a bot may close it soon. Leave a short comment if you still want it merged.`);
  }

  const idleDays = daysSince(pr.updated_at, now);
  if (result.turn === 'maintainers' && idleDays >= NUDGE_DAYS) {
    notes.push(`No activity for ${idleDays} days. A short, polite "Is there anything I can do to help get this reviewed?" comment is OK.`);
  }

  return {
    ...result,
    notes,
    openedDaysAgo: daysSince(pr.created_at, now),
    idleDays,
    lastMessage: lastMessage ? { user: lastMessage.login, date: lastMessage.date, url: lastMessage.url } : null,
  };
}

export const ago = (days) => (days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`);

// What to do first, when several pull requests wait on you.
const URGENCY = ['cla', 'conflicts', 'failing-checks', 'changes-requested', 'reply', 'behind', 'draft'];

// The single most useful next step: the most urgent pull request that waits
// on you, or else one that has waited long enough for a polite nudge.
export function pickNext(checked) {
  const rank = (pr) => (URGENCY.includes(pr.code) ? URGENCY.indexOf(pr.code) : URGENCY.length);
  const mine = checked.filter((pr) => pr.turn === 'you');
  if (mine.length) {
    const pr = [...mine].sort((a, b) => rank(a) - rank(b))[0];
    return { repo: pr.repo, number: pr.number, url: pr.url, text: pr.text };
  }
  const quiet = checked
    .filter((pr) => pr.turn === 'maintainers' && pr.idleDays >= NUDGE_DAYS)
    .sort((a, b) => b.idleDays - a.idleDays)[0];
  if (quiet) {
    return { repo: quiet.repo, number: quiet.number, url: quiet.url, text: `Quiet for ${quiet.idleDays} days. A short, polite comment asking if you can help get it reviewed is OK.` };
  }
  return null;
}
