# pr-scoreboard

[![npm version](https://img.shields.io/npm/v/pr-scoreboard)](https://www.npmjs.com/package/pr-scoreboard) [![Tests](https://github.com/animatorluffy/pr-scoreboard/actions/workflows/test.yml/badge.svg)](https://github.com/animatorluffy/pr-scoreboard/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/npm/l/pr-scoreboard)](LICENSE)

Show your merged open-source pull requests on your GitHub profile, on a card that updates itself every day.

```sh
npx pr-scoreboard <your GitHub username> --card pr-scoreboard.svg
```

![Example card: 12 of 100 pull requests merged, 3 open, and the last 3 merged](https://raw.githubusercontent.com/animatorluffy/pr-scoreboard/main/docs/example-card.svg)

That command saves your card as a picture; open the file in your browser to see it. You need [Node.js](https://nodejs.org) 18 or newer, and nothing else to install.

- **Only work for other people's projects counts.** Pull requests to your own repositories are left out.
- **It runs in your own repository.** A GitHub workflow draws the card, so there is no outside server that can go down and no token to create.
- **It fits light and dark mode** by itself.
- **It only reads your pull requests.** It never comments on, changes or merges any of them.

## Put the card on your profile

Your profile shows the `README.md` of the repository named after you (`<you>/<you>`). [Create it](https://github.com/new) if you do not have one: make it public and tick **Add a README file**.

1. Get that repository and add the daily workflow. `--goal` is optional:

   ```sh
   git clone https://github.com/<you>/<you>
   cd <you>
   npx pr-scoreboard --setup-card --goal 100
   ```

2. Add this line to `README.md` where the card should go:

   ```markdown
   [![My open-source pull requests](pr-scoreboard.svg)](https://github.com/animatorluffy/pr-scoreboard)
   ```

3. Upload both files:

   ```sh
   git add .github/workflows/pr-scoreboard.yml README.md
   git commit -m "Add PR scoreboard"
   git push
   ```

4. On GitHub, open the repository's **Actions** tab, pick **PR scoreboard**, and click **Run workflow**. The card appears after about a minute, then updates once a day.

You can also [show a list of links to your merged pull requests](https://github.com/animatorluffy/pr-scoreboard/blob/main/docs/guide.md#a-list-of-your-merged-pull-requests) or [add the workflow by hand](https://github.com/animatorluffy/pr-scoreboard/blob/main/docs/guide.md#set-up-the-workflow-by-hand).

## See what your open pull requests are waiting on

Without `--card`, it prints a report: which pull requests need **you** (a reply, a failing test, a CLA to sign), and which wait on the project's maintainers.

```sh
npx pr-scoreboard <your GitHub username>
```

![pr-scoreboard showing 2 of 100 pull requests merged, one waiting on you and three waiting on maintainers](https://raw.githubusercontent.com/animatorluffy/pr-scoreboard/main/docs/screenshot.png)

[What each answer means, and what to do about it](https://github.com/animatorluffy/pr-scoreboard/blob/main/docs/guide.md#what-the-answers-mean)

## Options

| Option | What it does |
| --- | --- |
| `--goal <n>` | Show progress toward a number of merged pull requests, for example `--goal 100`. |
| `--since <YYYY-MM-DD>` | Count merged and closed pull requests only from this date, for example `--since 2026-01-01`. |
| `--exclude-owner <name>` | Leave out pull requests to this user's or organization's projects, for example `--exclude-owner my-company`. Repeat it, or separate names with commas, to leave out several. |
| `--card <file.svg>` | Save a card (an SVG picture) of your score for your GitHub profile, instead of printing the report. |
| `--readme <file>` | Write your merged pull requests as a list of links into this file, between the `pr-scoreboard` marker lines, instead of printing the report. |
| `--setup-card` | Inside your profile repository: add the workflow that updates the card (and the `--readme` list) every day. Uses `--goal`, `--since`, `--exclude-owner`, `--card` and `--readme` if you give them. |
| `--json` | Print the result as JSON (a format other programs can read) instead of text. With `--card` or `--readme`, the JSON is printed too, and the "Saved" line goes to stderr. |
| `-h`, `--help` | Show the help. |
| `-v`, `--version` | Show the version. |

## Good to know

- **Windows PowerShell:** if you see *"running scripts is disabled on this system"*, type `npx.cmd` instead of `npx`.
- **More than 8 open pull requests, or "rate limit reached"?** [Set a token](https://github.com/animatorluffy/pr-scoreboard/blob/main/docs/guide.md#checking-more-than-8-pull-requests).
- **The card stopped updating?** GitHub pauses scheduled workflows after 60 days without activity in the repository. Open the **Actions** tab and turn it back on.

The [guide](https://github.com/animatorluffy/pr-scoreboard/blob/main/docs/guide.md) has the rest: [what counts](https://github.com/animatorluffy/pr-scoreboard/blob/main/docs/guide.md#what-counts), a [full example report](https://github.com/animatorluffy/pr-scoreboard/blob/main/docs/guide.md#example) and the [limits](https://github.com/animatorluffy/pr-scoreboard/blob/main/docs/guide.md#limits).

## See also

[can-i-contribute](https://www.npmjs.com/package/can-i-contribute), by the same author, checks a project **before** you start: whether it takes outside pull requests and AI help, what its rules are, and whether the issue is still free.

## License

MIT
