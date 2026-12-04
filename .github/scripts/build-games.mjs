// Builds the landing page's game cards.
// Sources: every public, non-archived, non-template DanDoesGamedev repo with a ddgd.json at its root,
// plus games.static.json (games hosted elsewhere, e.g. itch.io).
// Writes the cards between <!-- games:start --> and <!-- games:end --> in index.html.
// Run: GITHUB_TOKEN=... node .github/scripts/build-games.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const ORG = 'DanDoesGamedev';
const SITE = `${ORG.toLowerCase()}.github.io`;
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'ddgd-hub-sync' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function api(path) {
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.json();
}

async function listRepos() {
  const repos = [];
  for (let page = 1; ; page++) {
    const batch = await api(`/orgs/${ORG}/repos?type=public&per_page=100&page=${page}`);
    repos.push(...batch);
    if (batch.length < 100) return repos;
  }
}

async function manifest(repo) {
  const file = await api(`/repos/${ORG}/${repo}/contents/ddgd.json`);
  if (!file) return null;
  try {
    return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  } catch {
    console.warn(`${repo}: ddgd.json is not valid JSON, skipped`);
    return null;
  }
}

const site = url => new URL(url).hostname.split('.').slice(-2).join('.'); // dandoesathing.itch.io -> itch.io
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const games = [];
for (const r of await listRepos()) {
  if (r.archived || r.is_template || r.name.toLowerCase() === SITE) continue;
  const m = await manifest(r.name);
  if (!m || m.status === 'hidden' || !m.title) continue;
  games.push({ ...m, href: m.url || `/${r.name}/`, where: m.url ? site(m.url) : `/${r.name}/` });
}
for (const m of JSON.parse(readFileSync('games.static.json', 'utf8'))) {
  games.push({ ...m, status: m.status || 'live', href: m.url, where: site(m.url) });
}
games.sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title));

const n = String(games.length).padStart(2, '0');
const cards = games.map((g, i) => {
  const tag = g.status === 'wip' ? `${g.tag} · in development` : g.tag;
  return `      <li class="deck-item">
        <a class="deck-card card" href="${esc(g.href)}" draggable="false">
          <span class="deck-meta" aria-hidden="true"><span>${String(i + 1).padStart(2, '0')} / ${n}</span><span>${esc(g.where)}</span></span>
          <h2 class="deck-title">${esc(g.title)}</h2>
        </a>
        <div class="deck-info">
          <p class="deck-tag">${esc(tag)}</p>
          <p class="deck-detail">${esc(g.detail)}</p>
        </div>
      </li>`;
}).join('\n');

const html = readFileSync('index.html', 'utf8');
const out = html.replace(/(<!-- games:start -->\n)[\s\S]*?(\n\s*<!-- games:end -->)/, `$1${cards}$2`);
if (out === html) {
  console.log(`No change (${games.length} games).`);
} else {
  writeFileSync('index.html', out);
  console.log(`Wrote ${games.length} cards: ${games.map(g => g.title).join(', ')}`);
}
