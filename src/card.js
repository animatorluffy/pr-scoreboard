// Draws the scoreboard as a small SVG card for a GitHub profile README.
// One file works on light and dark GitHub: colours follow prefers-color-scheme.

const WIDTH = 460;

export function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function renderCard(result) {
  const { user, merged, open, closedWithoutMerge } = result;
  const rows = [];
  let y = 34;
  // Long usernames get a shorter title, so the text stays inside the card.
  const title = [`@${user} · open-source pull requests`, `@${user} · open-source PRs`, `@${user}`].find((t) => t.length <= 50) ?? `@${user}`;
  rows.push(`<text x="24" y="${y}" class="title">${escapeXml(title)}</text>`);

  y += 46;
  rows.push(`<text x="24" y="${y}" class="big">${merged.count}</text>`);
  const goalText = merged.goal ? ` of ${merged.goal} merged` : ' merged';
  const numberWidth = String(merged.count).length * 22;
  rows.push(`<text x="${30 + numberWidth}" y="${y}" class="label">${goalText}${merged.since ? ` since ${escapeXml(merged.since)}` : ''}</text>`);

  if (merged.goal) {
    y += 16;
    const barWidth = WIDTH - 48;
    const filled = Math.round(Math.min(1, merged.count / merged.goal) * barWidth);
    rows.push(`<rect x="24" y="${y}" width="${barWidth}" height="8" rx="4" class="track"/>`);
    if (filled > 0) rows.push(`<rect x="24" y="${y}" width="${filled}" height="8" rx="4" class="fill"/>`);
    y += 8;
  }

  y += 28;
  rows.push(`<text x="24" y="${y}" class="label">${open.count} open · ${closedWithoutMerge} closed without merging</text>`);

  if (merged.recent.length) {
    y += 30;
    rows.push(`<text x="24" y="${y}" class="head">Recently merged</text>`);
    for (const pr of merged.recent.slice(0, 3)) {
      y += 22;
      rows.push(`<text x="24" y="${y}" class="item"><tspan class="tick">✓</tspan> ${escapeXml(shorten(`${pr.repo} #${pr.number}`, 52))}</text>`);
    }
  }

  y += 30;
  rows.push(`<text x="${WIDTH - 24}" y="${y}" class="foot" text-anchor="end">pr-scoreboard</text>`);
  const height = y + 16;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="@${escapeXml(user)}: ${merged.count} merged pull requests">
<style>
  text { font-family: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; fill: #1f2328; }
  .card { fill: #ffffff; stroke: #d0d7de; }
  .title { font-size: 15px; font-weight: 600; }
  .big { font-size: 36px; font-weight: 700; fill: #1a7f37; }
  .label, .item { font-size: 14px; fill: #57606a; }
  .head { font-size: 13px; font-weight: 600; }
  .tick { fill: #1a7f37; }
  .foot { font-size: 11px; fill: #8c959f; }
  .track { fill: #eaeef2; }
  .fill { fill: #2da44e; }
  @media (prefers-color-scheme: dark) {
    text { fill: #e6edf3; }
    .card { fill: #0d1117; stroke: #30363d; }
    .big, .tick { fill: #3fb950; }
    .label, .item { fill: #9198a1; }
    .foot { fill: #6e7681; }
    .track { fill: #21262d; }
    .fill { fill: #238636; }
  }
</style>
<rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${height - 1}" rx="8" class="card"/>
${rows.join('\n')}
</svg>
`;
}
