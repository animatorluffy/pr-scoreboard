const API = 'https://api.github.com';

export class GitHubError extends Error {}

const headerOf = (res, name) => (typeof res.headers?.get === 'function' ? res.headers.get(name) : undefined);

export function createClient({ token, fetchImpl = globalThis.fetch } = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'pr-scoreboard' };
  if (token) headers.Authorization = `Bearer ${token}`;

  async function request(path) {
    let res;
    try {
      res = await fetchImpl(`${API}${path}`, { headers });
    } catch {
      // No internet, DNS or proxy trouble: fetch throws a bare "fetch failed".
      throw new GitHubError('Could not reach GitHub. Check your internet connection and try again.');
    }
    if (res.ok) return { ok: true, body: await res.json() };
    if (res.status === 401 && token) {
      throw new GitHubError('GitHub did not accept your GITHUB_TOKEN (it may have expired). Make a new one, or unset GITHUB_TOKEN to run without it.');
    }
    const rateLimited = res.status === 429 || (res.status === 403 && headerOf(res, 'x-ratelimit-remaining') === '0');
    if (rateLimited) {
      throw new GitHubError(
        token
          ? 'GitHub rate limit reached. Wait a few minutes and try again.'
          : 'GitHub rate limit reached. Wait a while, or set a GITHUB_TOKEN environment variable to get a much higher limit.',
      );
    }
    return { ok: false, status: res.status };
  }

  // For data the report needs: anything other than "not found" is an error.
  async function api(path) {
    const res = await request(path);
    if (res.ok) return res.body;
    if (res.status === 404) return null;
    throw new GitHubError(`GitHub API error ${res.status} for ${path}`);
  }

  // For extra details (test runs, reviews...): if GitHub will not show them,
  // the report goes on without them.
  async function optional(path, fallback) {
    const res = await request(path);
    return res.ok ? res.body : fallback;
  }

  async function search(query, { perPage = 100, sort = 'updated' } = {}) {
    const q = encodeURIComponent(query);
    const res = await request(`/search/issues?q=${q}&per_page=${perPage}&sort=${sort}&order=desc`);
    if (res.ok) return { total: res.body.total_count, items: res.body.items ?? [] };
    if (res.status === 422) throw new GitHubError('GitHub could not search for that user. Check the username.');
    throw new GitHubError(`GitHub search failed (${res.status}).`);
  }

  async function getUser(login) {
    const user = await api(`/users/${encodeURIComponent(login)}`);
    if (!user) throw new GitHubError(`GitHub user "${login}" not found.`);
    // Organizations can't open pull requests, so their scoreboard is always empty.
    if (user.type === 'Organization') {
      throw new GitHubError(`"${user.login}" is an organization. Give the username of a person: pull requests are opened by people.`);
    }
    return user.login;
  }

  async function getViewer() {
    const user = await api('/user');
    return user?.login ?? null;
  }

  async function getPullRequestDetails(owner, repo, number) {
    const base = `/repos/${owner}/${repo}`;
    // A pull request GitHub will not show (repository removed or blocked)
    // becomes "Could not read" instead of stopping the whole report.
    const pr = await optional(`${base}/pulls/${number}`, null);
    if (!pr) return null;
    const sha = pr.head?.sha;
    const lastCommentsPage = Math.max(1, Math.ceil((pr.comments ?? 0) / 100));
    const [reviews, comments, status, checks, runs] = await Promise.all([
      optional(`${base}/pulls/${number}/reviews?per_page=100`, []),
      pr.comments ? optional(`${base}/issues/${number}/comments?per_page=100&page=${lastCommentsPage}`, []) : [],
      sha ? optional(`${base}/commits/${sha}/status`, null) : null,
      sha ? optional(`${base}/commits/${sha}/check-runs?per_page=100`, null) : null,
      sha ? optional(`${base}/actions/runs?head_sha=${sha}&per_page=50`, null) : null,
    ]);
    return {
      pr,
      reviews: Array.isArray(reviews) ? reviews : [],
      comments: Array.isArray(comments) ? comments : [],
      statuses: status?.statuses ?? [],
      checkRuns: checks?.check_runs ?? [],
      workflowRuns: runs?.workflow_runs ?? [],
    };
  }

  return { search, getUser, getViewer, getPullRequestDetails };
}

export function repoFromApiUrl(url) {
  const match = String(url ?? '').match(/\/repos\/([^/]+)\/([^/]+)$/);
  return match ? { owner: match[1], repo: match[2], fullName: `${match[1]}/${match[2]}` } : null;
}
