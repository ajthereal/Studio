// Studio sync: keeps the "studio" tab in HQ Data up to date without Claude.
// Paste this as a new file in the AJHQ Apps Script project (it uses read_, write_ and ss_ from apps-script.gs),
// then run setupStudioSync once. No redeploy is needed, because the Studio app reads through the existing doGet.
//
// Every hour it:
//  1. every 3 hours, reads Buffer (your reels on Instagram, TikTok and YouTube): new reels get their own row,
//     schedule changes, links and views are kept up to date. Needs BUFFER_API_KEY in Script Properties,
//  2. reads the YouTube channel feed (last 15 uploads, public, no key) and fills in links, dates, covers and views,
//  3. looks in each video's Drive folder for raw files, the final edit and thumbnails,
//  4. writes one row to "studiostatus" saying whether it worked, so Studio can say so plainly.
// It never writes to YouTube, Notion, Buffer or Metricool. It only reads them.

const STUDIO_CHANNEL = 'UCiwGi39xkv_qGRbCDZGlSRA';   // youtube.com/@ajjonathanong
const STUDIO_PARENT_FOLDER = '';                      // Drive folder that holds the YT1, YT2… folders (filled in on the .txt copy)
const STUDIO_BUFFER_ORG = '6b1ebfce165f42d624e5a16c';   // Buffer organization
const STUDIO_BUFFER_CHANNELS = { '6b1ec06ece80d47a499e44a5': 'ig', '6b1ec246ce80d47a499e8b60': 'tt', '6b1ec2eece80d47a499ea48d': 'yt' };
const STUDIO_BUFFER_EVERY_MIN = 170;                  // Buffer's free plan allows about 3,000 API calls a month, so read it every 3 hours
const STUDIO_COLS = ['key', 'kind', 'parent', 'title', 'hook', 'notion', 'drive', 'files', 'ytid', 'pub', 'thumb', 'posts', 'note', 'src'];

function setupStudioSync() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncStudio') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncStudio').timeBased().everyHours(1).create();
  syncStudio();
}

function syncStudio() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  const problems = [];
  try {
    const rows = read_('studio');
    if (!rows.length) throw new Error('the studio tab is empty');
    try { studioBuffer_(rows); } catch (e) { problems.push('Buffer: ' + e.message); }
    try { studioYouTube_(rows); } catch (e) { problems.push('YouTube feed: ' + e.message); }
    try { studioDrive_(rows); } catch (e) { problems.push('Drive: ' + e.message); }
    write_('studio', rows.map(function (r) { const o = {}; STUDIO_COLS.forEach(function (k) { o[k] = r[k] == null ? '' : r[k]; }); return o; }));
  } catch (e) {
    problems.push(e.message);
  } finally {
    const stamp = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm');
    write_('studiostatus', [{ ok: problems.length ? '0' : '1', at: stamp, message: problems.join('; ').slice(0, 300) }]);
    lock.releaseLock();
  }
}

