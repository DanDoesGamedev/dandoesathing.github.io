// Builds the landing page's game cards.
// Sources: every public, non-archived, non-template DanDoesGamedev repo with a ddgd.json at its root,
// plus games.static.json (games hosted elsewhere, e.g. itch.io).
// Writes the cards between <!-- games:start --> and <!-- games:end --> in index.html.
// Run: GITHUB_TOKEN=... node .github/scripts/build-games.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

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

// Gameplay frames from capture_shots.py (assets/games/<slug>-1.jpg ...), else the single legacy image.
const shotsFor = g => {
  if (g.image) return [g.image];
  const base = slug(g.title), out = [];
  for (let k = 1; existsSync(`assets/games/${base}-${k}.jpg`); k++) out.push(`/assets/games/${base}-${k}.jpg`);
  if (!out.length && existsSync(`assets/games/${base}.jpg`)) out.push(`/assets/games/${base}.jpg`);
  return out;
};
const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const live = games.filter(g => g.status !== 'wip');
// Live games hosted here should have gameplay frames; flag any that don't (see DDGD.io README, "Gameplay screenshots").
for (const g of live) if (!/^https?:/.test(g.href) && !shotsFor(g).some(src => /-\d+\.jpg$/.test(src)))
  console.log(`::warning::${g.title} is live but has no gameplay screenshots. Add a "shots" block to its ddgd.json.`);
const wip = games.filter(g => g.status === 'wip');
const cards = live.map((g, i) => {
  const ext = /^https?:/.test(g.href);                       // leaves the site: gets the "opens elsewhere" icon
  const shots = shotsFor(g);
  // First frame is the card art; extra frames crossfade in while the card stays focused (index.js).
  const art = shots.map((src, k) => `\n          <img class="deck-art${k ? ' is-alt' : ''}" src="${esc(src)}" alt="" loading="lazy" draggable="false">`).join('');
  const out = ext ? `\n          <span class="deck-ext" title="Opens on ${esc(g.where)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="sr-only">Opens on ${esc(g.where)}</span></span>` : '';
  const tag = g.tag;
  return `      <li class="deck-item">
        <a class="deck-card card${ext ? ' is-ext' : ''}" href="${esc(g.href)}" draggable="false">${art}${out}
          <h2 class="deck-title">${esc(g.title)}</h2>
        </a>
        <div class="deck-info">
          <p class="deck-tag">${esc(tag)}</p>
          <p class="deck-detail">${esc(g.detail)}</p>
        </div>
      </li>`;
}).join('\n');

// In-development games: a scrolling strip at the foot of the page, not the carousel.
const strip = wip.map(g => `        <li class="wip-item"><a href="${esc(g.href)}"><span class="wip-title">${esc(g.title)}</span><span class="wip-tag">${esc(g.tag)}</span></a></li>`).join('\n');

const html = readFileSync('index.html', 'utf8');
const out = html
  .replace(/(<!-- games:start -->\n)[\s\S]*?(\n\s*<!-- games:end -->)/, `$1${cards}$2`)
  .replace(/(<!-- wip:start -->)[\s\S]*?(<!-- wip:end -->)/, `$1\n${strip}${strip ? '\n' : ''}      $2`);
if (out === html) {
  console.log(`No change (${live.length} live, ${wip.length} wip).`);
} else {
  writeFileSync('index.html', out);
  console.log(`Wrote ${live.length} cards (${live.map(g => g.title).join(', ')}) and ${wip.length} in development (${wip.map(g => g.title).join(', ')})`);
}
