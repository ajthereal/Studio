// Turns the rows Studio reads (tab "studio" + Notion "pipeline") into videos with their shorts,
// and works out the one next step for each video. No DOM here, so the mockups and the app share it.
(function (g) {
  const TZ = 'Asia/Jakarta';
  const NET = { yt: 'YouTube', ig: 'Instagram', tt: 'TikTok' };

  function parse(s, fb) { if (!s) return fb; try { return JSON.parse(s); } catch (e) { return fb; } }
  function day(iso) { return iso ? new Date(iso.length === 10 ? iso + 'T12:00:00+07:00' : iso) : null; }
  function fmt(d, o) { return d ? d.toLocaleDateString('en-GB', Object.assign({ timeZone: TZ }, o)) : ''; }
  function shortDate(d) { return fmt(d, { weekday: 'short', day: 'numeric', month: 'short' }); }
  // "today", "tomorrow" or "Mon 21 Dec", counted in Jakarta days.
  function rel(d, now) {
    if (!d) return '';
    const diff = Math.round((new Date(ymd(d) + 'T00:00:00Z') - new Date(ymd(now || new Date()) + 'T00:00:00Z')) / 864e5);
    return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : shortDate(d);
  }
  function time(d) { return d ? d.toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : ''; }
  function ymd(d) { return d ? fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/').reverse().join('-') : ''; }
  // Monday on or before the given date (the recording upload deadline for that week's video).
  function mondayBefore(d) {
    const x = new Date(ymd(d) + 'T12:00:00+07:00');
    const wd = (x.getUTCDay() + 6) % 7; // 0 = Monday
    return new Date(x.getTime() - (wd === 0 ? 7 : wd) * 864e5);
  }
  function views(posts) { return posts.reduce((a, p) => a + (Number(p.views) || 0), 0); }
  function fmtViews(n) { return n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1).replace('.0', '') + 'k' : String(n); }

  // A short's state from its posts: live (all sent), partly live, queued (all scheduled), or not scheduled.
  function shortState(posts) {
    if (!posts.length) return 'none';
    const sent = posts.filter(p => p.st === 'sent').length;
    if (sent === posts.length) return 'live';
    return sent ? 'partly' : 'queued';
  }

  function build(studioRows, pipeRows, now) {
    now = now || new Date();
    const notion = {};
    (pipeRows || []).forEach(r => { notion[r.id] = r; });
    const items = (studioRows || []).map(r => {
      // Buffer posts on schedule, so a queued post whose time has passed counts as out (until the sync confirms it).
      const posts = parse(r.posts, []).map(p => (p.st === 'scheduled' && p.at && new Date(p.at) < now ? Object.assign({}, p, { st: 'sent', assumed: true }) : p))
        .sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const files = parse(r.files, {});
      const n = r.notion ? notion[r.notion] : null;
      const nextPost = posts.find(p => p.st === 'scheduled');
      return {
        key: r.key, kind: r.kind, parent: r.parent, title: (r.title || '').replace(/^YT\d+\s*·\s*/, ''),
        code: (/^YT\d+/.exec(r.title || '') || [r.key])[0],
        notionId: r.notion, notionUrl: n && n.url ? n.url : (r.notion ? 'https://www.notion.so/' + r.notion.replace(/-/g, '') : ''),
        notionStatus: n ? n.st : '', notionPub: n ? n.pub : '',
        drive: r.drive, files: files, ytid: r.ytid, thumb: r.thumb,
        pub: day(r.pub), plannedPub: day((n && n.pub) || ''), posts: posts, note: r.note || '',
        views: views(posts), state: shortState(posts), nextPost: nextPost ? day(nextPost.at) : null,
        ytUrl: r.ytid ? (r.kind === 'video' ? 'https://www.youtube.com/watch?v=' : 'https://www.youtube.com/shorts/') + r.ytid : '',
        shorts: []
      };
    });
    const byKey = {};
    items.forEach(i => { byKey[i.key] = i; });
    items.forEach(i => { if (i.parent && byKey[i.parent]) byKey[i.parent].shorts.push(i); });
    const videos = items.filter(i => i.kind === 'video');
    videos.forEach(v => {
      v.shorts.sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
      v.shortViews = v.shorts.reduce((a, s) => a + s.views, 0);
      v.step = nextStep(v, now);
    });
    const reels = items.filter(i => i.kind === 'reel').sort((a, b) => (b.pub || 0) - (a.pub || 0));
    // Every short-form post, standalone reels and shorts cut from a video alike, for the Reels tab.
    const clips = items.filter(i => i.kind === 'reel' || i.kind === 'short').map(c => {
      c.from = c.parent && byKey[c.parent] ? byKey[c.parent].code : '';
      c.when = c.nextPost || lastAt(c.posts) || c.pub;
      c.step = reelStep(c, now);
      return c;
    });
    const upcoming = clips.filter(c => c.state !== 'live').sort((a, b) => (a.nextPost || 0) - (b.nextPost || 0));
    const posted = clips.filter(c => c.state === 'live').sort((a, b) => (b.when || 0) - (a.when || 0));
    // Order: what needs AJ soonest first, finished videos last.
    videos.sort((a, b) => (a.step.rank - b.step.rank) || ((a.step.due || 0) - (b.step.due || 0)) || ((b.pub || 0) - (a.pub || 0)));
    return { videos: videos, reels: reels, upcoming: upcoming, posted: posted, record: toRecord(pipeRows, items, now) };
  }

  // "Thu 10 Dec" from a Notion Record Batch like "Batch 3 · Thu 10 Dec", in the year that puts it nearest to now.
  function batchDay(s, now) {
    const m = /(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.exec(s || '');
    if (!m) return null;
    const mon = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[2]) / 3 + 1;
    const y = Number(ymd(now).slice(0, 4));
    const at = yy => day(yy + '-' + String(mon).padStart(2, '0') + '-' + m[1].padStart(2, '0'));
    return [y - 1, y, y + 1].map(at).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
  }

  // What still has to be recorded: Notion cards on Script Ready, unless Drive already has the raw file or it is out.
  // Ordered by the day it has to be recorded. Old dates and missing dates go in their own groups at the end.
  function toRecord(pipeRows, items, now) {
    const today = day(ymd(now));
    const byNotion = {};
    items.forEach(i => { if (i.notionId) byNotion[i.notionId] = i; });
    const out = [];
    (pipeRows || []).forEach(r => {
      if (r.st !== 'Script Ready' || (r.fmt !== 'YouTube' && r.fmt !== 'Reel')) return;
      const s = byNotion[r.id];
      if (s && ((s.files.raw || []).length || s.ytid || s.posts.length)) return;
      const t = String(r.t || '');
      const cut = t.indexOf(' · ');
      const video = r.fmt === 'YouTube';
      const pub = day(r.pub);
      const onDay = /on the day/i.test(r.batch || '');
      const batch = onDay ? null : batchDay(r.batch, now);
      const x = {
        id: r.id, video: video, key: s ? s.key : '', pub: pub, hook: r.hook || '',
        code: cut > 0 ? t.slice(0, cut) : '', title: cut > 0 ? t.slice(cut + 3) : t,
        url: r.url || 'https://www.notion.so/' + String(r.id).replace(/-/g, '')
      };
      if (!pub) { x.group = 'nodate'; x.step = { text: 'Give it a date in Notion', kind: 'calm' }; }
      else if (pub < today) { x.group = 'passed'; x.step = { text: 'Give it a new date in Notion, or drop it', kind: 'calm' }; }
      else {
        // Long videos: raw file in Drive by the Monday before. Reels: on the day, at the batch, or the day before they go out.
        const due = video ? mondayBefore(pub) : onDay ? pub : batch && batch >= today ? batch : new Date(pub.getTime() - 864e5);
        const r2 = rel(due, now), late = due < today;
        const by = r2 === 'today' || r2 === 'tomorrow' ? r2 : 'by ' + r2;
        x.due = due;
        x.step = video ? { text: late ? 'Record and upload, it was due ' + shortDate(due) : 'Record and upload ' + by, kind: late ? 'late' : 'todo' }
          : onDay ? { text: r2 === 'today' ? 'Film it today' : r2 === 'tomorrow' ? 'Film it tomorrow, ' + shortDate(due) : 'Film it on the day, ' + r2, kind: 'todo' }
          : batch && batch >= today ? { text: 'Record it in the ' + shortDate(batch) + ' batch', kind: 'todo' }
          : { text: 'Record it ' + by, kind: 'todo' };
        x.group = due - today < 7 * 864e5 ? 'week' : 'later';
        if (x.group === 'later') x.step.kind = 'calm';
      }
      out.push(x);
    });
    return out.sort((a, b) => ((a.due || a.pub || 0) - (b.due || b.pub || 0)) || ((a.pub || 0) - (b.pub || 0)));
  }

  // Exactly one next step per video. rank: 1 = needs AJ now, 2 = later, 3 = nothing to do.
  function nextStep(v, now) {
    const live = !!v.ytid;
    const s = v.shorts;
    const unsched = s.filter(x => x.state === 'none').length;
    const queued = s.filter(x => x.state === 'queued' || x.state === 'partly');
    const nextShort = queued.map(x => x.nextPost).filter(Boolean).sort((a, b) => a - b)[0];
    // A hand-written note in the sheet wins, but only while the video still has work in flight.
    if (v.note && (!live || queued.length || unsched)) return { text: v.note, kind: 'todo', rank: 1, due: new Date(now.getTime() + 864e5) };
    if (!live) {
      const pub = v.plannedPub;
      const deadline = pub ? mondayBefore(pub) : null;
      if (!v.notionId) return { text: 'Write the script', kind: 'todo', rank: 1, due: deadline };
      const raw = (v.files.raw || []).length;
      if (!raw) {
        const late = deadline && deadline < now;
        return { text: deadline ? (late ? 'Record and upload, it was due ' + shortDate(deadline) : 'Record and upload ' + (/^to/.test(rel(deadline, now)) ? '' : 'by ') + rel(deadline, now)) : 'Record and upload the raw file', kind: late ? 'late' : 'todo', rank: deadline && deadline - now > 5 * 864e5 ? 2 : 1, due: deadline };
      }
      if (!(v.files.final || []).length) return { text: 'Edit the video', kind: 'todo', rank: 1, due: pub };
      if (!(v.files.thumbs || []).length) return { text: 'Pick a thumbnail', kind: 'todo', rank: 1, due: pub };
      return { text: pub ? 'Schedule it for ' + shortDate(pub) : 'Schedule it on YouTube', kind: 'todo', rank: 1, due: pub };
    }
    if (!s.length) {
      if (v.pub && now - v.pub > 14 * 864e5) return { text: 'Live since ' + shortDate(v.pub) + '. No shorts were cut from it', kind: 'done', rank: 3, due: null };
      return { text: 'Cut shorts from this video', kind: 'todo', rank: 1, due: now };
    }
    if (unsched) return { text: unsched + (unsched === 1 ? ' short not scheduled' : ' shorts not scheduled'), kind: 'todo', rank: 1, due: now };
    if (nextShort) return { text: 'All set. Next short goes out ' + rel(nextShort, now) + ', ' + time(nextShort), kind: 'calm', rank: 2, due: nextShort };
    return { text: 'Done. ' + fmtViews(v.views + v.shortViews) + ' views across the video and shorts', kind: 'done', rank: 3, due: null };
  }

  function lastAt(posts) { const p = posts.filter(x => x.st === 'sent').pop(); return p ? day(p.at) : null; }

  // One next step per reel. A reel normally goes to Instagram, TikTok and YouTube.
  function reelStep(c, now) {
    const p = c.posts;
    if (!p.length) return { text: 'Schedule it in Buffer', kind: 'todo' };
    const next = p.find(x => x.st === 'scheduled');
    if (next) {
      const d = day(next.at);
      return { text: (c.state === 'partly' ? 'Next: ' : 'Goes out ') + rel(d, now) + ', ' + time(d) + ' on ' + NET[next.net], kind: 'calm' };
    }
    const on = Object.keys(NET).filter(n => p.some(x => x.net === n));
    const missing = Object.keys(NET).filter(n => on.indexOf(n) < 0);
    const last = lastAt(p);
    if (missing.length && last && now - last < 7 * 864e5) return { text: 'Not on ' + missing.map(n => NET[n]).join(' or ') + ' yet', kind: 'calm' };
    return { text: 'Done. ' + fmtViews(c.views) + ' views', kind: 'done' };
  }

  g.StudioModel = { build, rel, nextStep, shortDate, time, fmtViews, mondayBefore, NET, ymd };
})(typeof window !== 'undefined' ? window : globalThis);
