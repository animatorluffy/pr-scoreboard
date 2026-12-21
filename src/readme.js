// Writes a list of merged pull requests into a README, between two markers,
// so a profile README can show them as links. Everything outside the markers
// stays as it is.

export const START = '<!-- pr-scoreboard:start -->';
export const END = '<!-- pr-scoreboard:end -->';

// Pull request titles are plain text: keep them from turning into links,
// HTML or formatting inside the README.
export const escapeMarkdown = (text) => String(text).replace(/[\\`*_[\]<>|#~]/g, (ch) => `\\${ch}`);

export function renderList(result, recent) {
  const { merged } = result;
  const noun = merged.count === 1 ? 'pull request' : 'pull requests';
  let headline = `**${merged.count} merged ${noun}** to other people's open-source projects`;
  if (merged.goal) headline += ` (goal: ${merged.goal})`;
  if (merged.since) headline += ` since ${merged.since}`;
  const lines = [headline, ''];
  if (!recent.length) lines.push('None merged yet.');
  for (const pr of recent) {
    const date = pr.mergedAt ? ` (${pr.mergedAt.slice(0, 10)})` : '';
    lines.push(`- [${escapeMarkdown(`${pr.repo} #${pr.number}`)}](${pr.url}): ${escapeMarkdown(pr.title)}${date}`);
  }
  lines.push('', '<sub>Made with [pr-scoreboard](https://www.npmjs.com/package/pr-scoreboard)</sub>');
  return lines.join('\n');
}

// Returns the new README text, or null when the markers are missing.
export function replaceSection(readme, list) {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END, start + START.length);
  if (start === -1 || end === -1) return null;
  // Keep Windows line endings if the README uses them.
  const eol = readme.includes('\r\n') ? '\r\n' : '\n';
  const body = list.replace(/\n/g, eol);
  return `${readme.slice(0, start + START.length)}${eol}${body}${eol}${readme.slice(end)}`;
}
