// Draws the video cards. Reads StudioModel output, writes HTML. Shared by the app and mockup A.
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

  function reels(list) {
    if (!list.length) return '';
    return '<details class="reels"><summary>' + list.length + ' reels not tied to a long video</summary><ul class="reel-list">' +
      list.map(r => '<li>' + (r.ytUrl ? '<a href="' + esc(r.ytUrl) + '" target="_blank" rel="noopener">' + esc(r.title) + '</a>' : esc(r.title)) +
        '<span>' + M.shortDate(r.pub) + ', ' + M.fmtViews(r.views) + ' views</span></li>').join('') + '</ul></details>';
  }

  function render(el, model) {
    const active = model.videos.filter(v => v.step.rank < 3);
    const done = model.videos.filter(v => v.step.rank === 3);
    el.innerHTML = active.map(card).join('') +
      (done.length ? '<h2 class="group">Finished</h2>' + done.map(card).join('') : '') + reels(model.reels);
  }

  g.StudioView = { render, esc };
})(window);
