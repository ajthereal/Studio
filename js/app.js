// Studio app: loads the sheet, draws the cards, and says plainly when something did not work.
(function () {
  const D = window.StudioData, M = window.StudioModel, V = window.StudioView, esc = V.esc;
  const list = document.getElementById('list');
  const status = document.getElementById('status');
  const syncBtn = document.getElementById('sync');
  let busy = false, lastOk = 0, model = null;
  // To record is the first thing AJ sees. Videos and Reels live at #videos and #reels.
  let tab = location.hash === '#reels' ? 'reels' : location.hash === '#videos' ? 'videos' : 'record';
  const tabs = document.getElementById('tabs');

  // The tabs share one list. The tab lives in the address (#videos, #reels) so a refresh keeps it.
  function show(m) {
    if (m) model = m;
    if (!model) return;
    V.render(list, model, tab);
    tabs.hidden = false;
    tabs.querySelectorAll('[data-tab]').forEach(b => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      const t = b.dataset.tab;
      const n = t === 'reels' ? model.upcoming.length + model.posted.length : t === 'record' ? model.record.filter(x => x.group === 'week' || x.group === 'later').length : model.videos.length;
      b.querySelector('.count').textContent = n;
    });
  }
  function setTab(t, keepScroll) {
    tab = t;
    history.replaceState(null, '', t === 'record' ? location.pathname + location.search : '#' + t);
    show();
    if (!keepScroll) window.scrollTo(0, 0);
  }

  function setStatus(html, isError) {
    status.innerHTML = html;
    status.classList.toggle('is-error', !!isError);
  }
  function clock(iso) { return M.time(new Date(iso)); }
  function when(iso) {
    const d = new Date(iso), now = new Date();
    return M.ymd(d) === M.ymd(now) ? clock(iso) : M.shortDate(d) + ', ' + clock(iso);
  }

  // Small notes about the other syncs, so a stale Notion status never looks current.
  function notes(data) {
    const out = [];
    if (data.pipelineError) out.push('Notion details could not be read, so scripts show without their Notion status.');
    const n = data.notionSync;
    if (n) {
      const at = n.at ? new Date(String(n.at).replace(' ', 'T') + ':00+07:00') : null;
      if (String(n.ok) !== '1') out.push('The Notion sync failed' + (at ? ' at ' + when(at.toISOString()) : '') + (n.message ? ': ' + n.message : '') + '.');
      else if (at && Date.now() - at > 3 * 3600e3) out.push('Notion was last synced ' + when(at.toISOString()) + '.');
    }
    const s = data.studioSync;
    if (s && String(s.ok) !== '1') out.push('The Studio sync failed' + (s.message ? ': ' + s.message : '') + '.');
    return out;
  }

  function draw(data) {
    show(M.build(data.studio, data.pipeline, new Date()));
    const s = data.studioSync;
    const fresh = s && s.at ? ' Views and files as of ' + esc(when(String(s.at).replace(' ', 'T') + (String(s.at).length === 16 ? ':00+07:00' : ''))) + '.' : '';
    const extra = notes(data).map(esc).join(' ');
    setStatus('Synced ' + esc(when(data.at)) + '.' + fresh + (extra ? ' <span class="warn">' + extra + '</span>' : ''), false);
  }

  async function sync(quiet) {
    const cfg = D.config();
    if (!cfg) return connect();
    if (busy) return;
    busy = true; syncBtn.disabled = true; syncBtn.setAttribute('aria-busy', 'true');
    if (!quiet) setStatus('Checking for changes…');
    try {
      const data = await D.load(cfg);
      if (cfg.fromHQ) D.saveConfig(cfg.url, cfg.token);
      lastOk = Date.now();
      draw(data);
    } catch (e) {
      const c = D.cached();
      if ((e.kind === 'token' || e.kind === 'setup') && !c) return connect(e.message);
      const tail = c ? ' Showing what loaded ' + esc(when(c.at)) + '.' : '';
      setStatus(esc(e.message) + tail + ((e.kind === 'token' || e.kind === 'setup') ? ' <button class="linkish" type="button" data-act="connect">Fix the connection</button>' : ''), true);
    } finally {
      busy = false; syncBtn.disabled = false; syncBtn.removeAttribute('aria-busy');
    }
  }

  function connect(err, typed) {
    const cfg = typed || D.config() || {};
    document.body.classList.add('is-connect');
    tabs.hidden = true;
    list.innerHTML =
      '<form class="connect" id="cx" novalidate>' +
        '<h2>Connect Studio to HQ Data</h2>' +
        '<p>Studio reads your HQ Data sheet through the same AJHQ script HQ uses. Paste its address and secret code. Both stay on this device.</p>' +
        (err ? '<p class="err" role="alert">' + esc(err) + '</p>' : '') +
        '<label for="cu">Apps Script address</label>' +
        '<input id="cu" name="url" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(cfg.url || '') + '" required>' +
        '<label for="ct">Secret code</label>' +
        '<input id="ct" name="token" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(cfg.token || '') + '" required>' +
        '<p class="hint">They are the same ones in HQ, under Settings, then Sync. If HQ already works in this browser, Studio picks them up by itself.</p>' +
        '<div class="row"><button class="btn btn-primary" type="submit">Connect</button>' +
        (D.cached() ? '<button class="btn" type="button" data-act="back">Back to videos</button>' : '<a class="btn btn-link" href="?demo">See it with sample data</a>') + '</div>' +
      '</form>';
    setStatus('');
    const f = document.getElementById('cx');
    f.onsubmit = async ev => {
      ev.preventDefault();
      const url = f.url.value.trim(), token = f.token.value.trim();
      const typed = { url, token };
      if (!url || !token) return connect('Fill in both the address and the secret code.', typed);
      try { D.cleanUrl(url); } catch (e) { return connect(e.message, typed); }
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true; btn.textContent = 'Connecting…';
      try {
        const data = await D.load({ url, token });
        D.saveConfig(url, token);
        document.body.classList.remove('is-connect');
        lastOk = Date.now();
        draw(data);
      } catch (e) { connect(e.message, typed); }
    };
    if (!err) (cfg.url ? f.token : f.url).focus({ preventScroll: true });
  }

  document.addEventListener('click', ev => {
    const a = ev.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'connect') connect();
    if (a.dataset.act === 'back') { document.body.classList.remove('is-connect'); const c = D.cached(); if (c) draw(c); }
    if (a.dataset.act === 'video') {
      ev.preventDefault();
      const key = a.getAttribute('href').slice(1);
      setTab('videos', true);
      const card = document.getElementById(key);
      if (card) card.scrollIntoView({ block: 'start' });
    }
  });
  tabs.addEventListener('click', ev => {
    const b = ev.target.closest('[data-tab]');
    if (b && b.dataset.tab !== tab) setTab(b.dataset.tab);
  });
  syncBtn.onclick = () => { if (!document.body.classList.contains('is-connect')) sync(false); };
  document.getElementById('settings').onclick = () => connect();
  // Coming back to the app after a while: check again quietly.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !document.body.classList.contains('is-connect') && Date.now() - lastOk > 5 * 60e3) sync(true);
  });

  // ?demo shows the sample copy from 14 Dec that the design previews use, without touching the sheet.
  if (/[?&]demo\b/.test(location.search)) {
    const sc = document.createElement('script');
    sc.src = 'design/mock-data.js';
    sc.onload = () => {
      show(M.build(window.MOCK.studio, window.MOCK.pipeline, new Date(window.MOCK.now)));
      setStatus('Sample data as of Mon 14 Dec, 07:00. <a href="./">Open live data</a>');
    };
    sc.onerror = () => setStatus('The sample data could not be loaded. Check your connection.', true);
    document.body.appendChild(sc);
    syncBtn.hidden = true;
    return;
  }

  // Start: draw the last good copy at once, then check for changes.
  const c = D.cached();
  if (c && D.config()) { draw(c); setStatus('Showing what loaded ' + esc(when(c.at)) + '. Checking for changes…'); }
  sync(!!c);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* works without offline support */ });
})();
