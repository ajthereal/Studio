// Draws the video cards and the reel cards. Reads StudioModel output, writes HTML. Shared by the app and mockup A.
(function (g) {
  const M = g.StudioModel;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NETS = { yt: 'YT', ig: 'IG', tt: 'TT' };

  function frame(v) {
    if (v.thumb) return '<img class="frame-img" src="' + esc(v.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">';
    const when = v.plannedPub ? M.shortDate(v.plannedPub) : 'No date yet';
    return '<div class="slate" aria-hidden="true"><span class="slate-code">' + esc(v.code) + '</span><span class="slate-when">' + esc(when) + '</span></div>';
  }

  // The five things a long video needs, in order. Done ones get a filled mark.
  function track(v) {
    const live = !!v.ytid;
    const f = v.files || {};
    const steps = [
      ['Script', !!v.notionId],
      ['Raw', live || (f.raw || []).length > 0],
      ['Edit', live || (f.final || []).length > 0],
      ['Thumbnail', live || (f.thumbs || []).length > 0],
      ['Live', live]
    ];
    return '<ol class="track" aria-label="Progress">' + steps.map(s =>
      '<li class="' + (s[1] ? 'is-done' : '') + '"><span class="tick" aria-hidden="true"></span>' + s[0] +
      '<span class="sr"> ' + (s[1] ? 'done' : 'not yet') + '</span></li>').join('') + '</ol>';
  }

  function shortLine(s) {
    if (s.state === 'live') return '<span class="dot dot-live"></span>' + M.fmtViews(s.views) + ' views';
    if (s.state === 'partly') return '<span class="dot dot-live"></span>Going out, next ' + M.shortDate(s.nextPost);
    if (s.state === 'queued') return '<span class="dot dot-queued"></span>' + M.shortDate(s.nextPost);
    return '<span class="dot dot-none"></span>Not scheduled';
  }

  function shortTile(s, i) {
    const nets = s.posts.map(p => '<span class="net net-' + p.st + '" title="' + M.NET[p.net] + ' ' + (p.st === 'sent' ? 'posted' : 'scheduled') + '">' + NETS[p.net] + '</span>').join('');
    // The number sits behind the picture, so a cover that fails to load still leaves a tidy tile.
    const img = '<span class="tile-blank">' + (i + 1) + '</span>' + (s.thumb ? '<img src="' + esc(s.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '');
    const link = s.ytUrl ? ' href="' + esc(s.ytUrl) + '" target="_blank" rel="noopener"' : '';
    const tag = s.ytUrl ? 'a' : 'div';
    return '<li><' + tag + ' class="tile"' + link + '><span class="tile-img">' + img + '</span>' +
      '<span class="tile-title">' + esc(s.title) + '</span>' +
      '<span class="tile-state">' + shortLine(s) + '</span>' +
      '<span class="tile-nets">' + nets + '</span></' + tag + '></li>';
  }

  function links(v) {
    const out = [];
    if (v.notionUrl) out.push('<a href="' + esc(v.notionUrl) + '" target="_blank" rel="noopener">Script in Notion</a>');
    if (v.drive && v.drive !== 'x') out.push('<a href="https://drive.google.com/drive/folders/' + esc(v.drive) + '" target="_blank" rel="noopener">Drive folder</a>');
    if (v.ytUrl) out.push('<a href="' + esc(v.ytUrl) + '" target="_blank" rel="noopener">Watch on YouTube</a>');
    return out.length ? '<p class="links">' + out.join('') + '</p>' : '';
  }

  function meta(v) {
    if (v.ytid) return 'Live since ' + M.shortDate(v.pub) + ', ' + M.fmtViews(v.views) + ' views';
    if (v.plannedPub) return 'Planned for ' + M.shortDate(v.plannedPub);
    return 'No release date yet';
  }

  function card(v) {
    const sv = v.shorts.length ? '<div class="shorts"><h3>' + v.shorts.length + (v.shorts.length === 1 ? ' short' : ' shorts') +
      (v.shortViews ? '<span>' + M.fmtViews(v.shortViews) + ' views so far</span>' : '') + '</h3><ul class="tiles">' +
      v.shorts.map(shortTile).join('') + '</ul></div>' : '';
    return '<article class="card is-' + v.step.kind + '" id="' + esc(v.key) + '">' +
      '<p class="next"><span class="next-mark" aria-hidden="true"></span><span class="sr">Next step: </span>' + esc(v.step.text) + '</p>' +
      '<div class="card-body"><div class="frame">' + frame(v) + '</div>' +
      '<div class="info"><h2><span class="code">' + esc(v.code) + '</span> ' + esc(v.title) + '</h2>' +
      '<p class="meta">' + meta(v) + '</p>' + track(v) + links(v) + '</div></div>' + sv + '</article>';
  }

  // Reels tab: one card per reel or short, cover on the left, one line per network.
  function postRow(p) {
    const when = p.st === 'sent' ? 'Posted ' + M.shortDate(new Date(p.at)) : M.shortDate(new Date(p.at)) + ', ' + M.time(new Date(p.at));
    const v = p.st === 'sent' && p.views != null && p.views !== '' ? '<span class="post-views">' + M.fmtViews(Number(p.views) || 0) + ' views</span>' : '';
    const inner = '<span class="net net-' + p.st + '">' + NETS[p.net] + '</span><span class="post-when">' +
      '<span class="sr">' + M.NET[p.net] + ', </span>' + when + '</span>' + v;
    return '<li>' + (p.url ? '<a class="post" href="' + esc(p.url) + '" target="_blank" rel="noopener">' + inner + '</a>' : '<span class="post">' + inner + '</span>') + '</li>';
  }

  function reelCard(c) {
    const cover = '<span class="reel-cover"><span class="tile-blank" aria-hidden="true">' + (NETS[(c.posts[0] || {}).net] || '') + '</span>' +
      (c.thumb ? '<img src="' + esc(c.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '') + '</span>';
    const from = c.from ? '<a class="from" href="#' + esc(c.parent) + '" data-act="video">From ' + esc(c.from) + '</a>' : '';
    const rows = c.posts.length ? '<ul class="posts">' + c.posts.map(postRow).join('') + '</ul>' : '<p class="meta">Not in Buffer yet</p>';
    return '<article class="card reel is-' + c.step.kind + '">' +
      '<p class="next"><span class="next-mark" aria-hidden="true"></span><span class="sr">Next step: </span>' + esc(c.step.text) + '</p>' +
      '<div class="reel-body">' + cover + '<div class="reel-info"><h3>' + esc(c.title) + '</h3>' + from + rows + '</div></div></article>';
  }

  function reelsView(model) {
    const sec = (title, list) => list.length ? '<h2 class="group">' + title + '</h2><div class="reel-grid">' + list.map(reelCard).join('') + '</div>' : '';
    if (!model.upcoming.length && !model.posted.length) return '<p class="empty">No reels yet. Reels show here once they are in the studio tab of HQ Data.</p>';
    return sec('Coming up', model.upcoming) + sec('Posted', model.posted);
  }

  // To record: one card per Notion script still waiting for its recording, soonest first.
  function recCard(x) {
    const kind = x.video ? 'YouTube video' : 'Reel';
    const meta = x.pub ? kind + (x.video ? ', goes live ' : ', goes out ') + M.shortDate(x.pub) : kind + ', no date yet';
    const out = ['<a href="' + esc(x.url) + '" target="_blank" rel="noopener">Script in Notion</a>'];
    if (x.key) out.push('<a href="#' + esc(x.key) + '" data-act="video">Video card</a>');
    return '<article class="card rec is-' + x.step.kind + '">' +
      '<p class="next"><span class="next-mark" aria-hidden="true"></span><span class="sr">Next step: </span>' + esc(x.step.text) + '</p>' +
      '<div class="rec-body"><h3>' + (x.code ? '<span class="code">' + esc(x.code) + '</span> ' : '') + esc(x.title) + '</h3>' +
      '<p class="meta">' + esc(meta) + '</p>' + (x.hook ? '<p class="hook">' + esc(x.hook) + '</p>' : '') +
      '<p class="links">' + out.join('') + '</p></div></article>';
  }

  function recordView(model) {
    const list = model.record;
    if (!list.length) return '<p class="empty">Nothing to record. Scripts show here once they are on Script Ready in Notion.</p>';
    const pick = g => list.filter(x => x.group === g);
    const passed = pick('passed').reverse();
    const sec = (title, l, note) => l.length ? '<h2 class="group">' + title + '</h2>' + (note ? '<p class="group-note">' + note + '</p>' : '') +
      '<div class="reel-grid">' + l.map(recCard).join('') + '</div>' : '';
    const week = pick('week'), later = pick('later');
    return (week.length || later.length ? '' : '<p class="empty">Nothing planned to record in the coming weeks.</p>') +
      sec('Record this week', week) + sec('Later', later) +
      sec('Date passed', passed, 'Still on Script Ready in Notion, but the planned day is over.') +
      sec('No date yet', pick('nodate'));
  }

  function render(el, model, tab) {
    if (tab === 'record') { el.innerHTML = recordView(model); return; }
    if (tab === 'reels') { el.innerHTML = reelsView(model); return; }
    const active = model.videos.filter(v => v.step.rank < 3);
    const done = model.videos.filter(v => v.step.rank === 3);
    el.innerHTML = active.map(card).join('') +
      (done.length ? '<h2 class="group">Finished</h2>' + done.map(card).join('') : '');
  }

  g.StudioView = { render, esc };
})(window);
