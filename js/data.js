// Loads Studio's rows from the HQ Data sheet through the AJHQ Apps Script (same script HQ uses).
// The script address and key live only on this device (localStorage), never in the repo.
(function (g) {
  const CFG_KEY = 'studio-sync';   // Studio's own copy
  const HQ_KEY = 'hq-sync';        // HQ's, same origin on ajthereal.github.io, used if Studio has none
  const CACHE_KEY = 'studio-cache';
  const TABS = ['studio', 'pipeline', 'pipelinestatus', 'studiostatus'];

  function read(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode or full: keep working without saving */ } }

  function config() {
    const own = read(CFG_KEY);
    if (own && own.url && own.token) return own;
    const hq = read(HQ_KEY);
    if (hq && hq.url && hq.token) return { url: hq.url, token: hq.token, fromHQ: true };
    return null;
  }
  function saveConfig(url, token) { write(CFG_KEY, { url: url, token: token }); }
  function forget() { try { localStorage.removeItem(CFG_KEY); localStorage.removeItem(CACHE_KEY); } catch (e) { /* nothing to undo */ } }

  function cached() { return read(CACHE_KEY); }

  // A failure with a sentence AJ can act on. kind lets the app decide to show the connect screen.
  function fail(kind, message) { const e = new Error(message); e.kind = kind; return e; }

  function cleanUrl(u) {
    u = String(u || '').trim();
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(u)) throw fail('setup', 'That address is not an Apps Script web app. It should start with https://script.google.com/macros/s/ and end with /exec.');
    return u.replace(/\?.*$/, '');
  }

  async function load(cfg) {
    const url = cleanUrl(cfg.url) + '?token=' + encodeURIComponent(cfg.token) + '&names=' + TABS.join(',');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25000);
    let res, text;
    try {
      res = await fetch(url, { signal: ctl.signal, redirect: 'follow' });
      text = await res.text();
    } catch (e) {
      if (!navigator.onLine) throw fail('offline', 'You are offline, so Studio could not check for changes.');
      if (e.name === 'AbortError') throw fail('slow', 'The sheet took longer than 25 seconds to answer. Try again in a minute.');
      throw fail('network', 'Studio could not reach the HQ script. Check your connection, or that the script is still deployed.');
    } finally { clearTimeout(timer); }

    let j;
    try { j = JSON.parse(text); } catch (e) {
      throw fail('setup', 'The address answered with a web page instead of data. Make sure it is the AJHQ web app address ending in /exec, and that it is deployed for "Anyone".');
    }
    if (j.error === 'token') throw fail('token', 'The HQ script did not accept the secret code. Paste the same one HQ uses.');
    if (j.error) throw fail('server', 'The HQ script had a problem: ' + (j.message || j.error) + '.');
    if (!j.tabs) throw fail('server', 'The HQ script is an older version that cannot read several tabs at once. Redeploy it from apps-script.gs in the hq repo.');

    const t = j.tabs;
    if (!t.studio || t.studio.error) throw fail('server', 'The "studio" tab could not be read from HQ Data' + (t.studio && t.studio.error ? ' (' + t.studio.error + ')' : '') + '.');
    if (!t.studio.rows.length) throw fail('empty', 'The "studio" tab in HQ Data is empty, so there is nothing to show yet.');

    const out = {
      at: new Date().toISOString(),
      studio: t.studio.rows,
      pipeline: t.pipeline && t.pipeline.rows ? t.pipeline.rows : [],
      pipelineError: t.pipeline && t.pipeline.error ? t.pipeline.error : '',
      notionSync: t.pipelinestatus && t.pipelinestatus.rows ? t.pipelinestatus.rows[0] || null : null,
      studioSync: t.studiostatus && t.studiostatus.rows ? t.studiostatus.rows[0] || null : null
    };
    write(CACHE_KEY, out);
    return out;
  }

  g.StudioData = { config, saveConfig, forget, cached, load, cleanUrl };
})(window);
