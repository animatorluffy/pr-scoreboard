import { readFileSync, writeFileSync } from 'node:fs';
import { renderCard } from './card.js';
import { createClient, GitHubError, repoFromApiUrl } from './github.js';
import { ago, waitingOn } from './status.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const HELP = `pr-scoreboard ${version}

See your pull requests to other people's GitHub projects: how many got
merged, and what each open one is waiting on (a review, failing tests,
the CLA, or your reply).

Usage:
  pr-scoreboard <github-username>
  pr-scoreboard <github-username> --goal 100 --since 2026-01-01
  pr-scoreboard <github-username> --goal 100 --card scoreboard.svg

Options:
  --goal <n>         show progress toward a number of merged pull requests
  --since <date>     count merged and closed pull requests only from this date (YYYY-MM-DD)
  --card <file>      save a card (SVG picture) for your GitHub profile README
                     instead of printing the report
  --json             print the result as JSON
  -h, --help         show this help
  -v, --version      show the version

Without a token, GitHub allows 60 requests an hour, so only your 8 most
recently updated open pull requests are checked. Set GITHUB_TOKEN to check
all of them. With GITHUB_TOKEN set, you can leave out the username.`;

// Each open pull request needs about 6 requests. Without a token GitHub
// allows 60 an hour, so only the most recently updated ones are checked.
export const DETAIL_LIMIT_WITHOUT_TOKEN = 8;
const RECENT_MERGED = 5;

export function parseArgs(argv) {
  const options = { json: false, help: false, version: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg === '-v' || arg === '--version') options.version = true;
    else if (arg === '--goal') options.goal = argv[++i];
    else if (arg.startsWith('--goal=')) options.goal = arg.slice('--goal='.length);
    else if (arg === '--card') options.card = argv[++i];
    else if (arg.startsWith('--card=')) options.card = arg.slice('--card='.length);
    else if (arg === '--since') options.since = argv[++i];
    else if (arg.startsWith('--since=')) options.since = arg.slice('--since='.length);
    else rest.push(arg);
  }
  options.user = rest[0];
  return options;
}

export function normalizeUser(input) {
  const text = String(input ?? '').trim();
  const fromUrl = text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+)\/?$/i);
  const login = fromUrl ? fromUrl[1] : text.replace(/^@/, '');
  return /^[a-z\d](?:[a-z\d-]{0,38})$/i.test(login) ? login : null;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function painter(enabled) {
  const codes = { red: 31, green: 32, yellow: 33, dim: 2, bold: 1 };
  return (color, text) => (enabled ? `\x1b[${codes[color]}m${text}\x1b[0m` : text);
}

const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function progressBar(count, goal, width = 20) {
  const filled = Math.min(width, Math.round((count / goal) * width));
  return `[${'█'.repeat(filled)}${'░'.repeat(width - filled)}]`;
}

function renderPR(pr, paint, mark, markColor) {
  const lines = [`  ${paint(markColor, mark)} ${paint('bold', `${pr.repo} #${pr.number}`)}  ${shorten(pr.title, 60)}`];
  const opened = pr.openedDaysAgo === null ? '' : ` Opened ${ago(pr.openedDaysAgo)}.`;
  lines.push(`      ${pr.text}${pr.turn === 'maintainers' ? opened : ''}`);
  for (const note of pr.notes) lines.push(paint('dim', `      • ${note}`));
  lines.push(paint('dim', `      ${pr.url}`));
  return lines;
}

export function render(result, paint) {
  const { user, merged, open, closedWithoutMerge } = result;
  const lines = [`${paint('bold', `@${user}`)}: pull requests to other people's projects`, ''];

  const since = merged.since ? paint('dim', `  (since ${merged.since})`) : '';
  if (merged.goal) {
    const percent = Math.floor((merged.count / merged.goal) * 100);
    lines.push(`  Merged   ${paint('green', paint('bold', `${merged.count} / ${merged.goal}`))}  ${progressBar(merged.count, merged.goal)} ${percent}%${since}`);
  } else {
    lines.push(`  Merged   ${paint('green', paint('bold', String(merged.count)))}${since}`);
  }
  lines.push(`  Open     ${paint('bold', String(open.count))}`);
  lines.push(`  Closed without merging  ${closedWithoutMerge}${since}`);

  lines.push('', paint('yellow', paint('bold', `Your turn (${open.yourTurn.length})`)));
  if (!open.yourTurn.length) lines.push(paint('dim', '  Nothing for you to do right now.'));
  for (const pr of open.yourTurn) lines.push(...renderPR(pr, paint, '!', 'yellow'));

  lines.push('', paint('bold', `Waiting on maintainers (${open.waiting.length})`));
  if (!open.waiting.length) lines.push(paint('dim', '  None.'));
  for (const pr of open.waiting) lines.push(...renderPR(pr, paint, '•', 'dim'));

  if (open.unchecked.length) {
    lines.push('', paint('bold', `Not checked (${open.unchecked.length})`));
    lines.push(paint('dim', `  Without a GitHub token only the ${DETAIL_LIMIT_WITHOUT_TOKEN} most recently updated pull requests are checked.`));
    lines.push(paint('dim', '  Set GITHUB_TOKEN to check all of them.'));
    for (const pr of open.unchecked) lines.push(`  - ${pr.repo} #${pr.number}  ${shorten(pr.title, 60)}`);
  }
  if (open.count > open.listed) {
    lines.push('', paint('dim', `Showing the ${open.listed} most recently updated of ${open.count} open pull requests.`));
  }

  lines.push('', paint('bold', 'Recently merged'));
  if (!merged.recent.length) lines.push(paint('dim', '  None yet. Keep going!'));
  for (const pr of merged.recent) {
    const when = pr.mergedDaysAgo === null ? '' : paint('dim', `  (${ago(pr.mergedDaysAgo)})`);
    lines.push(`  ${paint('green', '✓')} ${pr.repo} #${pr.number}  ${shorten(pr.title, 60)}${when}`);
  }
  return lines.join('\n');
}

export async function run(
  argv,
  { stdout = process.stdout, stderr = process.stderr, env = process.env, fetchImpl = globalThis.fetch, now = Date.now() } = {},
) {
  const options = parseArgs(argv);
  if (options.version) {
    stdout.write(`${version}\n`);
    return 0;
  }
  if (options.help) {
    stdout.write(`${HELP}\n`);
    return 0;
  }

  let goal;
  if (options.goal !== undefined) {
    goal = Number(options.goal);
    if (!Number.isInteger(goal) || goal < 1) {
      stderr.write('--goal needs a whole number, for example --goal 100\n');
      return 1;
    }
  }
  const since = options.since;
  // Date.parse accepts 2026-02-31 (as 3 March), so check the date reads back the same.
  const realDate = (text) => !Number.isNaN(Date.parse(text)) && new Date(text).toISOString().slice(0, 10) === text;
  if (since !== undefined && !(/^\d{4}-\d{2}-\d{2}$/.test(since) && realDate(since))) {
    stderr.write('--since needs a date like 2026-01-31\n');
    return 1;
  }

  if (options.card !== undefined && !/\.svg$/i.test(options.card)) {
    stderr.write('--card needs a file name ending in .svg, for example --card scoreboard.svg\n');
    return 1;
  }

  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  const client = createClient({ token, fetchImpl });

  try {
    let login;
    if (options.user) {
      const normalized = normalizeUser(options.user);
      if (!normalized) {
        stderr.write(`"${options.user}" does not look like a GitHub username.\n`);
        return 1;
      }
      login = await client.getUser(normalized);
    } else if (token) {
      login = await client.getViewer();
    }
    if (!login) {
      stdout.write(`${HELP}\n`);
      return 1;
    }

    const base = `author:${login} type:pr -user:${login}`;
    const [mergedSearch, openSearch, closedSearch] = await Promise.all([
      // Search cannot sort by merge date, so take the 30 most recently updated
      // and sort those: a PR merged lately was also updated lately.
      client.search(`${base} is:merged${since ? ` merged:>=${since}` : ''}`, { perPage: 30 }),
      client.search(`${base} is:open`, { perPage: 100 }),
      client.search(`${base} is:closed is:unmerged${since ? ` closed:>=${since}` : ''}`, { perPage: 1 }),
    ]);

    const toEntry = (item) => {
      const repo = repoFromApiUrl(item.repository_url);
      return { repo: repo?.fullName ?? '?', owner: repo?.owner, name: repo?.repo, number: item.number, title: item.title, url: item.html_url };
    };

    const openItems = openSearch.items.map(toEntry);
    // The card shows only counts, so it skips the per-pull-request checks.
    const checkCount = options.card ? 0 : token ? openItems.length : Math.min(openItems.length, DETAIL_LIMIT_WITHOUT_TOKEN);
    const checked = await mapLimit(openItems.slice(0, checkCount), 4, async (entry) => {
      const details = await client.getPullRequestDetails(entry.owner, entry.name, entry.number);
      if (!details) return { ...entry, turn: 'unknown', text: 'Could not read this pull request.', notes: [] };
      return { ...entry, ...waitingOn({ ...details, now }) };
    });
    const strip = ({ owner, name, ...rest }) => rest;

    const result = {
      user: login,
      merged: {
        count: mergedSearch.total,
        goal: goal ?? null,
        since: since ?? null,
        recent: mergedSearch.items
          .map((item) => {
            const mergedAt = item.pull_request?.merged_at ?? item.closed_at;
            return {
              ...strip(toEntry(item)),
              mergedAt,
              mergedDaysAgo: mergedAt ? Math.max(0, Math.floor((now - Date.parse(mergedAt)) / 86400000)) : null,
            };
          })
          .sort((a, b) => (Date.parse(b.mergedAt) || 0) - (Date.parse(a.mergedAt) || 0))
          .slice(0, RECENT_MERGED),
      },
      open: {
        count: openSearch.total,
        listed: openItems.length,
        yourTurn: checked.filter((pr) => pr.turn === 'you').map(strip),
        waiting: checked.filter((pr) => pr.turn !== 'you').map(strip),
        unchecked: openItems.slice(checkCount).map(strip),
      },
      closedWithoutMerge: closedSearch.total,
    };

    if (options.card) {
      writeFileSync(options.card, renderCard(result), 'utf8');
      const goalText = goal ? ` of ${goal}` : '';
      stdout.write(`Saved ${options.card}: ${result.merged.count}${goalText} merged, ${result.open.count} open.\n`);
      return 0;
    }
    if (options.json) stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else stdout.write(`${render(result, painter(stdout.isTTY && !env.NO_COLOR))}\n`);
    return 0;
  } catch (error) {
    if (error instanceof GitHubError) {
      stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}
