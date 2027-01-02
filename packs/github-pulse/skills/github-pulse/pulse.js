// Weekly digest helper. Requires Node.js 18+ and no external modules.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const root = process.env.BRIDGE_HOME || path.resolve(__dirname, '../../../..');
const store = path.join(root, 'data', 'pack-store');
const dir = path.join(store, 'github-pulse', 'group-digests');
const DEFAULT_FIELDS = [
  {"id": "all", "label": "総合", "topics": []},
  {"id": "agents", "label": "AI エージェント", "topics": ["ai-agents", "ai-agent", "agents", "agentic-ai"]},
  {"id": "mcp", "label": "MCP", "topics": ["mcp", "model-context-protocol", "mcp-server"]},
  {"id": "local-first", "label": "ローカル優先", "topics": ["local-first", "self-hosted", "offline-first"]},
  {"id": "productivity", "label": "業務ツール", "topics": ["productivity", "note-taking", "knowledge-management", "pkm"]},
  {"id": "mobile", "label": "スマホ", "topics": ["capacitor", "pwa", "mobile-app"]}
];
const DEFAULT_WATCH = ["anthropics/claude-code", "openai/codex", "ionic-team/capacitor", "microsoft/playwright"];
const spam = /^beginner-|crack|keygen|activator|free-download|full-version|serial-key|license-key|nsfw|adult|porn|hentai|futa|waifu|aigirl|nude|undress|onlyfans|sexy?\b/i;
const weekKey = /^\d{4}-w\d{2}$/;
const dayMs = 86400000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const object = x => !!x && typeof x === 'object' && !Array.isArray(x);
const list = x => Array.isArray(x) ? x : [];
const files = () => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort() : [];

function today(now = new Date()) {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

function week(day) {
  // The Thursday of an ISO week determines its year. Use UTC arithmetic across DST.
  const start = day - ((new Date(day).getUTCDay() + 6) % 7) * dayMs;
  const year = new Date(start + 3 * dayMs).getUTCFullYear();
  const n = 1 + Math.floor((start + 3 * dayMs - Date.UTC(year, 0, 1)) / (7 * dayMs));
  return {week: year + '-w' + String(n).padStart(2, '0'), period: iso(start) + '〜' + iso(start + 6 * dayMs)};
}

let lastSearch = 0;
async function github(endpoint, params) {
  const headers = {Accept: 'application/vnd.github+json', 'User-Agent': 'github-pulse-pack'};
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  } else if (endpoint.startsWith('/search/')) {
    await wait(Math.max(0, lastSearch + 6500 - Date.now()));
    lastSearch = Date.now();
  }
  const url = new URL('https://api.github.com' + endpoint);
  url.search = new URLSearchParams(params).toString();
  const res = await fetch(url, {headers, signal: AbortSignal.timeout(20000), redirect: 'error'});
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('GitHub API error ' + res.status + ' for ' + endpoint);
  return res.json();
}

function slim(r) {
  return {name: r.full_name, desc: Array.from(r.description || '').slice(0, 200).join(''),
    lang: r.language || '', stars: r.stargazers_count || 0, topics: list(r.topics).slice(0, 6),
    created: (r.created_at || '').slice(0, 10), url: r.html_url};
}

async function collect(days, get = github, day = today()) {
  if (!Number.isSafeInteger(days) || days < 1) throw new Error('Expected a positive number of days');
  const file = path.join(store, 'github-pulse.json');
  const s = fs.existsSync(file) ? read(file) : {};
  if (!object(s)) throw new Error('Invalid GitHub settings');
  const trending = [], watched = [], past = [];
  const watch = Array.isArray(s.watch) ? s.watch : DEFAULT_WATCH;
  if (watch.some(n => typeof n !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(n) || n.split('/').some(x => /^\.{1,2}$/.test(x)))) {
    throw new Error('Expected owner/repository');
  }
  for (const f of list(s.fields).length ? s.fields : DEFAULT_FIELDS) {
    let q = 'created:>' + iso(day - days * dayMs) + ' stars:>=' + (days <= 7 ? 20 : 50);
    if (list(f.topics).length) q += ' topic:' + f.topics.join(',');
    const result = await get('/search/repositories', {q, sort:'stars', order:'desc', per_page:10});
    const items = list(result?.items).filter(r => ![r.full_name, ...list(r.topics)].some(t => spam.test(t)));
    trending.push({field: f.label, total: result?.total_count || 0, items: items.map(slim)});
  }
  const found = watch.length ? await get('/search/repositories', {q: watch.map(n => 'repo:' + n).join(' '), per_page:100}) : null;
  const repos = new Map(list(found?.items).map(r => [r.full_name.toLowerCase(), r]));
  for (const name of watch) {
    const info = repos.get(name.toLowerCase());
    if (!info) { watched.push({name, missing:true}); continue; }
    const releases = await get('/repos/' + name + '/releases', {per_page:3});
    const issues = await get('/search/issues', {q:'repo:' + name + ' is:issue created:>' + iso(day - 14 * dayMs),
      sort:'reactions', order:'desc', per_page:5});
    watched.push({...slim(info),
      releases: list(releases).filter(x => !x.draft).map(x => ({tag:x.tag_name, name:x.name || '',
        date:(x.published_at || '').slice(0,10), url:x.html_url})),
      hot: list(issues?.items).map(x => ({title:x.title, url:x.html_url, reactions:x.reactions?.total_count || 0,
        comments:x.comments || 0, pr:'pull_request' in x}))});
  }
  for (const name of files().reverse().slice(0, 4)) {
    try {
      const v = read(path.join(dir, name));
      past.push({key:name.slice(0,-5), title:v.index?.title, highlights:list(v.highlights).map(x => x.title)});
    } catch { console.error('Skipped unreadable digest: ' + name); }
  }
  return {...week(day), focus:s.focus || '', marks:object(s.marks) ? Object.keys(s.marks) : [],
    trending, watched, past_digests:past};
}

