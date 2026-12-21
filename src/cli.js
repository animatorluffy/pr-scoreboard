import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { renderCard } from './card.js';
import { createClient, GitHubError, repoFromApiUrl } from './github.js';
import { END, renderList, replaceSection, START } from './readme.js';
import { WORKFLOW_PATH, workflowFor } from './setup.js';
import { ago, pickNext, waitingOn } from './status.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const HELP = `pr-scoreboard ${version}

See your pull requests to other people's GitHub projects: how many got
merged, and what each open one is waiting on (a review, failing tests,
the CLA, or your reply).

Usage:
  pr-scoreboard <github-username>
  pr-scoreboard <github-username> --goal 100 --since 2026-01-01
  pr-scoreboard <github-username> --goal 100 --card scoreboard.svg
  pr-scoreboard --setup-card --goal 100   (inside your profile repository)

Options:
  --goal <n>             show progress toward a number of merged pull requests
  --since <date>         count merged and closed pull requests only from this date (YYYY-MM-DD)
  --exclude-owner <name> leave out pull requests to this user's or organization's
                         projects, for example your employer (repeat, or use commas)
  --card <file>          save a card (SVG picture) for your GitHub profile README
                         instead of printing the report
  --readme <file>        write your merged pull requests as a list of links into
                         this README, between pr-scoreboard markers
  --setup-card           add a workflow to this repository that updates the card
                         (and the --readme list) every day
  --json                 print the result as JSON
  -h, --help             show this help
  -v, --version          show the version

