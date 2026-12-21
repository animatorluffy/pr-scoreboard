// Builds the GitHub Actions workflow that keeps the profile card (and the
// README list, if asked for) up to date every day.

export const WORKFLOW_PATH = '.github/workflows/pr-scoreboard.yml';

// File names go into a shell command, so names with spaces or other special
// characters are quoted.
const shellArg = (text) => (/^[\w./@-]+$/.test(text) ? text : `'${String(text).replace(/'/g, `'\\''`)}'`);

export function workflowFor({ user = null, card, readme, extraArgs = [] }) {
  const outputs = [card && `--card ${shellArg(card)}`, readme && `--readme ${shellArg(readme)}`].filter(Boolean);
  const files = [card, readme].filter(Boolean).map(shellArg).join(' ');
  const args = [user ?? '${{ github.repository_owner }}', ...extraArgs.map(shellArg), ...outputs].join(' ');
  return `name: PR scoreboard
on:
  schedule:
    - cron: '0 6 * * *' # every day at 06:00 UTC
  workflow_dispatch: # lets you run it by hand from the Actions tab
permissions:
  contents: write
jobs:
  scoreboard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: |
          npx -y pr-scoreboard@latest ${args}
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
      - run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add ${files}
          git diff --cached --quiet || (git commit -m "Update PR scoreboard" && git push)
`;
}