function validate(v) {
  const errors = [];
  const length = x => Array.from(String(x ?? '')).length;
  const blank = x => !String(x ?? '').trim();
  if (!object(v)) return ['digest must be an object'];
  if (typeof v.index?.week !== 'string' || !weekKey.test(v.index.week)) errors.push('invalid index.week');
  for (const key of ['title', 'period']) if (blank(v.index?.[key])) errors.push('index.' + key + ' is required');
  if (blank(v.summary) || length(v.summary) > 120) errors.push('summary must have 1-120 characters');
  if (!list(v.highlights).length || v.highlights.length > 5) errors.push('highlights must have 1-5 items');
  for (const k of ['ideas','numbers','sources']) if (v[k] != null && !Array.isArray(v[k])) errors.push(k + ' must be an array');
  for (const key of ['highlights','ideas']) list(v[key]).forEach((item,i) => {
    const prefix = key + '[' + i + '] ';
    if (blank(item?.title) || blank(item?.body)) errors.push(prefix + 'needs title and body');
    if (length(item?.hook) > 60 || length(item?.emoji) > 4) errors.push(prefix + 'hook or emoji too long');
  });
  if (list(v.numbers).length > 4) errors.push('numbers must have up to 4 items');
  list(v.numbers).forEach((n,i) => {
    if (blank(n?.value) || length(n.value) > 10 || blank(n.label)) errors.push('invalid numbers[' + i + ']');
  });
  list(v.sources).forEach((s,i) => {
    try { if (new URL(s.url).protocol !== 'https:') throw new Error(); }
    catch { errors.push('sources[' + i + '].url must be https'); }
  });
  if (Buffer.byteLength(JSON.stringify(v, null, 1)) > 256 * 1024) errors.push('digest is larger than 256 KiB');
  return errors;
}

function save(file) {
  const v = read(file);
  const errors = validate(v);
  if (errors.length) throw new Error(errors.join('\n'));
  const now = new Date();   // local day: the Today card shows the digest only on this day
  v.made = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  fs.mkdirSync(dir, {recursive:true});
  const target = path.join(dir, v.index.week + '.json');
  const temp = path.join(dir, randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, JSON.stringify(v, null, 1), {flag:'wx', mode:0o600});
    fs.renameSync(temp, target);
  } finally { fs.rmSync(temp, {force:true}); }
  console.log('✓ saved ' + target);
}

function check(key) {
  if (key !== undefined && !weekKey.test(key)) throw new Error('Invalid week');
  for (const name of key ? [key + '.json'] : files()) {
    try {
      const errors = validate(read(path.join(dir, name)));
      if (errors.length) throw new Error(errors.join('; '));
      console.log('✓ ' + name);
    } catch (err) {
      console.error('✗ ' + name + ': ' + err.message);
      process.exitCode = 1;
    }
  }
}

async function main([cmd = 'week', arg, value]) {
  if (cmd === 'week') console.log(JSON.stringify(week(today())));
  else if (cmd === 'collect') console.log(JSON.stringify(await collect(arg === '--days' ? Number(value) : 7), null, 1));
  else if (cmd === 'save' && arg) save(arg);
  else if (cmd === 'check') check(arg);
  else throw new Error('Usage: node pulse.js week | collect [--days N] | save draft.json | check [YYYY-wNN]');
}
if (require.main === module) main(process.argv.slice(2)).catch(err => {
  console.error('✗ ' + err.message);
  process.exitCode = 1;
});
module.exports = {week, validate, collect};
