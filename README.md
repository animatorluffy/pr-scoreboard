# pr-scoreboard

You opened pull requests to other people's open source projects. Now what?

`pr-scoreboard` shows all of them in one place:

- **Your score:** how many of your pull requests got merged, with optional progress toward a goal.
- **Your turn:** the open pull requests that wait on **you**. For example a maintainer replied, asked for changes, the CLA is not signed, a check is failing, or there are merge conflicts.
- **Waiting on maintainers:** the ones that wait on **them**, with a hint when it is OK to ask politely for an update.

It also tells you when your tests **have not run yet** because a maintainer has to approve them first. That is normal for first-time contributors, but easy to miss.

## How to use it

You need [Node.js](https://nodejs.org) 18 or newer. There is nothing else to install.

Open a terminal (PowerShell, Terminal, or the terminal in your code editor) and type `npx pr-scoreboard` followed by your GitHub username:

```sh
npx pr-scoreboard <your GitHub username>
```

The first time, npx asks `Ok to proceed? (y)`. Type `y` and press Enter.

Working toward a goal, like 100 merged pull requests this year? Add `--goal` and `--since`:

```sh
npx pr-scoreboard <your GitHub username> --goal 100 --since 2026-01-01
```

> **Windows PowerShell:** if you see *"running scripts is disabled on this system"*, type `npx.cmd` instead of `npx`.

## Example

```text
@your-name: pull requests to other people's projects

  Merged   3 / 100  [█░░░░░░░░░░░░░░░░░░░] 3%  (since 2026-12-01)
  Open     3
  Closed without merging  0  (since 2026-12-01)

Your turn (2)
  ! example-org/web-app #512  fix: keep the theme after reload
      @maintainer-a commented 1 day ago. Reply to them.
      https://github.com/example-org/web-app/pull/512
  ! example-org/parser #77  fix: allow trailing commas
      Sign the CLA (the "license/cla" check is not passing).
      https://github.com/example-org/parser/pull/77

Waiting on maintainers (1)
  • example-org/sdk #1290  feat: add a timeout option
      Waiting for a review. Opened 20 days ago.
      • Tests have not run yet: a maintainer has to approve running them first (normal for first-time contributors).
      • No activity for 16 days. A short, polite "Is there anything I can do to help get this reviewed?" comment is OK.
      https://github.com/example-org/sdk/pull/1290

Recently merged
  ✓ example-org/docs-site #41  docs: fix broken link in the install guide  (1 day ago)
  ✓ example-org/cli-tool #208  fix: handle empty config file  (4 days ago)
  ✓ example-org/icons #33  fix: correct the size of the close icon  (6 days ago)
```

## What the answers mean

**Your turn**, in the order they are checked:

| Answer | What to do |
| --- | --- |
| **Sign the CLA** | The project needs a Contributor License Agreement. Open the pull request and follow the CLA bot's link. |
| **Fix the merge conflicts** | Your branch clashes with newer changes. Update your branch from the project's main branch and fix the conflicts. |
| **Fix the failing checks** | Open the pull request, look at the failing checks, and fix them. |
| **@someone asked for changes** | Make the changes, push them, and reply to the reviewer. |
| **@someone commented** | A person (not a bot) wrote last. Reply to them. |
| **It is still a draft** | Mark it "Ready for review" when it is done. |

**Waiting on maintainers:**

| Answer | Meaning |
| --- | --- |
| **Waiting for a review** | Nobody has reviewed it yet. |
| **Approved** | A reviewer approved it, and it waits for someone to merge it. |
| **You pushed changes after the review** | The reviewer has to look again. |

After 14 days without activity, it suggests a short, polite comment asking whether you can help get it reviewed.

## What counts

- Only pull requests **you** opened, to repositories **not** under your own account. Pull requests to organizations you belong to do count.
- **Merged** counts all merged pull requests, or only those merged on or after `--since`.
- Bots (CLA bots, CI bots, welcome bots) are ignored when it works out who wrote last.

## Options

| Option | What it does |
| --- | --- |
| `--goal <n>` | Show progress toward a number of merged pull requests. |
| `--since <YYYY-MM-DD>` | Count only pull requests merged (or closed) on or after this date. |
| `--json` | Print the full result as JSON. |
| `-h`, `--help` | Show help. |
| `-v`, `--version` | Show the version. |

## GitHub rate limit

Each open pull request takes about 6 requests to check. Without a token, GitHub allows 60 requests an hour, so only your **8** most recently updated open pull requests are checked, and the rest are listed as "Not checked". To check all of them, set `GITHUB_TOKEN`. If you use the GitHub CLI:

```powershell
$env:GITHUB_TOKEN = gh auth token   # PowerShell
```

```sh
export GITHUB_TOKEN=$(gh auth token)   # bash / zsh
```

The token is only sent to `api.github.com`. If you set a token and leave out the username, it shows your own pull requests.

## Limits

It works from what GitHub reports, so it cannot see review comments left in other places, like a chat server or a mailing list. Some projects use their own bots or labels to say what a pull request needs, and those are not read. It looks at up to 100 open pull requests, the most recently updated first.

## See also

[can-i-contribute](https://www.npmjs.com/package/can-i-contribute) checks a project **before** you start: its AI rules, its contributor checklist, and whether the issue is still free.

## License

MIT