// ---------- Buffer: scheduled and sent reels (read-only) ----------
function studioBuffer_(rows) {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('BUFFER_API_KEY');
  if (!key) throw new Error('no API key yet. Add BUFFER_API_KEY in Project Settings, Script Properties');
  const last = Number(props.getProperty('STUDIO_BUFFER_AT') || 0);
  if (Date.now() - last < STUDIO_BUFFER_EVERY_MIN * 60000) return;

  const nodes = studioBufferFetch_(key);
  const complete = nodes.length < 300;
  props.setProperty('STUDIO_BUFFER_AT', String(Date.now()));

  // Where each Buffer post already lives in the sheet.
  const all = [];
  rows.forEach(function (r) {
    if (r.kind !== 'reel' && r.kind !== 'short') return;
    r._posts = studioJson_(r.posts, []);
    r._posts.forEach(function (p) { all.push({ row: r, p: p }); });
  });
  const byBid = {};
  all.forEach(function (x) { if (x.p.bid) byBid[x.p.bid] = x; });
  const longIds = {};
  rows.forEach(function (r) { if (r.kind === 'video' && r.ytid) longIds[r.ytid] = true; });
  const seen = {};
  const fresh = [];

  nodes.forEach(function (n) {
    const net = STUDIO_BUFFER_CHANNELS[n.channelId];
    const at = n.sentAt || n.dueAt;
    if (!net || !at) return;
    const video = (n.assets || []).filter(function (a) { return a.__typename === 'VideoAsset' || /^video\//.test(a.mimeType || ''); })[0];
    if (!video) return; // photo and carousel posts are not reels
    if (/youtube\.com\/watch/.test(video.source || '') || longIds[studioYtId_(video.source)]) return; // long videos have their own cards
    seen[n.id] = true;
    let x = byBid[n.id];
    // Rows loaded before this sync have no Buffer id yet: same network and the same minute means the same post.
    if (!x) x = all.filter(function (y) { return !y.p.bid && y.p.net === net && Math.abs(new Date(y.p.at) - new Date(at)) < 180000; })[0];
    // A post of a video that is already in a row on another network (Buffer keeps one upload id per video).
    if (!x && video.id) {
      const twin = all.filter(function (y) { return y.p.aid === video.id; })[0];
      if (twin) { x = { row: twin.row, p: { net: net } }; twin.row._posts.push(x.p); all.push(x); }
    }
    if (!x) { fresh.push({ n: n, net: net, at: at, video: video }); return; }
    studioBufferPost_(x.row, x.p, n, net, at, video);
    byBid[n.id] = x;
  });

  // Reels that are not in Studio yet: one new row per video, grouped by Buffer's upload id, or by caption and day.
  const groups = [];
  fresh.forEach(function (f) {
    const cap = studioCap_(f.n.text);
    let g = groups.filter(function (g) {
      if (f.video.id && g.aid === f.video.id) return true;
      return cap && g.cap === cap && Math.abs(new Date(g.at) - new Date(f.at)) < 2 * 864e5 && !g.nets[f.net];
    })[0];
    if (!g) { g = { aid: f.video.id || '', cap: cap, at: f.at, nets: {}, items: [] }; groups.push(g); }
    g.nets[f.net] = true;
    g.items.push(f);
  });
  groups.forEach(function (g) {
    const first = g.items.slice().sort(function (a, b) { return new Date(a.at) - new Date(b.at); })[0];
    const day = Utilities.formatDate(new Date(first.at), 'Asia/Jakarta', 'yyyyMMdd');
    let i = rows.length + 1, key;
    do { key = 'R-' + day + '-' + i++; } while (rows.some(function (r) { return r.key === key; }));
    const row = { key: key, kind: 'reel', parent: '', title: studioTitle_(first.n.text), hook: '', notion: '', drive: '', files: '',
      ytid: '', pub: '', thumb: '', posts: '', note: '', src: 'buffer sync ' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'), _posts: [] };
    g.items.forEach(function (f) { const p = { net: f.net }; row._posts.push(p); studioBufferPost_(row, p, f.n, f.net, f.at, f.video); });
    rows.push(row);
  });

  // A scheduled post that is no longer in Buffer was deleted or moved out of the window: drop it from Studio.
  const from = Date.now() - 2 * 3600000, to = Date.now() + 60 * 864e5;
  rows.forEach(function (r) {
    if (!r._posts) return;
    r._posts = r._posts.filter(function (p) {
      if (!complete || !p.bid || p.st !== 'scheduled' || seen[p.bid]) return true;
      const t = new Date(p.at).getTime();
      return !(t > from && t < to);
    });
    r._posts.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
    r.posts = JSON.stringify(r._posts);
    const sent = r._posts.filter(function (p) { return p.st === 'sent'; })[0];
    if (sent && !r.pub) r.pub = sent.at;
    delete r._posts;
  });
}

function studioBufferPost_(row, p, n, net, at, video) {
  p.net = net;
  p.st = n.status === 'sent' ? 'sent' : 'scheduled';
  p.at = new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z');
  p.bid = n.id;
  if (video.id) p.aid = video.id;
  let url = n.externalLink || '';
  if (!url && /youtube\.com\/shorts\//.test(video.source || '')) url = video.source;
  if (url) p.url = url;
  const yt = /youtube\.com\/shorts\/([\w-]{6,})/.exec(p.url || '');
  if (yt && !row.ytid) row.ytid = yt[1];
  const v = (n.metrics || []).filter(function (m) { return m.type === 'views'; })[0];
  if (p.st === 'sent' && v) p.views = v.value;
  if (p.st !== 'sent') p.views = null;
  if (!row.thumb && video.thumbnail && !/[?&]oe=/.test(video.thumbnail)) row.thumb = video.thumbnail; // skip Instagram links that expire
}

// Reads the posts from 3 weeks ago to 2 months ahead, at most 300 (3 calls).
function studioBufferFetch_(key) {
  const start = new Date(Date.now() - 21 * 864e5).toISOString(), end = new Date(Date.now() + 60 * 864e5).toISOString();
  const nodes = [];
  let after = null, withMetrics = true;
  for (let page = 0; page < 3; page++) {
    const q = 'query { posts(first: 100' + (after ? ', after: ' + JSON.stringify(after) : '') +
      ', input: { organizationId: "' + STUDIO_BUFFER_ORG + '", filter: { status: [scheduled, sent], channelIds: ' +
      JSON.stringify(Object.keys(STUDIO_BUFFER_CHANNELS)) + ', dueAt: { start: "' + start + '", end: "' + end + '" } } }) ' +
      '{ edges { node { id status text dueAt sentAt channelId externalLink assets { __typename mimeType source thumbnail ... on VideoAsset { id } }' +
      (withMetrics ? ' metrics { type value }' : '') + ' } } pageInfo { endCursor hasNextPage } } }';
    const res = UrlFetchApp.fetch('https://api.buffer.com', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + key }, payload: JSON.stringify({ query: q })
    });
    const code = res.getResponseCode();
    if (code === 401 || code === 403) throw new Error('Buffer did not accept the API key (' + code + '). Make a new key in Buffer, Settings, API');
    if (code === 429) throw new Error('Buffer says too many requests this month. Studio tries again in 3 hours');
    let body;
    try { body = JSON.parse(res.getContentText()); } catch (e) { throw new Error('Buffer answered ' + code + ' with something that is not JSON'); }
    if (body.errors && body.errors.length) {
      const msg = body.errors.map(function (e) { return e.message; }).join('; ');
      // Views need the insights permission on the key. Without it, read the posts anyway.
      if (withMetrics && /metric|insight|scope|permission/i.test(msg)) { withMetrics = false; page--; continue; }
      throw new Error(msg.slice(0, 200));
    }
    const data = body.data && body.data.posts;
    if (!data) throw new Error('Buffer answered ' + code + ' without posts');
    data.edges.forEach(function (e) { nodes.push(e.node); });
    if (!data.pageInfo || !data.pageInfo.hasNextPage) return nodes;
    after = data.pageInfo.endCursor;
  }
  return nodes;
}

function studioYtId_(u) { const m = /youtube\.com\/(?:shorts\/|watch\?v=)([\w-]{6,})/.exec(u || ''); return m ? m[1] : ''; }
function studioCap_(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 18); }
function studioTitle_(t) {
  const line = String(t || '').split('\n').map(function (s) { return s.trim(); }).filter(String)[0] || 'New reel';
  return line.length > 70 ? line.slice(0, 67).replace(/\s+\S*$/, '') + '…' : line;
}

// ---------- YouTube: public channel feed ----------
function studioYouTube_(rows) {
  const res = UrlFetchApp.fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + STUDIO_CHANNEL, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('YouTube answered ' + res.getResponseCode());
  const root = XmlService.parse(res.getContentText()).getRootElement();
  const atom = XmlService.getNamespace('http://www.w3.org/2005/Atom');
  const yt = XmlService.getNamespace('yt', 'http://www.youtube.com/xml/schemas/2015');
  const media = XmlService.getNamespace('media', 'http://search.yahoo.com/mrss/');
  const entries = root.getChildren('entry', atom).map(function (e) {
    const g = e.getChild('group', media), st = g && g.getChild('community', media) && g.getChild('community', media).getChild('statistics', media);
    return {
      id: e.getChildText('videoId', yt),
      title: e.getChildText('title', atom),
      published: e.getChildText('published', atom),
      views: st ? Number(st.getAttribute('views').getValue()) || 0 : null
    };
  });
  const byId = {};
  rows.forEach(function (r) { if (r.ytid) byId[r.ytid] = r; });
  const norm = function (s) { return String(s || '').toLowerCase().replace(/^yt\d+\s*·\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 28); };

  entries.forEach(function (en) {
    let r = byId[en.id];
    // A long video that just went live: match it to its planned row by the start of the title.
    if (!r) r = rows.filter(function (x) { return x.kind === 'video' && !x.ytid && norm(x.title) && norm(x.title) === norm(en.title); })[0];
    if (!r) return; // Unknown uploads are left alone, so nothing gets guessed onto the wrong card.
    r.ytid = en.id;
    if (!r.pub) r.pub = en.published;
    if (!r.thumb) r.thumb = 'https://i.ytimg.com/vi/' + en.id + '/' + (r.kind === 'video' ? 'mqdefault' : 'hqdefault') + '.jpg';
    const posts = studioJson_(r.posts, []);
    let p = posts.filter(function (x) { return x.net === 'yt'; })[0];
    if (!p) { p = { net: 'yt', st: 'sent', at: en.published, url: '', views: null }; posts.push(p); }
    p.st = 'sent';
    if (!p.url) p.url = r.kind === 'video' ? 'https://www.youtube.com/watch?v=' + en.id : 'https://www.youtube.com/shorts/' + en.id;
    if (en.views != null) p.views = en.views;
    r.posts = JSON.stringify(posts);
  });
}

// ---------- Drive: what is in each video's folder ----------
function studioDrive_(rows) {
  const parent = STUDIO_PARENT_FOLDER ? DriveApp.getFolderById(STUDIO_PARENT_FOLDER) : null;
  rows.filter(function (r) { return r.kind === 'video'; }).forEach(function (r) {
    const code = (/^YT\d+/.exec(r.title || '') || [r.key])[0];
    let folder = null;
    if (r.drive && r.drive !== 'x') { try { folder = DriveApp.getFolderById(r.drive); } catch (e) { folder = null; } }
    if (!folder && parent) {
      // Find a folder named like "YT3" or "YT3 - something" in the parent folder.
      const it = parent.getFolders();
      while (it.hasNext()) { const f = it.next(); if (new RegExp('^' + code + '\\b', 'i').test(f.getName())) { folder = f; break; } }
      if (folder) r.drive = folder.getId();
    }
    if (!folder) return;
    const found = { raw: [], final: [], thumbs: [], broll: 0 };
    studioWalk_(folder, '', found, 0);
    const old = studioJson_(r.files, {});
    if (old.script) found.script = old.script;
    r.files = JSON.stringify(found);
  });
}

// Sorts a folder's files into raw recordings, final edits and thumbnails, by subfolder name first, then file name.
function studioWalk_(folder, path, found, depth) {
  const files = folder.getFiles();
  while (files.hasNext()) {
    const f = files.next(), name = f.getName(), type = f.getMimeType(), where = (path + '/' + name).toLowerCase();
    const isVideo = /^video\//.test(type), isImage = /^image\//.test(type);
    const item = { id: f.getId(), name: name, size: f.getSize() };
    if (/b-?roll/.test(path.toLowerCase())) { if (isVideo || isImage) found.broll++; continue; }
    if (isImage && /thumb|cover/.test(where)) found.thumbs.push(item);
    else if (isVideo && /final|export|render|master|upload/.test(where)) found.final.push(item);
    else if (isVideo) found.raw.push(item);
  }
  if (depth > 1) return;
  const subs = folder.getFolders();
  while (subs.hasNext()) { const s = subs.next(); studioWalk_(s, path + '/' + s.getName(), found, depth + 1); }
}

function studioJson_(s, fallback) { if (!s) return fallback; try { return JSON.parse(s); } catch (e) { return fallback; } }
