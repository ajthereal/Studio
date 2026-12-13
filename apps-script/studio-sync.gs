// Studio sync: keeps the "studio" tab in HQ Data up to date without Claude.
// Paste this as a new file in the AJHQ Apps Script project (it uses read_, write_ and ss_ from apps-script.gs),
// then run setupStudioSync once. No redeploy is needed, because the Studio app reads through the existing doGet.
//
// Every hour it:
//  1. reads the YouTube channel feed (last 15 uploads, public, no key) and fills in links, dates, covers and views,
//  2. looks in each video's Drive folder for raw files, the final edit and thumbnails,
//  3. writes one row to "studiostatus" saying whether it worked, so Studio can say so plainly.
// It never writes to YouTube, Notion, Buffer or Metricool. It only reads them (YouTube) or skips them.

const STUDIO_CHANNEL = 'UCiwGi39xkv_qGRbCDZGlSRA';   // youtube.com/@ajjonathanong
const STUDIO_PARENT_FOLDER = '';                      // Drive folder that holds the YT1, YT2… folders (filled in on the .txt copy)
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