Without a token, GitHub allows 60 requests an hour, so only your 8 most
recently updated open pull requests are checked. Set GITHUB_TOKEN to check
all of them. With GITHUB_TOKEN set, you can leave out the username.`;

// Each open pull request needs about 6 requests. Without a token GitHub
// allows 60 an hour, so only the most recently updated ones are checked.
export const DETAIL_LIMIT_WITHOUT_TOKEN = 8;
const RECENT_MERGED = 5;
const README_MERGED = 10;
// Some projects cap open pull requests per person (a GitHub setting since 2026).
export const MANY_OPEN_IN_ONE_PROJECT = 3;
const DEFAULT_CARD = 'pr-scoreboard.svg';

// Options that take a value, and the key each one sets.
const VALUE_OPTIONS = { '--goal': 'goal', '--card': 'card', '--readme': 'readme', '--since': 'since', '--exclude-owner': 'excludeOwners' };

export function parseArgs(argv) {
  const options = { json: false, help: false, version: false, setupCard: false, excludeOwners: [] };
  const rest = [];
  const set = (key, value) => {
    if (key === 'excludeOwners') options.excludeOwners.push(...String(value).split(','));
    else options[key] = value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const name = arg.startsWith('--') && eq > 0 ? arg.slice(0, eq) : arg;
    if (arg === '--json') options.json = true;
    else if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg === '-v' || arg === '--version') options.version = true;
    else if (arg === '--setup-card') options.setupCard = true;
    else if (VALUE_OPTIONS[name] && name !== arg) set(VALUE_OPTIONS[name], arg.slice(eq + 1));
    else if (VALUE_OPTIONS[name]) {
      // "--card" at the end, or followed by another option, has no value.
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) (options.missingValue ??= []).push(arg);
      else set(VALUE_OPTIONS[name], argv[++i]);
    } else if (arg.startsWith('-')) (options.unknown ??= []).push(arg);
    else rest.push(arg);
  }
  options.user = rest[0];
  if (rest.length > 1) options.extra = rest.slice(1);
  return options;
}

export function normalizeUser(input) {
  const text = String(input ?? '').trim();
  // A profile link, also with ?tab=repositories or #top after it.
  const fromUrl = text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+)\/?(?:[?#].*)?$/i);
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

  // With only one pull request on your turn, the list below already says it.
  if (result.next && open.yourTurn.length !== 1) {
    lines.push('', paint('bold', `Do this next: ${result.next.repo} #${result.next.number}`));
    lines.push(`  ${result.next.text}`);
  }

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
  { stdout = process.stdout, stderr = process.stderr, env = process.env, fetchImpl = globalThis.fetch, now = Date.now(), cwd = process.cwd() } = {},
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

  if (options.unknown) {
    stderr.write(`Unknown option: ${options.unknown.join(', ')}. Run with --help to see the options.\n`);
    return 1;
  }
  if (options.missingValue) {
    stderr.write(`${options.missingValue.join(', ')} needs a value, for example --goal 100 or --card scoreboard.svg.\n`);
    return 1;
  }
  if (options.extra) {
    stderr.write(`Give one GitHub username; not sure what to do with: ${options.extra.join(' ')}\n`);
    return 1;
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
  if (since !== undefined && Date.parse(since) > now) {
    stderr.write(`--since ${since} is in the future, so nothing would count. Give a date in the past.\n`);
    return 1;
  }

  if (options.card !== undefined && !/\.svg$/i.test(options.card)) {
    stderr.write('--card needs a file name ending in .svg, for example --card scoreboard.svg\n');
    return 1;
  }

  const excludeOwners = [];
  for (const raw of options.excludeOwners) {
    const name = normalizeUser(raw);
    if (!name) {
      stderr.write(`--exclude-owner needs a GitHub user or organization name, for example --exclude-owner my-company\n`);
      return 1;
    }
    excludeOwners.push(name);
  }
  if (options.readme !== undefined && !options.readme) {
    stderr.write('--readme needs a file name, for example --readme README.md\n');
    return 1;
  }
  // Checked before anything is fetched, and before a card is written.
  const readmePath = options.readme === undefined ? null : resolve(cwd, options.readme);
  if (readmePath && !options.setupCard && (!existsSync(readmePath) || !statSync(readmePath).isFile())) {
    const what = existsSync(readmePath) ? 'is a folder' : 'not found';
    stderr.write(`${options.readme} ${what} (give the README file, for example --readme README.md).\n`);
    return 1;
  }

  if (options.setupCard) {
    const user = options.user === undefined ? null : normalizeUser(options.user);
    if (options.user !== undefined && !user) {
      stderr.write(`"${options.user}" does not look like a GitHub username.\n`);
      return 1;
    }
    return setupCard({ options, user, goal, since, excludeOwners, cwd, stdout, stderr });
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

    const base = [`author:${login} type:pr -user:${login}`, ...excludeOwners.map((name) => `-user:${name}`)].join(' ');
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
    const strip = ({ owner, name, ...rest }) => rest;
    // The card and the README list show only counts and merged pull requests,
    // so they skip the per-pull-request checks.
    const countsOnly = Boolean(options.card || options.readme);
    const checkCount = countsOnly ? 0 : token ? openItems.length : Math.min(openItems.length, DETAIL_LIMIT_WITHOUT_TOKEN);
    const openPerRepo = new Map();
    for (const entry of openItems) openPerRepo.set(entry.repo, (openPerRepo.get(entry.repo) ?? 0) + 1);
    const checked = await mapLimit(openItems.slice(0, checkCount), 4, async (entry) => {
      const details = await client.getPullRequestDetails(entry.owner, entry.name, entry.number);
      if (!details) return { ...entry, turn: 'unknown', text: 'Could not read this pull request.', notes: [] };
      const status = waitingOn({ ...details, now });
      const inRepo = openPerRepo.get(entry.repo);
      if (inRepo >= MANY_OPEN_IN_ONE_PROJECT) {
        status.notes.push(`You have ${inRepo} open pull requests in this project. Some projects limit how many one person can have open, so finish these before opening more.`);
      }
      return { ...entry, ...status };
    });
    const mergedSorted = mergedSearch.items
      .map((item) => {
        const mergedAt = item.pull_request?.merged_at ?? item.closed_at;
        return {
          ...strip(toEntry(item)),
          mergedAt,
          mergedDaysAgo: mergedAt ? Math.max(0, Math.floor((now - Date.parse(mergedAt)) / 86400000)) : null,
        };
      })
      .sort((a, b) => (Date.parse(b.mergedAt) || 0) - (Date.parse(a.mergedAt) || 0));

    const result = {
      user: login,
      merged: {
        count: mergedSearch.total,
        goal: goal ?? null,
        since: since ?? null,
        recent: mergedSorted.slice(0, RECENT_MERGED),
      },
      next: countsOnly ? null : pickNext(checked),
      open: {
        count: openSearch.total,
        listed: openItems.length,
        yourTurn: checked.filter((pr) => pr.turn === 'you').map(strip),
        waiting: checked.filter((pr) => pr.turn !== 'you').map(strip),
        unchecked: openItems.slice(checkCount).map(strip),
      },
      closedWithoutMerge: closedSearch.total,
    };

    if (countsOnly) {
      // With --json, stdout holds only the JSON, so the notes go to stderr.
      const note = options.json ? stderr : stdout;
      if (options.card) {
        const cardPath = resolve(cwd, options.card);
        // A card in a folder that does not exist yet, like images/card.svg.
        mkdirSync(dirname(cardPath), { recursive: true });
        writeFileSync(cardPath, renderCard(result), 'utf8');
        const goalText = goal ? ` of ${goal}` : '';
        note.write(`Saved ${options.card}: ${result.merged.count}${goalText} merged, ${result.open.count} open.\n`);
      }
      if (options.readme) {
        const path = readmePath;
        const before = readFileSync(path, 'utf8');
        const after = replaceSection(before, renderList(result, mergedSorted.slice(0, README_MERGED)));
        if (after === null) {
          stderr.write(`${options.readme} has no place for the list yet. Add these two lines where it should go, then run this again:\n\n${START}\n${END}\n`);
          return 1;
        }
        if (after !== before) writeFileSync(path, after, 'utf8');
        note.write(`${after === before ? 'No change to' : 'Updated'} ${options.readme}: ${result.merged.count} merged.\n`);
      }
      if (options.json) stdout.write(`${JSON.stringify(result, null, 2)}\n`);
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

function setupCard({ options, user, goal, since, excludeOwners, cwd, stdout, stderr }) {
  if (!existsSync(join(cwd, '.git'))) {
    stderr.write(
      'Run --setup-card inside your profile repository: the repository with the same name as your\n' +
        'username (<you>/<you>). Get it with "git clone https://github.com/<you>/<you>", then "cd <you>".\n',
    );
    return 1;
  }
  const path = join(cwd, WORKFLOW_PATH);
  if (existsSync(path)) {
    stderr.write(`${WORKFLOW_PATH} already exists. Delete it first if you want a new one.\n`);
    return 1;
  }
  const card = options.card ?? DEFAULT_CARD;
  const extraArgs = [
    ...(goal ? ['--goal', String(goal)] : []),
    ...(since ? ['--since', since] : []),
    ...excludeOwners.flatMap((name) => ['--exclude-owner', name]),
  ];
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, workflowFor({ user, card, readme: options.readme, extraArgs }), 'utf8');

  const lines = [
    `Added ${WORKFLOW_PATH}.`,
    '',
    'Next:',
    '1. Upload it to GitHub:',
    `     git add ${WORKFLOW_PATH}`,
    '     git commit -m "Add PR scoreboard"',
    '     git push',
    '2. On GitHub, open the repository\'s Actions tab, pick "PR scoreboard" and click "Run workflow".',
    `   After a minute, ${card} appears in the repository. From then on it updates every day.`,
    '3. Add this line to README.md where the card should go:',
    '',
    // A space ends a Markdown link, so "my card.svg" is written my%20card.svg (and "#" as %23).
    `   [![My open-source pull requests](${encodeURI(card).replace(/#/g, '%23')})](https://www.npmjs.com/package/pr-scoreboard)`,
  ];
  if (options.readme) {
    lines.push('', `   And these two lines in ${options.readme} where the list of merged pull requests should go:`, '', `   ${START}`, `   ${END}`);
  }
  stdout.write(`${lines.join('\n')}\n`);
  return 0;
}
