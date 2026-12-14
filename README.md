# pr-scoreboard

[![npm version](https://img.shields.io/npm/v/pr-scoreboard)](https://www.npmjs.com/package/pr-scoreboard) [![Tests](https://github.com/animatorluffy/pr-scoreboard/actions/workflows/test.yml/badge.svg)](https://github.com/animatorluffy/pr-scoreboard/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/npm/l/pr-scoreboard)](LICENSE)

See all your pull requests to other people's GitHub projects in one place, and what each one is waiting on.

When you contribute to open source, your pull requests (PRs: changes you send to other people's projects) end up spread across many projects. It is easy to miss a reply from a maintainer (one of the people who run a project), a bot asking you to sign something, or a test that failed. `pr-scoreboard` checks all of them and tells you which ones need **you**.

![pr-scoreboard showing 2 of 100 pull requests merged, one waiting on you and three waiting on maintainers](https://raw.githubusercontent.com/animatorluffy/pr-scoreboard/main/docs/screenshot.png)

> Looking for your next pull request? [can-i-contribute](https://www.npmjs.com/package/can-i-contribute), by the same author, checks whether a project takes outside pull requests and AI help, and finds issues nobody is working on yet.

## What it shows

- **Your score:** how many of your pull requests got merged (accepted into the project), with optional progress toward a goal (like 100).
- **Your turn:** open pull requests that wait on you, and what to do next.
- **Waiting on maintainers:** open pull requests that wait on the project's maintainers, with a hint when it is OK to ask for an update.
- **Recently merged:** your latest wins.
- **A profile card** (optional): a picture of your score for your GitHub profile, which can update itself every day. See [Show your score on your GitHub profile](#show-your-score-on-your-github-profile).

It only **reads** from GitHub. It never comments, changes or merges anything.

## How to use it

You need [Node.js](https://nodejs.org) 18 or newer. There is nothing else to install.

1. Open a terminal: PowerShell or Terminal, or the terminal in your code editor.
2. Type `npx pr-scoreboard`, a space, and your GitHub username, then press Enter:

```sh
npx pr-scoreboard <your GitHub username>
```

`npx` downloads the tool and runs it in one step. The first time, it asks `Ok to proceed? (y)`. Type `y` and press Enter.

> **Windows PowerShell:** if you see *"running scripts is disabled on this system"*, type `npx.cmd` instead of `npx`. It is the same tool, started in a way PowerShell allows.

Working toward a goal, like 100 merged pull requests this year? Add `--goal` and `--since`:

```sh
npx pr-scoreboard <your GitHub username> --goal 100 --since 2026-01-01
```

## Example

This is what `npx pr-scoreboard your-name --goal 100 --since 2026-01-01` might show (the projects are made up):

```text
@your-name: pull requests to other people's projects

  Merged   3 / 100  [█░░░░░░░░░░░░░░░░░░░] 3%  (since 2026-01-01)
  Open     3
  Closed without merging  0  (since 2026-01-01)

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

**How to read it:**

- `!` means **your turn**: do the thing on the next line.
- `•` at the start means **waiting on maintainers**: nothing to do for now.
- Indented `•` lines under any pull request are **extra notes**.
- `✓` means **merged**.
- Each pull request ends with its link, so you can open it in your browser.

## What the answers mean

Each open pull request gets **one** main answer: the first one in these lists that applies.

**Your turn:**

| Answer | What it means, and what to do |
| --- | --- |
| **Sign the CLA** | The project wants you to sign a CLA (Contributor License Agreement), a short legal form that lets them use your code. Open the pull request and follow the link the CLA bot posted. |
| **Fix the merge conflicts** | Someone changed the same lines as you since you started, so GitHub cannot combine the two. Update your branch from the project's latest code and fix the conflicting lines. For simple cases, GitHub shows a **Resolve conflicts** button on the pull request page. |
| **Fix the failing checks** | Checks are the automatic tests GitHub runs on your pull request. Open the pull request, see which check failed, and fix it. |
| **@someone asked for changes** | A reviewer asked you to change something. Make the changes, push (upload) them to your branch, and reply to the reviewer. |
| **@someone commented** | A person (not a bot) wrote the last comment, or left a review with comments on your code (without asking for changes). Reply to them. |
| **It is still a draft** | You marked it as a draft (not finished). Click "Ready for review" when it is done. |

**Waiting on maintainers:**

| Answer | What it means |
| --- | --- |
| **Waiting for a review** | Nobody has reviewed it yet. |
| **Approved** | A reviewer approved it. It waits for someone to merge it. |
| **You pushed changes after @someone asked for them** | The reviewer has to look again. |

**Extra notes** that can appear under a pull request:

| Note | What it means |
| --- | --- |
| **Tests have not run yet** | Many projects only run the tests for a first-time contributor's pull request after a maintainer allows it. That is normal. You do not need to do anything. |
| **Checks are still running** | The tests are running right now. Check again later. |
| **No activity for 14+ days** | Only for pull requests waiting on maintainers. It has been quiet for two weeks, so a short, polite comment such as *"Is there anything I can do to help get this reviewed?"* is OK. |

## Show your score on your GitHub profile

`--card` saves your score as a small picture (an SVG file) instead of printing the report:

```sh
npx pr-scoreboard <your GitHub username> --goal 100 --since 2026-01-01 --card pr-scoreboard.svg
```

![Example card](https://raw.githubusercontent.com/animatorluffy/pr-scoreboard/main/docs/example-card.svg)

It follows GitHub's light or dark look by itself. It shows your merged count, the goal bar, how many are open or closed without merging, and your last 3 merged pull requests. It skips the per-pull-request checks, so it uses only 4 GitHub requests.

**To show it on your profile and keep it up to date**, use your profile repository: the repository with the same name as your username (`<you>/<you>`), whose `README.md` GitHub shows on your profile page. Create it on GitHub if you do not have one.

1. In that repository, add the file `.github/workflows/pr-scoreboard.yml` with this content. Change `--goal` and `--since` to yours, or remove them:

   ```yaml
   name: PR scoreboard card
   on:
     schedule:
       - cron: '0 6 * * *' # every day at 06:00 UTC
     workflow_dispatch: # lets you run it by hand from the Actions tab
   permissions:
     contents: write
   jobs:
     card:
       runs-on: ubuntu-latest
       steps:
         - uses: actions/checkout@v7
         - uses: actions/setup-node@v7
           with:
             node-version: 24
         - run: npx -y pr-scoreboard ${{ github.repository_owner }} --goal 100 --since 2026-01-01 --card pr-scoreboard.svg
           env:
             GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
         - run: |
             git config user.name "github-actions[bot]"
             git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
             git add pr-scoreboard.svg
             git diff --cached --quiet || (git commit -m "Update PR scoreboard card" && git push)
   ```

2. Open the **Actions** tab of that repository, pick **PR scoreboard card**, and click **Run workflow**. After a minute, `pr-scoreboard.svg` appears in the repository.
3. Add this line to the repository's `README.md`:

   ```markdown
   [![My open-source pull requests](pr-scoreboard.svg)](https://www.npmjs.com/package/pr-scoreboard)
   ```

From then on, the card updates once a day. The token in the workflow is the one GitHub gives every workflow run; you do not need to create one.

GitHub turns off scheduled workflows in a public repository that has had no activity for 60 days (a day with no change to the card adds no activity). If your card stops updating, open the **Actions** tab: GitHub shows a button there to turn the workflow back on.

## What counts

- **Only pull requests you opened, to projects you do not own.** Pull requests to your own repositories are not counted. Pull requests to organizations you belong to are.
- **Merged** counts every merged pull request. With `--since`, only those merged on or after that date.
- **Closed without merging** counts pull requests that were closed and not merged. With `--since`, only those closed on or after that date.
- **Open** pull requests are always all shown, whatever `--since` says.
- **Public projects only**, unless you set a token (see below). With a token, pull requests in private projects that the token can see are counted too.
- **Bots are ignored** when it works out who wrote last, including bots that use normal-looking accounts, like CLA bots.

## Options

| Option | What it does |
| --- | --- |
| `--goal <n>` | Show progress toward a number of merged pull requests, for example `--goal 100`. |
| `--since <YYYY-MM-DD>` | Count merged and closed pull requests only from this date, for example `--since 2026-01-01`. |
| `--card <file.svg>` | Save a card (an SVG picture) of your score for your GitHub profile, instead of printing the report. |
| `--json` | Print the result as JSON (a format other programs can read) instead of text. |
| `-h`, `--help` | Show the help. |
| `-v`, `--version` | Show the version. |

## Checking more than 8 pull requests

GitHub allows 60 requests an hour without logging in, and checking one pull request takes about 6. So without a token, only your **8** most recently updated open pull requests are checked. The rest are listed under "Not checked". With many open pull requests, that also means you can run it about once an hour. If you see *"GitHub rate limit reached"*, wait an hour or use a token.

A **token** is like a password that lets a program read GitHub as you, with a much higher limit (5,000 requests an hour). Set it in the `GITHUB_TOKEN` environment variable before you run `pr-scoreboard`.

**If you use the GitHub CLI (`gh`)**, it can give you its token:

```powershell
$env:GITHUB_TOKEN = gh auth token   # PowerShell
```

```sh
export GITHUB_TOKEN=$(gh auth token)   # bash / zsh
```

**Otherwise**, create one on GitHub: go to *Settings → Developer settings → Personal access tokens → Fine-grained tokens* ([direct link](https://github.com/settings/personal-access-tokens)), click **Generate new token**, and under *Repository access* choose **Public repositories**. It needs no other permissions. Then set it the same way, for example `$env:GITHUB_TOKEN = "paste-your-token-here"` in PowerShell. Keep it secret, like a password.

The variable only lasts until you close that terminal window. The token is only sent to `api.github.com`. With a token set, you can leave out the username, and it shows your own pull requests.

## Limits

- It only knows what GitHub reports. It cannot see replies in other places, like a chat server or a mailing list, or rules that projects keep in their own labels and bots.
- It looks at up to 100 open pull requests, the most recently updated first.
- If GitHub will not show a pull request's details, it says "Could not read this pull request." Open the link to look yourself.

## See also

[can-i-contribute](https://www.npmjs.com/package/can-i-contribute) checks a project **before** you start: whether it allows AI help, what its contributor rules are, and whether the issue is still free.

## License

MIT
