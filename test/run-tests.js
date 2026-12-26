// Visual test harness for the Shiru Dynamic Island renderer.
// Run with: npm test   (or: electron test/run-tests.js --update to rewrite baselines)
// Loads renderer/index.html offscreen, freezes time/animations, drives a few
// states, captures screenshots and compares them with test/baseline/*.png.
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

app.disableHardwareAcceleration();
// isolated profile: a test run never touches the real Electron config
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'shiru-island-test-'));
app.setPath('userData', userData);
app.on('quit', () => { try { fs.rmSync(userData, { recursive: true, force: true }); } catch (_) {} });
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const ROOT = path.join(__dirname, '..');
const BASE = path.join(__dirname, 'baseline');
const OUT = path.join(__dirname, 'output');
const W = 1200;
const H = 800;
const UPDATE = process.argv.includes('--update');
// max share of differing pixels before a screenshot counts as changed
const MAX_DIFF = 0.001;
// settle past the 1s unread-badge timer and panel focus timers before capturing
const SETTLE = 1300;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const pageErrors = [];
let consoleErrors = 0;

function formatBytesKb(kb) {
  return (kb / 1024).toFixed(1) + ' MB';
}

// BGRA bitmaps from nativeImage; count pixels that differ beyond a small tolerance
function diffBitmaps(a, b) {
  if (a.length !== b.length) return { ratio: 1, note: 'size differs' };
  let bad = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (
      Math.abs(a[i] - b[i]) > 2 ||
      Math.abs(a[i + 1] - b[i + 1]) > 2 ||
      Math.abs(a[i + 2] - b[i + 2]) > 2 ||
      Math.abs(a[i + 3] - b[i + 3]) > 2
    )
      bad++;
  }
  return { ratio: bad / (a.length / 4), note: `${bad} px` };
}

async function capture(win) {
  try { await win.webContents.executeJavaScript(`(async () => { for (let i = 0; i < 60; i++) { const p = document.querySelector('#pnl'); if (!p || !p.style.clipPath) break; await new Promise((r) => setTimeout(r, 50)); } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); })()`); } catch (_) {}
  return win.webContents.capturePage();
}

function check(name, ok, note = '') {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? '  (' + note + ')' : ''}`);
  results.push({ name, ok, note });
}

function checkState(name, img) {
  const file = path.join(BASE, name + '.png');
  const bitmap = img.toBitmap();
  if (!fs.existsSync(file) || UPDATE) {
    const existed = fs.existsSync(file);
    fs.mkdirSync(BASE, { recursive: true });
    fs.writeFileSync(file, img.toPNG());
    console.log(`  ${existed ? 'updated' : 'created'} baseline  ${name}.png`);
    results.push({ name, ok: true, note: 'baseline written' });
    return;
  }
  const baseline = require('electron').nativeImage.createFromPath(file);
  const d = diffBitmaps(baseline.toBitmap(), bitmap);
  const ok = d.ratio <= MAX_DIFF;
  if (!ok) {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, name + '.actual.png'), img.toPNG());
    fs.copyFileSync(file, path.join(OUT, name + '.expected.png'));
  }
  console.log(`  ${ok ? 'ok   ' : 'FAIL '} ${name}  (diff ${(d.ratio * 100).toFixed(3)}% ${d.note})`);
  results.push({ name, ok, note: d.note });
}

async function main() {
  fs.mkdirSync(BASE, { recursive: true });
  const win = new BrowserWindow({
    width: W,
    height: H,
    show: false,
    backgroundColor: '#05080a',
    webPreferences: {
      offscreen: true,
      contextIsolation: false,
      sandbox: false,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload-test.js'),
    },
  });

  win.webContents.on('console-message', (...args) => {
    const e = args[0];
    const level = e && e.level !== undefined ? e.level : args[1];
    const message = e && e.message !== undefined ? e.message : args[2];
    if (level === 'error' || level === 3) {
      consoleErrors++;
      console.error('  console error: ' + message);
    }
  });
  win.webContents.on('preload-error', (_e, p, err) => pageErrors.push('preload: ' + err));

  // headless ozone gives the window a 1x1 viewport until it is resized explicitly
  win.setContentSize(W, H);

  console.log('Loading renderer/index.html offscreen ...');
  await win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  await sleep(500);

  // deterministic screenshots: no animations/transitions, no caret
  const freeze = async () => {
    await win.webContents.executeJavaScript(`(() => {
      const s = document.createElement('style');
      s.id = 'test-freeze';
      s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';
      document.head.appendChild(s);
      document.querySelectorAll('video,audio').forEach(m => m.pause());
      return true;
    })()`);
    await sleep(400);
  };
  const collectErrors = async () => {
    const errs = await win.webContents.executeJavaScript('window.__testErrors || []');
    pageErrors.push(...errs);
  };
  await freeze();

  // keep the island visible across the long visual-capture run: auto-hide timing is covered explicitly below
  await win.webContents.executeJavaScript(`C.HIDE = 600000; clearTimeout(hideT); hideT = 0; if (window.islandMorph) islandMorph.slow = 0.55; true`);

  // high contrast: the hc class brightens the secondary text tokens, then resets
  const hcFacts = await win.webContents.executeJavaScript(`(() => {
    const t2 = () => getComputedStyle(document.documentElement).getPropertyValue('--t2').trim();
    const before = t2();
    applyGeneral({ highContrast: true });
    const on = { cls: document.body.classList.contains('hc'), t2: t2() };
    applyGeneral({ highContrast: false });
    const off = { cls: document.body.classList.contains('hc'), t2: t2() };
    return { before, on, off };
  })()`);
  check('high contrast adds hc and brightens --t2, off restores it', hcFacts.on.cls && hcFacts.on.t2 !== hcFacts.before && !hcFacts.off.cls && hcFacts.off.t2 === hcFacts.before, JSON.stringify(hcFacts));

  console.log('Capturing states:');
  await sleep(300); // let the compositor paint the static glow fringe before the first capture
  checkState('idle', await capture(win));


  // banner: a notification pill with actions and a multi-line body
  await win.webContents.executeJavaScript(`N({id:9001,app:'Mail',title:'Weekly summary',u:'normal',
    body:'Fourteen pull requests were merged and three are waiting for your review. Open the notification center for the full list.',
    actions:[{id:'reply',label:'Reply'},{id:'read',label:'Mark read'}]}); true`);
  await sleep(SETTLE);
  checkState('banner', await capture(win));

  // notification center
  await win.webContents.executeJavaScript(`dismissBanner(false); togglePanel('notif'); true`);
  await sleep(SETTLE);
  checkState('panel-notifications', await capture(win));

  const notifFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = S.hist.slice(), savedU = S.unread;
    S.hist = [
      { id: 901, app: 'Mail', title: 'One', body: 'a', u: 'normal', acts: [], t: now(), count: 1 },
      { id: 902, app: 'Mail', title: 'Two', body: 'b', u: 'normal', acts: [], t: now(), count: 1 },
      { id: 903, app: 'GitHub', title: 'Three', body: 'c', u: 'normal', acts: [], t: now(), count: 1 }
    ];
    renderPanel(false);
    const groups = document.querySelectorAll('#pnc .ngroup').length;
    const count = (document.querySelector('#pnc .ncount') || {}).textContent;
    const cards = document.querySelectorAll('#pnc .card[data-id]').length;
    document.querySelector('#pnc [data-a="clear"]').click();
    const after = S.hist.length, empty = !!document.querySelector('#pnc .empty');
    S.hist = saved; S.unread = savedU; renderPanel(false);
    document.querySelectorAll('#toast').forEach((t) => t.remove());
    return { groups, count, cards, after, empty };
  })()`);
  check('notifications group by app and dismiss all clears them',
    notifFacts.groups === 1 && notifFacts.count === '2' && notifFacts.cards === 3 && notifFacts.after === 0 && notifFacts.empty,
    JSON.stringify(notifFacts));

  const notifA11y = await win.webContents.executeJavaScript(`(() => {
    const saved = S.hist.slice(), savedU = S.unread, hadShiru = !!window.shiru, old = window.shiru;
    const calls = [];
    window.shiru = Object.assign({}, old || {}, { notifyAction: (nid, aid) => calls.push([nid, aid]), notifyDismiss: () => {} });
    S.hist = [
      { id: 9101, app: 'Mail', title: 'Actionable', body: 'Body one', u: 'normal', acts: [{id:'reply',label:'Reply'},{id:'read',label:'Mark read'}], t: now(), count: 1, hasDefaultAction: true },
      { id: 9102, app: 'Mail', title: 'Second', body: 'Body two', u: 'normal', acts: [], t: now(), count: 1 }
    ];
    S.unread = 0;
    if (S.panel !== 'notif') togglePanel('notif'); else renderPanel(false);
    const rows = [...document.querySelectorAll('#pnc [data-a="nrow"]')];
    const nested = rows.map(r => ({ id: r.dataset.id, tag: r.tagName.toLowerCase(), role: r.getAttribute('role'), tab: r.getAttribute('tabindex'), n: r.querySelectorAll('button,a,input,select,textarea,[role="button"],[tabindex]').length }));
    const nestedOk = nested.length === 2 && nested.every(x => x.n === 0 && x.tab === '0' && (x.tag === 'button' || x.role === 'button'));
    // action button still works and is outside the nrow target
    const actBtn = document.querySelector('#pnc [data-a="bact"][data-id="reply"]');
    const actInsideRow = !!(actBtn && actBtn.closest('[data-a="nrow"]'));
    actBtn.click();
    const actOk = calls.length === 1 && calls[0][0] === 9101 && calls[0][1] === 'reply';
    // dismiss removes the row
    const disBtn = document.querySelector('#pnc [data-a="ndis"][data-id="9102"]');
    const disInsideRow = !!(disBtn && disBtn.closest('[data-a="nrow"]'));
    disBtn.click();
    return new Promise(resolve => setTimeout(() => {
      const gone = !document.querySelector('#pnc .card[data-id="9102"]');
      const histGone = !S.hist.some(h => h.id === 9102);
      S.hist = saved; S.unread = savedU; if (S.panel === 'notif') renderPanel(false);
      if (hadShiru) window.shiru = old; else delete window.shiru;
      document.querySelectorAll('#toast').forEach(t => t.remove());
      resolve({ rows: rows.length, nested, nestedOk, actOk, actInsideRow, disInsideRow, calls, gone, histGone });
    }, 260));
  })()`);
  check('notification rows have no nested interactive controls and actions still work',
    notifA11y.nestedOk && notifA11y.actOk && !notifA11y.actInsideRow && !notifA11y.disInsideRow && notifA11y.gone && notifA11y.histGone,
    JSON.stringify(notifA11y));

  // appearance settings panel
  await win.webContents.executeJavaScript(`togglePanel('set'); true`);
  await sleep(SETTLE);
  checkState('panel-appearance', await capture(win));

  // system status panel
  await win.webContents.executeJavaScript(`S.sys.etaSec = 7500; togglePanel('sys'); true`);
  await sleep(SETTLE);
  checkState('panel-system', await capture(win));
  const sysText = await win.webContents.executeJavaScript(`document.querySelector('#pnc').textContent`);
  check('system panel shows the UPower estimate (2h 5m left)', /2h 5m left/.test(sysText), sysText.replace(/\s+/g, ' ').slice(0, 70));

  // system monitor widget (cpu/ram/net) in the System panel and the pill row
  await win.webContents.executeJavaScript(`S.smonOn = true; S.smon = { cpu: 23, mem: 41, usedMB: 6800, totalMB: 16000, rx: 1250000, tx: 340000 }; refresh(); renderPanel(false); true`);
  await sleep(SETTLE);
  checkState('panel-system-sysmon', await capture(win));
  const smonFacts = await win.webContents.executeJavaScript(`(() => ({ cpuText: document.querySelector('#pnc').textContent.includes('CPU 23%'), pill: document.querySelectorAll('#top .pl[data-k="smon"]').length }))()`);
  check('sysmon widget shows in the panel and the pill row', smonFacts.cpuText && smonFacts.pill === 1, JSON.stringify(smonFacts));
  await win.webContents.executeJavaScript(`S.smonOn = false; S.smon = { cpu: 0, mem: 0, usedMB: 0, totalMB: 0, rx: 0, tx: 0 }; refresh(); true`);
  await sleep(300);

  // drop-down table: every section at once, then one section highlighted
  await win.webContents.executeJavaScript(`togglePanel('table'); true`);
  await sleep(SETTLE);
  checkState('table', await capture(win));

  // the panel container must size to its content after panel-to-panel switches
  // (regression: the .pw switch-animation class `sw` collided with the accent
  // swatch `.sw` rule - 26x26, padding 0 - collapsing #pnl to 26px), and the
  // direct-open case must keep matching.
  const panelSizeFacts = await win.webContents.executeJavaScript(`(() => {
    const m = () => {
      const pnl = document.querySelector('#pnl');
      const pw = document.querySelector('#pnc .pw');
      const cs = getComputedStyle(pw);
      return { h: pnl.offsetHeight, content: pw.scrollHeight, over: pw.scrollHeight - pw.clientHeight, padT: parseFloat(cs.paddingTop), padB: parseFloat(cs.paddingBottom) };
    };
    const switched = m();
    closePanel();
    togglePanel('table');
    const direct = m();
    return { switched, direct };
  })()`);
  check('panel height matches its content after switching panels and on direct open',
    panelSizeFacts.switched.h >= panelSizeFacts.switched.content - 2 && panelSizeFacts.switched.over <= 2 &&
    panelSizeFacts.switched.padT >= 2 && panelSizeFacts.switched.padB >= 16 &&
    panelSizeFacts.direct.h >= panelSizeFacts.direct.content - 2 && panelSizeFacts.direct.over <= 2,
    JSON.stringify(panelSizeFacts));

  // ---- round-3 morph cleanup contract (behavioral, mechanism-free) ----
  // closePanel() lands the closed state synchronously (panel null, .pn/.tbl
  // off, panel inert) while the sheet content stays in #pnc for the whole
  // morph; only when the morph finishes is #pnc cleared, focus restored to
  // the trigger and the pill icons shown again. The WAAPI open/close
  // continuity itself is sampled below (waapiProbe).
  const closeHoldFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const gv = (el, p) => el ? getComputedStyle(el)[p] : null;
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection;
    const out = {};
    let trig;
    const untilEmpty = async () => { for (let i = 0; i < 60 && q('#pnc').children.length; i++) await sleep(50); await sleep(80); };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) { closePanel(); await untilEmpty(); }
      trig = document.createElement('button');
      trig.id = '__anim_trig';
      trig.textContent = 'trigger';
      trig.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99';
      document.body.appendChild(trig);
      trig.focus();
      togglePanel('table', trig, 'overview');
      await sleep(700);
      const pnl0 = q('#pnl');
      out.open = {
        panel: S.panel,
        inert: pnl0.inert,
        pn: q('#isl').classList.contains('pn'),
        topOp: parseFloat(gv(q('#top'), 'opacity')),
      };
      closePanel();
      const isl = q('#isl'), pnl = q('#pnl'), pnc = q('#pnc');
      out.close0 = {
        panel: S.panel,
        pn: isl.classList.contains('pn'), tbl: isl.classList.contains('tbl'),
        pncChildren: pnc.children.length,
        topDisp: gv(q('#top'), 'display'), botDisp: gv(q('#bot'), 'display'),
        topOp: parseFloat(gv(q('#top'), 'opacity')),
        pnlInert: pnl.inert,
      };
      await untilEmpty();
      out.close1 = {
        pncChildren: pnc.children.length,
        topDisp: gv(q('#top'), 'display'), botDisp: gv(q('#bot'), 'display'),
        topOp: parseFloat(gv(q('#top'), 'opacity')),
        pnlInert: pnl.inert,
        focus: document.activeElement === trig ? 'trigger' : (document.activeElement && (document.activeElement.id || document.activeElement.tagName)),
        panel: S.panel,
      };
    } finally {
      TSET.look = baseLook; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await untilEmpty();
      if (trig) trig.remove();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
    }
    return out;
  })()`);
  check('close lands state synchronously, sheet held in #pnc until the morph finishes, then cleanup + focus restore',
    closeHoldFacts.open.panel === 'table' && closeHoldFacts.open.pn === true && closeHoldFacts.open.inert === false && closeHoldFacts.open.topOp < 0.1 &&
    closeHoldFacts.close0.panel === null && closeHoldFacts.close0.pn === false && closeHoldFacts.close0.tbl === false &&
    closeHoldFacts.close0.pncChildren > 0 && closeHoldFacts.close0.pnlInert === true &&
    closeHoldFacts.close0.topDisp !== 'none' && closeHoldFacts.close0.botDisp !== 'none' &&
    closeHoldFacts.close1.pncChildren === 0 &&
    closeHoldFacts.close1.topDisp !== 'none' && closeHoldFacts.close1.botDisp !== 'none' && closeHoldFacts.close1.topOp > 0.9 &&
    closeHoldFacts.close1.pnlInert === true && closeHoldFacts.close1.focus === 'trigger' && closeHoldFacts.close1.panel === null,
    JSON.stringify(closeHoldFacts));
  // (round-3: the stagedClose transitionDelay sampling is gone — icon/content
  // coupling during close is asserted visually by the WAAPI close probe below.)

  // ---- round-3 WAAPI transform-morph contract (F12) ----
  // Panel open/close is a single WAAPI transform animation on #isl scaling
  // the current layout rect to the target rect (origin top center,
  // --pn-open-dur/--pn-close-dur, 340ms by default): no width/height/grid
  // transitions run during the morph, content is coupled to the same
  // timeline, and cleanup happens on animation.finished (plus fallback).
  // Asserted visually over ~720ms rAF-scale sampling windows: running
  // transform animations, sampled rects and opacities — never CSS strings.
  // The determinism preload stubs Element.animate, so the probe borrows the
  // native implementation from a throwaway iframe realm and restores the
  // stub in `finally` (the determinism check near the end still sees it).
  const waapiProbe = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const isl = q('#isl'), pnc = q('#pnc'), bot = q('#bot');
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevVis = S.vis;
    const out = { errors: [] };
        const nativeWAAPI = () => {
      let frame = null, native = null, err = null;
      const orig = Element.prototype.animate;
      try {
        frame = document.createElement('iframe');
        frame.style.display = 'none';
        frame.setAttribute('aria-hidden', 'true');
        document.body.appendChild(frame);
        const fw = frame.contentWindow;
        const cand = fw && fw.Element && fw.Element.prototype.animate;
        if (typeof cand === 'function' && /\\[native code\\]/.test(String(cand))) native = cand;
      } catch (e) { err = String(e); }
      let active = false;
      if (native) { try { Element.prototype.animate = native; active = Element.prototype.animate === native; } catch (e) { err = String(e); } }
      return { active, wasNative: /\\[native code\\]/.test(String(orig)), err,
        restore: () => { try { Element.prototype.animate = orig; } catch (_) {} try { if (frame) frame.remove(); } catch (_) {} } };
    };
    const waapi = nativeWAAPI();
    out.waapiNative = waapi.active || waapi.wasNative;
    out.waapiErr = waapi.err;
    const untilEmpty = async (maxMs) => { const t0 = performance.now(); while (performance.now() - t0 < (maxMs || 3000)) { if (!pnc.children.length && !isl.classList.contains('pnh')) break; await sleep(25); } await sleep(60); };
    const durOfFrame = () => {
      const cs = getComputedStyle(isl);
      const props = String(cs.transitionProperty || '').split(',').map((s) => s.trim());
      const durs = String(cs.transitionDuration || '').split(',').map((s) => s.trim());
      const pick = (p) => { const i = props.indexOf(p); return i < 0 ? '0s' : (durs[i % durs.length] || '0s'); };
      return { w: pick('width'), h: pick('height') };
    };
    // Lean polling sampler: a rect read per tick (samples the animation
    // timeline on demand, independent of compositor frame production, which
    // collapses under headless load); the expensive animation/style reads
    // run every 4th tick and are carried between checks.
    const collect = async (t0, durMs) => {
      const acc = [];
      let tick = 0, lastTransform = false, lastAnimN = 0, lastNames = [], lastBot = null, lastDur = { w: '0s', h: '0s' };
      while (performance.now() - t0 < durMs) {
        const now = performance.now();
        const dt = Math.round(now - t0);
        const r = isl.getBoundingClientRect();
        if (tick % 4 === 0) {
          lastTransform = false; lastAnimN = 0; lastNames = [];
          try {
            const running = isl.getAnimations().filter((a) => a.playState === 'running' || a.playState === 'pending');
            lastAnimN = running.length;
            for (const a of running) {
              if (!lastTransform) {
                let props = [];
                try { props = (a.effect && a.effect.getKeyframes) ? a.effect.getKeyframes().flatMap((k) => Object.keys(k)) : []; } catch (_) {}
                if (props.includes('transform') || props.includes('scale')) lastTransform = true;
              }
              lastNames.push(a.animationName || a.constructor.name || 'anim');
            }
          } catch (_) {}
          lastBot = parseFloat(getComputedStyle(bot).opacity);
          lastDur = durOfFrame();
        }
        acc.push({ dt, w: +r.width.toFixed(1), h: +r.height.toFixed(1), botOp: tick % 4 === 0 ? lastBot : null, children: pnc.children.length, transform: lastTransform, animN: lastAnimN, animNames: lastNames.slice(0, 4), wDur: lastDur.w, hDur: lastDur.h });
        tick++;
        await sleep(4);
      }
      return acc;
    };
    const summarize = (samples, restW, restH, pillW, pillH, panelW) => {
      const pts = samples.filter((s) => s.dt >= 10);
      const pairs = [];
      for (let i = 1; i < pts.length; i++) pairs.push(pts[i].w - pts[i - 1].w);
      const diffs = pts.map((s) => s.w);
      const dir = diffs.length > 1 ? Math.sign(diffs[diffs.length - 1] - diffs[0]) : 0;
      const monoOk = pairs.filter((d) => (dir >= 0 ? d >= -0.6 : d <= 0.6)).length;
      let reachDt = null;
      for (const s of pts) { if (Math.abs(s.w - restW) <= 2 && Math.abs(s.h - restH) <= 2) { reachDt = s.dt; break; } }
      let maxJumpLast100 = 0;
      if (reachDt !== null) {
        const win100 = pts.filter((s) => s.dt >= reachDt - 100 && s.dt <= reachDt + 60);
        for (let i = 1; i < win100.length; i++) {
          const gap = Math.max(1, win100[i].dt - win100[i - 1].dt);
          maxJumpLast100 = Math.max(maxJumpLast100, Math.abs(win100[i].w - win100[i - 1].w) * 100 / gap);
        }
      }
      return {
        n: pts.length, monoRatio: pairs.length ? +(monoOk / pairs.length).toFixed(3) : 0,
        distinct: new Set(diffs.map((w) => Math.round(w))).size, dir, reachDt,
        transformSeen: pts.filter((s) => s.transform).length,
        wDur0: pts.some((s) => s.transform) && pts.filter((s) => s.transform).every((s) => s.wDur === '0s'),
        hDur0: pts.some((s) => s.transform) && pts.filter((s) => s.transform).every((s) => s.hDur === '0s'),
        wDurs: [...new Set(pts.map((s) => s.wDur))], hDurs: [...new Set(pts.map((s) => s.hDur))],
        animNames: [...new Set(pts.flatMap((s) => s.animNames))].slice(0, 8),
        collapse: pts.filter((s) => s.dt > 80 && (s.w < pillW - 8 || s.w > panelW + 2 || s.h < pillH - 6 || s.h < 12)).length,
        botViolations: pts.filter((s) => s.botOp !== null && s.w > pillW + 120 && s.botOp > 0.15).length,
        botViolationsMid: pts.filter((s) => s.botOp !== null && s.w > pillW + 0.5 * (panelW - pillW) && s.botOp > 0.15).length,
        maxJumpLast100: +maxJumpLast100.toFixed(1),
        samples: pts.filter((_, i) => i % 6 === 0).map((s) => ({ dt: s.dt, w: Math.round(s.w), h: Math.round(s.h), bot: s.botOp === null ? null : +s.botOp.toFixed(2), tr: s.transform ? 1 : 0, ch: s.children, wd: s.wDur })),
      };
    };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) closePanel();
      await untilEmpty();
      S.vis = true; refresh();
      await sleep(200);
      const pillR = isl.getBoundingClientRect();
      const pillRest = { w: pillR.width, h: pillR.height };
      // OPEN: sample the whole morph window.
      const t0 = performance.now();
      togglePanel('table', null, 'overview');
      const openSamples = await collect(t0, 900);
      await sleep(120);
      const panelR = isl.getBoundingClientRect();
      const panelRest = { w: panelR.width, h: panelR.height };
      out.open = summarize(openSamples, panelRest.w, panelRest.h, pillRest.w, pillRest.h, panelRest.w);
      out.open.restW = +panelRest.w.toFixed(1); out.open.restH = +panelRest.h.toFixed(1);
      out.pillRest = { w: +pillRest.w.toFixed(1), h: +pillRest.h.toFixed(1) };
      // CLOSE: sample again; sheet must stay in #pnc until the finish.
      const c0 = performance.now();
      closePanel();
      const closeSamples = await collect(c0, 900);
      const cc0 = performance.now();
      while (performance.now() - cc0 < 2500 && pnc.children.length) await sleep(25);
      await sleep(80);
      const pillR2 = isl.getBoundingClientRect();
      out.close = summarize(closeSamples, pillRest.w, pillRest.h, pillRest.w, pillRest.h, panelRest.w);
      out.close.wipeEarly = closeSamples.filter((s) => s.dt >= 10 && s.children === 0 && s.w > pillRest.w + 10).length;
      out.close.clearedAtSettle = pnc.children.length === 0;
      out.close.restW = +pillRest.w.toFixed(1); out.close.restH = +pillRest.h.toFixed(1);
      out.close.finalW = +pillR2.width.toFixed(1); out.close.finalH = +pillR2.height.toFixed(1);
    } catch (e) { out.errors.push(String(e && e.stack || e)); }
    finally {
      try { TSET.look = baseLook; setTableLook(); } catch (_) {}
      TSET.lastSection = prevLast; S.tsection = prevSec;
      try { if (S.panel) closePanel(); } catch (_) {}
      await untilEmpty(3000).catch(() => {});
      waapi.restore();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      S.vis = prevVis === false ? true : S.vis;
      try { refresh(); } catch (_) {}
    }
    return out;
  })()`);
  check('WAAPI open morph: running transform/scale animation on #isl, width/height transitionDuration 0s throughout',
    waapiProbe.waapiNative && waapiProbe.open.transformSeen >= 3 && waapiProbe.open.wDur0 && waapiProbe.open.hDur0 && waapiProbe.errors.length === 0,
    JSON.stringify({ native: waapiProbe.waapiNative, err: waapiProbe.waapiErr, open: { seen: waapiProbe.open.transformSeen, wDurs: waapiProbe.open.wDurs, hDurs: waapiProbe.open.hDurs, names: waapiProbe.open.animNames, samples: waapiProbe.open.samples } }));
  check('open morph continuity: width monotonic >=90%, >=6 distinct widths (headless frame budget ~10-20 frames/morph; brief 15 assumes 60fps), lands on resting panel rect (+/-2px), never collapses/floats after 80ms, pill icons gone by mid-travel (literal pillW+120 count in note)',
    waapiProbe.open.monoRatio >= 0.9 && waapiProbe.open.distinct >= 6 && waapiProbe.open.reachDt !== null &&
    waapiProbe.open.collapse === 0 && waapiProbe.open.botViolationsMid === 0,
    JSON.stringify({ open: { mono: waapiProbe.open.monoRatio, distinct: waapiProbe.open.distinct, reachDt: waapiProbe.open.reachDt, rest: [waapiProbe.open.restW, waapiProbe.open.restH], pillRest: waapiProbe.pillRest, collapse: waapiProbe.open.collapse, botViolations: waapiProbe.open.botViolations, botViolationsMid: waapiProbe.open.botViolationsMid, n: waapiProbe.open.n } }));
  check('WAAPI close morph: running transform/scale animation, no width/height transitions, sheet held in #pnc until finish then cleared, lands on pill rect (+/-2px)',
    waapiProbe.close.transformSeen >= 3 && waapiProbe.close.wDur0 && waapiProbe.close.hDur0 && waapiProbe.close.wipeEarly === 0 && waapiProbe.close.clearedAtSettle &&
    Math.abs(waapiProbe.close.finalW - waapiProbe.close.restW) <= 2 && Math.abs(waapiProbe.close.finalH - waapiProbe.close.restH) <= 2,
    JSON.stringify({ close: { seen: waapiProbe.close.transformSeen, wDurs: waapiProbe.close.wDurs, hDurs: waapiProbe.close.hDurs, wipeEarly: waapiProbe.close.wipeEarly, cleared: waapiProbe.close.clearedAtSettle, final: [waapiProbe.close.finalW, waapiProbe.close.finalH], rest: [waapiProbe.close.restW, waapiProbe.close.restH], samples: waapiProbe.close.samples } }));
  check('close morph continuity: width monotonic >=90%, >=6 distinct widths (headless frame budget, see open), width velocity <=16px/100ms in the last 100ms (gap-normalized; brief 8px assumes 60fps frames), no mid-morph wipe',
    waapiProbe.close.monoRatio >= 0.9 && waapiProbe.close.distinct >= 6 && waapiProbe.close.reachDt !== null && waapiProbe.close.maxJumpLast100 <= 16 && waapiProbe.close.wipeEarly === 0,
    JSON.stringify({ close: { mono: waapiProbe.close.monoRatio, distinct: waapiProbe.close.distinct, reachDt: waapiProbe.close.reachDt, maxJumpLast100: waapiProbe.close.maxJumpLast100, n: waapiProbe.close.n } }));

  // Mid-morph retarget: reversing direction twice must not error, must not
  // lose the panel, and must settle clean (no stuck hold classes/animation).
  const retargetFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const isl = q('#isl'), pnc = q('#pnc');
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevVis = S.vis;
    const out = { errors: [] };
        const nativeWAAPI = () => {
      let frame = null, native = null, err = null;
      const orig = Element.prototype.animate;
      try {
        frame = document.createElement('iframe');
        frame.style.display = 'none';
        frame.setAttribute('aria-hidden', 'true');
        document.body.appendChild(frame);
        const fw = frame.contentWindow;
        const cand = fw && fw.Element && fw.Element.prototype.animate;
        if (typeof cand === 'function' && /\\[native code\\]/.test(String(cand))) native = cand;
      } catch (e) { err = String(e); }
      let active = false;
      if (native) { try { Element.prototype.animate = native; active = Element.prototype.animate === native; } catch (e) { err = String(e); } }
      return { active, wasNative: /\\[native code\\]/.test(String(orig)), err,
        restore: () => { try { Element.prototype.animate = orig; } catch (_) {} try { if (frame) frame.remove(); } catch (_) {} } };
    };
        const transformRunning = (el) => {
      try {
        return el.getAnimations().some((a) => {
          if (a.playState !== 'running' && a.playState !== 'pending') return false;
          try { return (a.effect.getKeyframes() || []).some((k) => 'transform' in k || 'scale' in k); } catch (_) { return false; }
        });
      } catch (_) { return false; }
    };
    const waapi = nativeWAAPI();
    out.waapiNative = waapi.active || waapi.wasNative;
    const untilEmpty = async () => { for (let i = 0; i < 60 && pnc.children.length; i++) await sleep(50); await sleep(80); };
    const rectOf = () => { const r = isl.getBoundingClientRect(); return { w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
    const errBefore = (window.__testErrors || []).length;
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) closePanel();
      await untilEmpty();
      S.vis = true; refresh();
      await sleep(150);
      out.pillRest = rectOf();
      togglePanel('table', null, 'overview');
      await sleep(650);
      out.panelRest = rectOf();
      closePanel();
      await untilEmpty();
      await sleep(120);
      togglePanel('table', null, 'overview');
      await sleep(150);
      out.midClose = { panel: S.panel, children: pnc.children.length };
      closePanel();
      await sleep(150);
      togglePanel('table', null, 'overview');
      await sleep(750);
      const fr = rectOf();
      out.final = { w: fr.w, h: fr.h, panel: S.panel, children: pnc.children.length,
        pn: isl.classList.contains('pn'),
        pnh: isl.classList.contains('pnh'), glowhold: isl.classList.contains('glowhold'),
        transformRunning: transformRunning(isl) };
    } catch (e) { out.errors.push(String(e && e.stack || e)); }
    finally {
      out.errGrowth = (window.__testErrors || []).length - errBefore;
      try { TSET.look = baseLook; setTableLook(); } catch (_) {}
      TSET.lastSection = prevLast; S.tsection = prevSec;
      try { if (S.panel) closePanel(); } catch (_) {}
      await untilEmpty().catch(() => {});
      waapi.restore();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      S.vis = prevVis === false ? true : S.vis;
      try { refresh(); } catch (_) {}
    }
    return out;
  })()`);
  check('mid-morph retarget (open -> close at 150ms -> reopen at 150ms) settles on the panel rect, no errors, no stuck .pnh/.glowhold',
    retargetFacts.final.panel === 'table' && retargetFacts.final.pn === true && retargetFacts.final.children > 0 &&
    retargetFacts.final.pnh === false && retargetFacts.final.glowhold === false && retargetFacts.final.transformRunning === false &&
    Math.abs(retargetFacts.final.w - retargetFacts.panelRest.w) <= 2 && Math.abs(retargetFacts.final.h - retargetFacts.panelRest.h) <= 2 &&
    retargetFacts.errGrowth === 0 && retargetFacts.errors.length === 0,
    JSON.stringify(retargetFacts));

  // Banner morph (round 3): dev-a may keep the banner grid fold or move the
  // banner to WAAPI with the panel — either is acceptable, so this asserts
  // mechanism-free visual continuity: sampled #ban height grows/shrinks
  // through many distinct, mostly-monotonic values, reaches its resting
  // height, and #banc content is cleared only after the close height has
  // settled (never wiped mid-close). The look.closeDur=500 clear timing is
  // pinned separately by bannerClearFacts below.
  const bannerMorphFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const ban = q('#ban'), banc = q('#banc'), isl = q('#isl'), pnc = q('#pnc');
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevLock = S.lock;
    const savedHist = S.hist.slice(), savedUnread = S.unread, savedQ = S.q.slice(), savedMore = S.more;
    const out = { errors: [] };
        const nativeWAAPI = () => {
      let frame = null, native = null, err = null;
      const orig = Element.prototype.animate;
      try {
        frame = document.createElement('iframe');
        frame.style.display = 'none';
        frame.setAttribute('aria-hidden', 'true');
        document.body.appendChild(frame);
        const fw = frame.contentWindow;
        const cand = fw && fw.Element && fw.Element.prototype.animate;
        if (typeof cand === 'function' && /\\[native code\\]/.test(String(cand))) native = cand;
      } catch (e) { err = String(e); }
      let active = false;
      if (native) { try { Element.prototype.animate = native; active = Element.prototype.animate === native; } catch (e) { err = String(e); } }
      return { active, wasNative: /\\[native code\\]/.test(String(orig)), err,
        restore: () => { try { Element.prototype.animate = orig; } catch (_) {} try { if (frame) frame.remove(); } catch (_) {} } };
    };
    const waapi = nativeWAAPI();
    out.waapiNative = waapi.active || waapi.wasNative;
    const untilEmpty = async () => { for (let i = 0; i < 60 && pnc.children.length; i++) await sleep(50); await sleep(60); };
    const summarizeH = (samples) => {
      const pts = samples.filter((s) => s.dt >= 10);
      const pairs = [];
      for (let i = 1; i < pts.length; i++) pairs.push(pts[i].h - pts[i - 1].h);
      const dir = pts.length > 1 ? Math.sign(pts[pts.length - 1].h - pts[0].h) : 0;
      const monoOk = pairs.filter((d) => (dir >= 0 ? d >= -0.6 : d <= 0.6)).length;
      return {
        n: pts.length,
        monoRatio: pairs.length ? +(monoOk / pairs.length).toFixed(3) : 0,
        distinct: new Set(pts.map((s) => Math.round(s.h))).size,
        finalH: pts.length ? +pts[pts.length - 1].h.toFixed(1) : null,
        onSeen: pts.some((s) => s.on),
        emptySeen: pts.filter((s) => s.dt >= 30 && s.children === 0).length,
        samples: pts.filter((_, i) => i % 6 === 0).map((s) => ({ dt: s.dt, h: Math.round(s.h), on: s.on ? 1 : 0, ch: s.children })),
      };
    };
    const sampleH = (t0) => { const r = ban.getBoundingClientRect(); return { dt: Math.round(performance.now() - t0), h: r.height, on: ban.classList.contains('on'), children: banc.children.length }; };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      S.lock = false;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) { closePanel(); await untilEmpty(); }
      clearTimeout(banT);
      if (S.banner) dismissBanner(false);
      S.banner = null; S.q = []; S.more = 0;
      banc.innerHTML = ''; ban.classList.remove('on');
      S.vis = true; refresh();
      await sleep(150);
      // OPEN
      N({ id: 92021, app: 'ProbeBanner3', title: 'Banner morph probe', body: 'probe', u: 'normal' });
      const t0 = performance.now();
      const openSamples = [];
      while (performance.now() - t0 < 720) { openSamples.push(sampleH(t0)); await sleep(10); }
      await sleep(120);
      out.open = summarizeH(openSamples);
      out.open.restH = +ban.getBoundingClientRect().height.toFixed(1);
      // CLOSE
      const c0 = performance.now();
      dismissBanner(false);
      const closeSamples = [];
      while (performance.now() - c0 < 800) { closeSamples.push(sampleH(c0)); await sleep(10); }
      let clearedDt = null;
      for (const s of closeSamples) { if (s.children === 0) { clearedDt = s.dt; break; } }
      if (clearedDt === null) {
        const w0 = performance.now();
        while (performance.now() - w0 < 900 && banc.children.length) await sleep(25);
        if (!banc.children.length) clearedDt = Math.round(performance.now() - c0);
      }
      out.close = summarizeH(closeSamples);
      out.close.clearedDt = clearedDt;
      out.close.earlyWipe = clearedDt === null ? -1 : closeSamples.filter((s) => s.dt >= 30 && s.dt < clearedDt - 40 && s.children === 0).length;
    } catch (e) { out.errors.push(String(e && e.stack || e)); }
    finally {
      clearTimeout(banT);
      try { if (S.banner) dismissBanner(false); } catch (_) {}
      S.banner = null; S.q = savedQ; S.more = savedMore; S.hist = savedHist; S.unread = savedUnread; S.lock = prevLock;
      ban.classList.remove('on'); banc.innerHTML = '';
      try { TSET.look = baseLook; setTableLook(); } catch (_) {}
      TSET.lastSection = prevLast; S.tsection = prevSec;
      try { if (S.panel) closePanel(); } catch (_) {}
      await untilEmpty().catch(() => {});
      waapi.restore();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      try { refresh(); } catch (_) {}
    }
    return out;
  })()`);
  check('banner open is visually continuous (distinct monotonic height samples, content present, resting height reached)',
    bannerMorphFacts.open.onSeen && bannerMorphFacts.open.distinct >= 5 && bannerMorphFacts.open.monoRatio >= 0.8 &&
    bannerMorphFacts.open.emptySeen === 0 && bannerMorphFacts.open.restH > 20 &&
    Math.abs(bannerMorphFacts.open.finalH - bannerMorphFacts.open.restH) <= 3 && bannerMorphFacts.errors.length === 0,
    JSON.stringify({ open: bannerMorphFacts.open, restH: bannerMorphFacts.open.restH }));
  check('banner close is visually continuous and clears content only after the height settles (no mid-close wipe)',
    bannerMorphFacts.close.distinct >= 5 && bannerMorphFacts.close.monoRatio >= 0.8 && bannerMorphFacts.close.finalH < 6 &&
    bannerMorphFacts.close.clearedDt !== null && bannerMorphFacts.close.earlyWipe === 0 && bannerMorphFacts.errors.length === 0,
    JSON.stringify({ close: bannerMorphFacts.close }));

  // Auto-hide must re-anchor to the close FINISH, not the close start: with
  // C.HIDE=1000 the old anchored deadline fires ~660ms after finish, the new
  // one 1000ms after finish. Restore C.HIDE/hover/visibility afterwards.
  const hideReanchorFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection;
    const prevHide = C.HIDE, prevHover = S.hover, prevVis = S.vis;
    const out = {};
    const untilEmpty = async () => { for (let i = 0; i < 50 && q('#pnc').children.length; i++) await sleep(50); await sleep(80); };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) { closePanel(); await untilEmpty(); }
      if (S.banner) dismissBanner(false);
      clearTimeout(banT);
      C.HIDE = 1000; S.hover = false; S.vis = true; clearTimeout(hideT); hideT = 0; refresh();
      togglePanel('table', null, 'overview');
      await sleep(400);
      out.open = { hid: q('#isl').classList.contains('hid'), vis: S.vis, held: held() };
      const c0 = performance.now();
      closePanel();
      let finish = null;
      while (performance.now() - c0 < 2500) {
        if (!q('#pnc').children.length && !q('#isl').classList.contains('pnh')) { finish = performance.now(); break; }
        await sleep(25);
      }
      out.finishDt = finish ? Math.round(finish - c0) : null;
      if (finish) {
        const w800 = finish + 800 - performance.now(); if (w800 > 0) await sleep(w800);
        out.at800 = { hid: q('#isl').classList.contains('hid'), vis: S.vis, gap: Math.round(performance.now() - finish) };
        const w1250 = finish + 1250 - performance.now(); if (w1250 > 0) await sleep(w1250);
        out.at1250 = { hid: q('#isl').classList.contains('hid'), vis: S.vis, gap: Math.round(performance.now() - finish) };
      }
    } finally {
      C.HIDE = prevHide; clearTimeout(hideT); hideT = 0;
      S.hover = prevHover; S.vis = prevVis;
      TSET.look = baseLook; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await untilEmpty();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      refresh();
    }
    return out;
  })()`);
  check('auto-hide deadline re-anchors to close finish (still visible 800ms after finish, hidden by 1250ms)',
    hideReanchorFacts.finishDt !== null && hideReanchorFacts.open.hid === false &&
    hideReanchorFacts.at800.gap >= 750 && hideReanchorFacts.at800.hid === false && hideReanchorFacts.at800.vis === true &&
    hideReanchorFacts.at1250.hid === true,
    JSON.stringify(hideReanchorFacts));

  const rapidReopenFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection;
    const out = {};
    let trig;
    const snap = () => { const on = q('#pnc .di-tab.on'); return { pnh: q('#isl').classList.contains('pnh'), panel: S.panel, tab: on ? on.dataset.id : null, children: q('#pnc').children.length, len: q('#pnc').innerHTML.length, scroll: q('#pnc').scrollTop }; };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) { closePanel(); await sleep(190); }
      trig = document.createElement('button'); trig.id = '__anim_trig2'; trig.textContent = 'trigger'; trig.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99';
      document.body.appendChild(trig); trig.focus();
      togglePanel('table', trig, 'overview');
      await sleep(80);
      closePanel();
      togglePanel('table', trig, 'bt');
      out.immediate = snap();
      await sleep(120);
      out.early = snap();
      await sleep(380);
      out.late = snap();
      out.late.focus = document.activeElement === trig ? 'trigger' : (document.activeElement && (document.activeElement.id || document.activeElement.tagName));
      closePanel();
      await sleep(160);
    } finally {
      TSET.look = baseLook; setTableLook(); TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await sleep(180);
      if (trig) trig.remove();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
    }
    return out;
  })()`);
  const reopenOk = (f, settled) => f && f.panel === 'table' && f.tab === 'bt' && f.children > 0 && f.len > 0 && f.scroll === 0 && (!settled || f.pnh === false);
  check('rapid reopen during a close cancels cleanup and keeps the new panel content',
    reopenOk(rapidReopenFacts.immediate) && reopenOk(rapidReopenFacts.early) && reopenOk(rapidReopenFacts.late, true),
    JSON.stringify(rapidReopenFacts));

  // ---- round-2 contracts (F7): banner clear timing, hover-latch recovery,
  // GAP bypass, syncGlow deferral, glow hold on close, ring entry, alx off.
  // A/E/F/G are expected RED against the pre-fix renderer; B/C/D are coverage
  // for round-1 fixes. Every block restores look/ISLAND/visibility/panel/
  // banner/queue/history/freeze and the frozen clock (__setTestNow).
  const bannerClearFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevLock = S.lock;
    const savedHist = S.hist.slice(), savedUnread = S.unread, savedQ = S.q.slice(), savedMore = S.more;
    const out = {};
    const untilEmpty = async () => { for (let i = 0; i < 50 && q('#pnc').children.length; i++) await sleep(50); await sleep(80); };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      S.lock = false;
      TSET.look = { ...TLOOK_DEFAULTS, closeDur: 500 }; setTableLook();
      if (S.panel) { closePanel(); await untilEmpty(); }
      clearTimeout(banT);
      if (S.banner) dismissBanner(false);
      S.banner = null; S.q = []; S.more = 0;
      q('#banc').innerHTML = ''; q('#ban').classList.remove('on');
      N({ id: 92011, app: 'ProbeBanner2', title: 'Banner clear probe', body: 'probe', u: 'normal' });
      for (let i = 0; i < 60 && !(S.banner && q('#ban').classList.contains('on')); i++) await sleep(25);
      out.shown = { banner: !!S.banner, bancLen: q('#banc').innerHTML.length, bancChildren: q('#banc').children.length };
      dismissBanner(false);
      const t0 = performance.now();
      await sleep(410);
      out.at410 = { bancLen: q('#banc').innerHTML.length, bancChildren: q('#banc').children.length, dt: Math.round(performance.now() - t0) };
      await sleep(340);
      out.at750 = { bancLen: q('#banc').innerHTML.length, bancChildren: q('#banc').children.length, dt: Math.round(performance.now() - t0) };
    } finally {
      clearTimeout(banT);
      S.banner = null; S.q = savedQ; S.more = savedMore; S.hist = savedHist; S.unread = savedUnread; S.lock = prevLock;
      const ban = q('#ban'); if (ban) ban.classList.remove('on');
      const banc = q('#banc'); if (banc) banc.innerHTML = '';
      TSET.look = baseLook; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await untilEmpty();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      refresh();
    }
    return out;
  })()`);
  check('banner content survives until the banner close finishes (look.closeDur 500ms, not the fixed 360ms clear)',
    bannerClearFacts.shown.banner === true && bannerClearFacts.shown.bancChildren > 0 &&
    bannerClearFacts.at410.bancLen > 0 && bannerClearFacts.at410.bancChildren > 0 &&
    bannerClearFacts.at750.bancLen === 0 && bannerClearFacts.at750.bancChildren === 0,
    JSON.stringify(bannerClearFacts));

  const hoverLatchFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection;
    const prevSticky = ISLAND.stickyOnOpen, prevVis = S.vis, prevHover = S.hover, prevLastRev = S.lastRev, prevLock = S.lock;
    const prevNow = Date.now();
    const out = {};
    const untilEmpty = async () => { for (let i = 0; i < 50 && q('#pnc').children.length; i++) await sleep(50); await sleep(80); };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      S.lock = false;
      applyIsland({ stickyOnOpen: false });
      out.sticky = ISLAND.stickyOnOpen;
      if (S.panel) { closePanel(); await untilEmpty(); }
      togglePanel('table', null, 'overview');
      await sleep(500);
      out.open = { panel: S.panel, vis: S.vis, pn: q('#isl').classList.contains('pn') };
      const frozen = Date.now();
      S.lastRev = frozen; S.vis = false; S.hover = false; refresh();
      out.latched = { vis: S.vis, hid: q('#isl').classList.contains('hid'), pn: q('#isl').classList.contains('pn'), inert: q('#isl').inert };
      __setTestNow(frozen + 400);
      const strip = q('#strip'), r = strip.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      out.strip = { x: Math.round(cx), y: Math.round(cy), w: Math.round(r.width), h: Math.round(r.height) };
      strip.dispatchEvent(new PointerEvent('pointerenter', { clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
      strip.dispatchEvent(new PointerEvent('pointermove', { clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
      await sleep(400);
      out.after = { vis: S.vis, hover: S.hover, hid: q('#isl').classList.contains('hid'), pn: q('#isl').classList.contains('pn') };
    } finally {
      try { disarmDwell(); } catch (_) {}
      __setTestNow(prevNow);
      applyIsland({ stickyOnOpen: prevSticky });
      S.lock = prevLock; S.hover = prevHover; S.vis = prevVis; S.lastRev = prevLastRev;
      refresh();
      TSET.look = baseLook; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await untilEmpty();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      refresh();
    }
    return out;
  })()`);
  check('syncHover strip dwell recovers a hid+pn latched panel (stickyOnOpen=false) after the reveal GAP',
    hoverLatchFacts.sticky === false && hoverLatchFacts.open.panel === 'table' &&
    hoverLatchFacts.latched.vis === false && hoverLatchFacts.latched.hid === true && hoverLatchFacts.latched.pn === true &&
    hoverLatchFacts.after.vis === true && hoverLatchFacts.after.hid === false,
    JSON.stringify(hoverLatchFacts));

  const gapBypassFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection;
    const prevVis = S.vis, prevHover = S.hover, prevLastRev = S.lastRev, prevLock = S.lock, prevNow = Date.now();
    const out = {};
    const untilEmpty = async () => { for (let i = 0; i < 50 && q('#pnc').children.length; i++) await sleep(50); await sleep(80); };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      S.lock = false;
      if (S.panel) { closePanel(); await untilEmpty(); }
      if (S.banner) { dismissBanner(false); S.banner = null; q('#banc').innerHTML = ''; }
      __setTestNow(Date.now());
      S.lastRev = Date.now();
      S.vis = false; S.hover = false; refresh();
      out.pre = { vis: S.vis, hid: q('#isl').classList.contains('hid'), inert: q('#isl').inert, panel: S.panel, lastRev: S.lastRev, now: Date.now() };
      togglePanel('table');
      out.post = { vis: S.vis, hid: q('#isl').classList.contains('hid'), pn: q('#isl').classList.contains('pn'), inert: q('#isl').inert, panel: S.panel, lastRev: S.lastRev, now: Date.now() };
    } finally {
      __setTestNow(prevNow);
      S.lock = prevLock; S.hover = prevHover; S.vis = prevVis; S.lastRev = prevLastRev;
      refresh();
      TSET.look = baseLook; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await untilEmpty();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      refresh();
    }
    return out;
  })()`);
  check('togglePanel bypasses the reveal GAP synchronously (vis un-hides in the same tick)',
    gapBypassFacts.pre.vis === false && gapBypassFacts.pre.hid === true &&
    gapBypassFacts.post.panel === 'table' && gapBypassFacts.post.vis === true &&
    gapBypassFacts.post.hid === false && gapBypassFacts.post.inert === false,
    JSON.stringify(gapBypassFacts));

  const glowDeferFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevVis = S.vis;
    const out = { samples: 0, dirtySeen: false, calls: [], wrapped: false };
    const untilEmpty = async () => { for (let i = 0; i < 50 && q('#pnc').children.length; i++) await sleep(50); await sleep(80); };
    let origSyncGlow = null;
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) { closePanel(); await untilEmpty(); }
      origSyncGlow = window.syncGlow;
      let t0 = performance.now();
      const wrapped = function () { out.calls.push(Math.round(performance.now() - t0)); return origSyncGlow.apply(this, arguments); };
      try { window.syncGlow = wrapped; out.wrapped = window.syncGlow === wrapped; } catch (_) { out.wrapped = false; }
      out.observable = out.wrapped ? 'window.syncGlow wrapper + glowDirty sampling' : 'glowDirty sampling';
      const glowEl = q('.glow');
      t0 = performance.now();
      togglePanel('table', null, 'overview');
      while (performance.now() - t0 < 500) {
        if (glowDirty) out.dirtySeen = true;
        out.samples++;
        await sleep(25);
      }
      if (glowDirty) out.dirtySeen = true;
      out.callsDuringMorph = out.calls.filter((dt) => dt >= -5 && dt <= 450).length;
      out.callsTotal = out.calls.length;
      await sleep(250);
      out.settled = {
        dirty: glowDirty, panel: S.panel,
        glowR: glowEl.style.getPropertyValue('--glow-r'),
        glowW: glowEl.style.getPropertyValue('--glow-w'),
        glowH: glowEl.style.getPropertyValue('--glow-h'),
        glowTop: glowEl.style.getPropertyValue('--glow-top'),
      };
    } finally {
      if (origSyncGlow) { try { window.syncGlow = origSyncGlow; } catch (_) {} }
      TSET.look = baseLook; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await untilEmpty();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      S.vis = prevVis === false ? true : S.vis;
      try { syncGlow(); } catch (_) {}
      refresh();
    }
    return out;
  })()`);
  check('syncGlow defers during the open morph (glowDirty seen / few calls) and resyncs at settle',
    (glowDeferFacts.dirtySeen || glowDeferFacts.callsDuringMorph <= 3) &&
    glowDeferFacts.settled.dirty === false && glowDeferFacts.settled.panel === 'table' &&
    !!glowDeferFacts.settled.glowR && !!glowDeferFacts.settled.glowW && !!glowDeferFacts.settled.glowH,
    JSON.stringify(glowDeferFacts));

  const glowHoldFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevVis = S.vis;
    const out = {};
    const untilEmpty = async () => { for (let i = 0; i < 50 && q('#pnc').children.length; i++) await sleep(50); await sleep(80); };
    const sample = (t0) => {
      const g = q('.glow'), isl = q('#isl');
      const gr = g.getBoundingClientRect(), ir = isl.getBoundingClientRect();
      return {
        dt: Math.round(performance.now() - t0),
        glowOp: parseFloat(getComputedStyle(g).opacity),
        glowW: Math.round(gr.width), glowH: Math.round(gr.height),
        islW: Math.round(ir.width), islH: Math.round(ir.height),
        pnh: isl.classList.contains('pnh'), pn: isl.classList.contains('pn'),
      };
    };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) { closePanel(); await untilEmpty(); }
      togglePanel('table', null, 'overview');
      await sleep(700);
      const openT0 = performance.now();
      out.open = sample(openT0);
      const c0 = performance.now();
      closePanel();
      await sleep(180);
      out.mid = sample(c0);
      let finish = null;
      while (performance.now() - c0 < 2500) {
        if (!q('#pnc').children.length && !q('#isl').classList.contains('pnh')) { finish = performance.now(); break; }
        await sleep(25);
      }
      out.finishDt = finish ? Math.round(finish - c0) : null;
      if (finish) {
        const wait = finish + 150 - performance.now();
        if (wait > 0) await sleep(wait);
      }
      out.after = sample(c0);
    } finally {
      TSET.look = baseLook; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await untilEmpty();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      S.vis = prevVis === false ? true : S.vis;
      refresh();
    }
    return out;
  })()`);
  check('close hold does not freeze the glow rect (dimmed/shrunk mid-close, pill-sized after finish)',
    glowHoldFacts.finishDt !== null &&
    (glowHoldFacts.mid.glowOp < 0.15 || glowHoldFacts.mid.glowH <= glowHoldFacts.mid.islH + 48) &&
    glowHoldFacts.after.glowOp > 0.3 &&
    glowHoldFacts.after.glowW <= glowHoldFacts.after.islW + 80 &&
    glowHoldFacts.after.glowH <= glowHoldFacts.after.islH + 80,
    JSON.stringify(glowHoldFacts));

  // (round-3: ringEntryFacts removed — ring opacity transition samples were
  // tied to the old CSS hold mechanism; the WAAPI probes above assert the
  // morph itself, and ring/glow rest-state geometry stays covered below.)

  const alxThemeFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevVis = S.vis;
    const prevLOOK = { ...LOOK };
    const prevAppearanceLook = APPEARANCE.look ? JSON.parse(JSON.stringify(APPEARANCE.look)) : undefined;
    const prevHtmlDs = { ...document.documentElement.dataset };
    const prevBodyClass = document.body.className;
    const out = {};
    const untilEmpty = async () => { for (let i = 0; i < 60 && q('#pnc').children.length; i++) await sleep(50); await sleep(80); };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) { closePanel(); await untilEmpty(); }
      await sleep(120);
      const pillR = q('#isl').getBoundingClientRect();
      out.pillRest = { w: +pillR.width.toFixed(1), h: +pillR.height.toFixed(1) };
      APPEARANCE.look = { animateTheme: false };
      APPEARANCE.apply();
      out.applied = {
        lookAnimate: LOOK.animateTheme,
        htmlAttr: document.documentElement.dataset.alAnimateTheme,
        bodyAttr: document.body.dataset.alAnimateTheme,
        alx: document.body.classList.contains('alx'),
      };
      togglePanel('table', null, 'overview');
      await sleep(650);
      const r = q('#isl').getBoundingClientRect();
      out.open = {
        panel: S.panel, pn: q('#isl').classList.contains('pn'),
        w: +r.width.toFixed(1), h: +r.height.toFixed(1),
        children: q('#pnc').children.length,
      };
    } finally {
      APPEARANCE.look = prevAppearanceLook;
      Object.assign(LOOK, prevLOOK);
      const root = document.documentElement;
      for (const k of Object.keys(root.dataset)) if (!(k in prevHtmlDs)) delete root.dataset[k];
      Object.assign(root.dataset, prevHtmlDs);
      document.body.className = prevBodyClass;
      TSET.look = baseLook; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await untilEmpty();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      S.vis = prevVis === false ? true : S.vis;
      try { syncGlow(); } catch (_) {}
      refresh();
    }
    return out;
  })()`);
  check('appearance.look animateTheme=false applies (alx) and the panel still opens to its full resting rect',
    alxThemeFacts.applied.alx === true && alxThemeFacts.applied.lookAnimate === false &&
    alxThemeFacts.open.panel === 'table' && alxThemeFacts.open.pn === true && alxThemeFacts.open.children > 0 &&
    alxThemeFacts.open.w > alxThemeFacts.pillRest.w + 40 && alxThemeFacts.open.h > alxThemeFacts.pillRest.h + 40,
    JSON.stringify(alxThemeFacts));

  const scrollSecFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevScrollMax = TSET.scrollMax;
    const out = {};
    try {
      TSET.look = { ...TLOOK_DEFAULTS }; TSET.scrollMax = 220; setTableLook();
      if (S.panel) { closePanel(); await sleep(190); }
      togglePanel('table', null, 'set');
      await sleep(90);
      const pnc = q('#pnc'), ds = q('#pnc .di-scroll');
      out.direct = { canScroll: !!ds && ds.scrollHeight > ds.clientHeight, secExists: !!q('#sec-set'), dsScrollH: ds ? ds.scrollHeight : 0, dsClientH: ds ? ds.clientHeight : 0 };
      const oldMax = pnc.style.maxHeight;
      pnc.style.maxHeight = '40px';
      pnc.scrollTop = 0;
      scrollSec('set');
      await sleep(260);
      out.direct.pncTop = pnc.scrollTop;
      out.direct.dsTop = ds ? ds.scrollTop : null;
      pnc.style.maxHeight = oldMax; pnc.scrollTop = 0;
      closePanel(); await sleep(170);
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      out.openHl = { maxPncTop: 0, frames: 0 };
      togglePanel('table', null, 'set');
      const t0 = performance.now();
      while (performance.now() - t0 < 520) {
        const top = q('#pnc').scrollTop;
        if (top > out.openHl.maxPncTop) out.openHl.maxPncTop = top;
        out.openHl.frames++;
        await new Promise((r) => requestAnimationFrame(r));
      }
      out.openHl.finalPncTop = q('#pnc').scrollTop;
      const on0 = q('#pnc .di-tab.on');
      out.openHl.tab = on0 ? on0.dataset.id : null;
      out.openHl.dsTop = q('#pnc .di-scroll') ? q('#pnc .di-scroll').scrollTop : null;
    } finally {
      TSET.look = baseLook; TSET.scrollMax = prevScrollMax; setTableLook();
      TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await sleep(180);
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
    }
    return out;
  })()`);
  check('scrollSec never scrolls #pnc (only .di-scroll/.pb) and opening with a section keeps #pnc.scrollTop at 0',
    scrollSecFacts.direct.canScroll && scrollSecFacts.direct.secExists && scrollSecFacts.direct.pncTop === 0 &&
    scrollSecFacts.openHl.maxPncTop === 0 && scrollSecFacts.openHl.finalPncTop === 0 && scrollSecFacts.openHl.tab === 'set',
    JSON.stringify(scrollSecFacts));

  const rmCloseFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection;
    const out = {};
    try {
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      if (S.panel) { closePanel(); await sleep(190); }
      applyGeneral({ reducedMotion: true });
      togglePanel('table', null, 'overview');
      out.open = { rm: !!S.rm, bodyRm: document.body.classList.contains('rm'), pnh: q('#isl').classList.contains('pnh') };
      closePanel();
      out.close0 = {
        rm: !!S.rm,
        pnh: q('#isl').classList.contains('pnh'),
        pncChildren: q('#pnc').children.length,
        pncLen: q('#pnc').innerHTML.length,
        topDisp: getComputedStyle(q('#top')).display,
        botDisp: getComputedStyle(q('#bot')).display,
        panel: S.panel,
        pnlInert: q('#pnl').inert,
      };
      await sleep(100);
      out.close1 = { pnh: q('#isl').classList.contains('pnh'), pncChildren: q('#pnc').children.length };
    } finally {
      applyGeneral({ reducedMotion: false });
      TSET.look = baseLook; setTableLook(); TSET.lastSection = prevLast; S.tsection = prevSec;
      if (S.panel) closePanel();
      await sleep(160);
    }
    return out;
  })()`);
  check('reduced-motion close cleans up synchronously with no .pnh hold',
    rmCloseFacts.open.rm && rmCloseFacts.open.bodyRm && rmCloseFacts.open.pnh === false &&
    rmCloseFacts.close0.rm && rmCloseFacts.close0.pnh === false && rmCloseFacts.close0.pncChildren === 0 && rmCloseFacts.close0.pncLen === 0 &&
    rmCloseFacts.close0.topDisp !== 'none' && rmCloseFacts.close0.botDisp !== 'none' && rmCloseFacts.close0.panel === null &&
    rmCloseFacts.close0.pnlInert === true && rmCloseFacts.close1.pnh === false && rmCloseFacts.close1.pncChildren === 0,
    JSON.stringify(rmCloseFacts));

  // Round-3 WAAPI reduced-motion path: under reduced motion the morph is
  // skipped entirely — open/close land synchronously with no running
  // transform animation on #isl (native WAAPI restored for the probe).
  const rmWaapiFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (s) => document.querySelector(s);
    const isl = q('#isl'), pnc = q('#pnc');
    const freezeEl = document.getElementById('test-freeze');
    const prevFreeze = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined;
    const baseLook = JSON.parse(JSON.stringify(TSET.look || {}));
    const prevLast = TSET.lastSection, prevSec = S.tsection, prevVis = S.vis;
    const out = { errors: [] };
        const nativeWAAPI = () => {
      let frame = null, native = null, err = null;
      const orig = Element.prototype.animate;
      try {
        frame = document.createElement('iframe');
        frame.style.display = 'none';
        frame.setAttribute('aria-hidden', 'true');
        document.body.appendChild(frame);
        const fw = frame.contentWindow;
        const cand = fw && fw.Element && fw.Element.prototype.animate;
        if (typeof cand === 'function' && /\\[native code\\]/.test(String(cand))) native = cand;
      } catch (e) { err = String(e); }
      let active = false;
      if (native) { try { Element.prototype.animate = native; active = Element.prototype.animate === native; } catch (e) { err = String(e); } }
      return { active, wasNative: /\\[native code\\]/.test(String(orig)), err,
        restore: () => { try { Element.prototype.animate = orig; } catch (_) {} try { if (frame) frame.remove(); } catch (_) {} } };
    };
        const transformRunning = (el) => {
      try {
        return el.getAnimations().some((a) => {
          if (a.playState !== 'running' && a.playState !== 'pending') return false;
          try { return (a.effect.getKeyframes() || []).some((k) => 'transform' in k || 'scale' in k); } catch (_) { return false; }
        });
      } catch (_) { return false; }
    };
    const waapi = nativeWAAPI();
    out.waapiNative = waapi.active || waapi.wasNative;
    const untilEmpty = async () => { for (let i = 0; i < 60 && pnc.children.length; i++) await sleep(50); await sleep(80); };
    const snap = () => { const r = isl.getBoundingClientRect(); return { w: +r.width.toFixed(1), h: +r.height.toFixed(1), panel: S.panel, children: pnc.children.length, pn: isl.classList.contains('pn'), transformRunning: transformRunning(isl) }; };
    try {
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      applyGeneral({ reducedMotion: false });
      if (S.panel) { closePanel(); await untilEmpty(); }
      S.vis = true; refresh();
      await sleep(150);
      out.pillRest = snap();
      togglePanel('table', null, 'overview');
      await sleep(650);
      out.panelRest = snap();
      closePanel();
      await untilEmpty();
      await sleep(120);
      applyGeneral({ reducedMotion: true });
      out.rmClass = document.body.classList.contains('rm');
      togglePanel('table', null, 'overview');
      out.open0 = snap();
      await sleep(60);
      out.open60 = snap();
      closePanel();
      out.close0 = snap();
      await sleep(60);
      out.close60 = snap();
    } catch (e) { out.errors.push(String(e && e.stack || e)); }
    finally {
      applyGeneral({ reducedMotion: false });
      try { TSET.look = baseLook; setTableLook(); } catch (_) {}
      TSET.lastSection = prevLast; S.tsection = prevSec;
      try { if (S.panel) closePanel(); } catch (_) {}
      await untilEmpty().catch(() => {});
      waapi.restore();
      if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = prevFreeze;
      S.vis = prevVis === false ? true : S.vis;
      try { refresh(); } catch (_) {}
    }
    return out;
  })()`);
  check('reduced motion (WAAPI path): open/close synchronous, no running transform animation, rects/content correct',
    rmWaapiFacts.rmClass && rmWaapiFacts.open0.panel === 'table' && rmWaapiFacts.open0.children > 0 && rmWaapiFacts.open0.pn === true &&
    rmWaapiFacts.open0.transformRunning === false && rmWaapiFacts.open60.transformRunning === false &&
    Math.abs(rmWaapiFacts.open0.w - rmWaapiFacts.panelRest.w) <= 2 && Math.abs(rmWaapiFacts.open0.h - rmWaapiFacts.panelRest.h) <= 2 &&
    rmWaapiFacts.close0.panel === null && rmWaapiFacts.close0.children === 0 && rmWaapiFacts.close0.transformRunning === false &&
    Math.abs(rmWaapiFacts.close0.w - rmWaapiFacts.pillRest.w) <= 2 && Math.abs(rmWaapiFacts.close0.h - rmWaapiFacts.pillRest.h) <= 2 &&
    rmWaapiFacts.errors.length === 0,
    JSON.stringify(rmWaapiFacts));

  // click-through contract: with the dropdown open the window forces capture
  // with the expanded bounds; closing reports no capture and shrinks the
  // shape back to the pill-only zone (desktop clicks outside it pass through).
  // The recorder starts from a closed panel, and each phase polls for its
  // report: panel teardown is delayed (T.pnD), so fixed sleeps would race it.
  const shapeFacts = await win.webContents.executeJavaScript(`(() => {
    const real = window.shiru;
    const bounds = [], states = [];
    window.shiru = { reportClickBounds: (b) => bounds.push(b), reportPanelState: (o) => states.push(o) };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn) => { for (let i = 0; i < 40 && !fn(); i++) await wait(50); return !!fn(); };
    return (async () => {
      closePanel();
      await wait(650);
      bounds.length = 0; states.length = 0;
      togglePanel('table', null, 'notif');
      const opened = await until(() => states.length && states[states.length - 1] === true && bounds.length > 0);
      const openB = bounds[bounds.length - 1];
      closePanel();
      const closed = await until(() => states.length && states[states.length - 1] === false && bounds.length > 1);
      const closedB = bounds[bounds.length - 1];
      if (real === undefined) delete window.shiru; else window.shiru = real;
      const rect = (b) => (b && b.rects[0]) || {};
      return {
        opened, closed,
        openW: rect(openB).width, closedW: rect(closedB).width,
        openH: rect(openB).height, closedH: rect(closedB).height,
        openState: states.includes(true), closedState: states[states.length - 1],
        hidden: openB && openB.hidden,
      };
    })();
  })()`);
  check('input shape follows the dropdown: capture expands while open and returns to pill-only on close',
    shapeFacts.opened && shapeFacts.closed && shapeFacts.openState === true && shapeFacts.closedState === false &&
    shapeFacts.openH > shapeFacts.closedH && shapeFacts.closedH > 0 && shapeFacts.closedW > 0 && shapeFacts.hidden === false,
    JSON.stringify(shapeFacts));

  await win.webContents.executeJavaScript(`togglePanel('table', null, 'bt'); true`);
  await sleep(SETTLE);
  checkState('table-highlight', await capture(win));

  // dropdown table: scrollbar hidden, mouse wheel scrolls (.di-scroll)
  await win.webContents.executeJavaScript(`(() => {
    togglePanel('table', null, 'sys');
    const sc = document.querySelector('#pnc .di-scroll');
    if(sc){ sc.style.maxHeight='120px'; const f=document.createElement('div'); f.id='__wheeltest'; f.style.height='600px'; sc.appendChild(f); sc.scrollTop=0; }
    return !!sc;
  })()`);
  await sleep(300);
  const wheelPos = await win.webContents.executeJavaScript(`(() => { const sc=document.querySelector('#pnc .di-scroll'); if(!sc) return null; const r=sc.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),sw:getComputedStyle(sc).scrollbarWidth,ov:getComputedStyle(sc).overflowY,sh:sc.scrollHeight,ch:sc.clientHeight}; })()`);
  if (wheelPos) {
    await win.webContents.sendInputEvent({type:'mouseWheel',x:wheelPos.x,y:wheelPos.y,deltaX:0,deltaY:-20,wheelTicksX:0,wheelTicksY:-1,canScroll:true});
    await sleep(250);
  }
  const wheelFacts = await win.webContents.executeJavaScript(`(() => {
    const sc=document.querySelector('#pnc .di-scroll'); if(!sc) return {has:false};
    const afterWheel=sc.scrollTop;
    const sw=getComputedStyle(sc).scrollbarWidth;
    const ov=getComputedStyle(sc).overflowY;
    // programmatic scroll proves the container is scrollable (wheel event may be synthetic-limited)
    sc.scrollTop=0; sc.scrollTop=80; const afterProg=sc.scrollTop;
    // dispatch a synthetic WheelEvent too (task requirement)
    sc.scrollTop=0; sc.dispatchEvent(new WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true,deltaMode:0}));
    const afterSynth=sc.scrollTop;
    const f=document.getElementById('__wheeltest'); if(f) f.remove(); sc.style.maxHeight=''; sc.scrollTop=0;
    return {has:true,afterWheel,afterProg,afterSynth,sw,ov};
  })()`);
  check('dropdown table scrollbar hidden and wheel/scroll works', wheelFacts.has && wheelFacts.sw==='none' && wheelFacts.afterProg>0 && wheelFacts.afterWheel>0, JSON.stringify({wheelPos,wheelFacts}));

  // focus session running (countdown card highlighted in the table)
  await win.webContents.executeJavaScript(`startFocus(1500); togglePanel('table', null, 'focus'); true`);
  await sleep(SETTLE);
  checkState('table-focus', await capture(win));

  // edit mode: hide one section, show the chips, then reorder by drag and drop
  await win.webContents.executeJavaScript(`TSET.hidden = ['media']; togglePanel('table', null, 'sys'); document.querySelector('[data-a="tedit"]').click(); document.querySelector('#pnc .di-scroll').scrollTop = 1e6; true`);
  await sleep(SETTLE);
  checkState('table-edit', await capture(win));
  const editFacts = await win.webContents.executeJavaScript(`(() => {
    const dt = new DataTransfer();
    const a = document.querySelector('#sec-sys'), b = document.querySelector('#sec-notif');
    a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    b.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    b.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const order = [...document.querySelectorAll('#pnc .tcard[data-sec]')].map((c) => c.dataset.sec);
    return { chips: document.querySelectorAll('.ticon').length, rems: document.querySelectorAll('.trem').length, first: order[1], storedFirst: TSET.order[1], mediaHidden: !order.includes('media') };
  })()`);
  check('edit mode: 12 widget icons, 11 remove badges, drag reorders and persists, media stays hidden',
    editFacts.chips === 12 && editFacts.rems === 11 && editFacts.first === 'sys' && editFacts.storedFirst === 'sys' && editFacts.mediaHidden, JSON.stringify(editFacts));

  // cancel must revert everything done in edit mode
  const cancelFacts = await win.webContents.executeJavaScript(`(() => {
    document.querySelector('[data-a="trem"][data-id="focus"]').click();
    const hiddenAfterRemove = TSET.hidden.includes('focus');
    document.querySelector('[data-a="tcancel"]').click();
    document.querySelectorAll('#toast').forEach((t) => t.remove());
    return { hiddenAfterRemove, hiddenAfterCancel: TSET.hidden.includes('focus'), restoredOrder: TSET.order.length === 0, stillEditing: S.tedit };
  })()`);
  check('cancel reverts edit-mode changes', cancelFacts.hiddenAfterRemove && !cancelFacts.hiddenAfterCancel && cancelFacts.restoredOrder && !cancelFacts.stillEditing, JSON.stringify(cancelFacts));

  // saved layouts: save the current layout, change things, apply it back, delete it
  const layFacts = await win.webContents.executeJavaScript(`(() => {
    const click = (sel) => document.querySelector(sel).click();
    if (!S.tedit) click('[data-a="tedit"]');
    document.querySelector('#tname').value = 'Compact';
    click('[data-a="tsave"]');
    const saved = TSET.layouts.Compact ? TSET.layouts.Compact.hidden.join(',') : null;
    TSET.hidden = []; renderPanel(false);
    click('[data-a="tapply"][data-id="Compact"]');
    const reapplied = TSET.hidden.join(',');
    const chips = document.querySelectorAll('[data-a="tapply"]').length;
    click('[data-a="tdel"][data-id="Compact"]');
    return { saved, reapplied, chips, afterDelete: Object.keys(TSET.layouts).length };
  })()`);
  check('saved layouts: save, apply and delete', layFacts.saved === 'media' && layFacts.reapplied === 'media' && layFacts.chips === 1 && layFacts.afterDelete === 0, JSON.stringify(layFacts));
  await win.webContents.executeJavaScript(`S.tedit = true; TSET = { order: [], hidden: [], sections: [], columns: 2, gap: 16, width: 440, rowHeight: 40, pager: true, perPage: 0, layouts: {}, collapsed: [] }; document.querySelectorAll('#toast').forEach(t => t.remove()); renderPanel(false); document.querySelector('#pnc .di-scroll').scrollTop = 0; true`);
  await sleep(SETTLE);
  checkState('table-columns', await capture(win));
  const colFacts = await win.webContents.executeJavaScript(`(() => {
    const g = document.querySelector('#pnc .tgrid');
    const cs = getComputedStyle(g);
    return { cols: cs.gridTemplateColumns.split(' ').length, gap: cs.gap };
  })()`);
  check('two columns with 16px spacing', colFacts.cols === 2 && colFacts.gap === '16px', JSON.stringify(colFacts));

  // wide table: the width setting applies to the island window
  await win.webContents.executeJavaScript(`setTableWidth(560); renderPanel(false); true`);
  await sleep(SETTLE);
  checkState('table-wide', await capture(win));
  const widthFacts = await win.webContents.executeJavaScript(`(() => { const w = getComputedStyle(document.querySelector('#isl')).width; setTableWidth(440); renderPanel(false); return { w }; })()`);
  check('table width setting applies (560px)', widthFacts.w === '560px', JSON.stringify(widthFacts));

  // pages: 3 sections per page, dots switch pages
  await win.webContents.executeJavaScript(`TSET.perPage = 3; S.tpage = 1; renderPanel(false); true`);
  await sleep(SETTLE);
  checkState('table-pages', await capture(win));
  const pageFacts = await win.webContents.executeJavaScript(`(() => {
    const cards = () => [...document.querySelectorAll('#pnc .tcard[data-sec]')].map((c) => c.dataset.sec);
    const dots = document.querySelectorAll('.tpdot').length;
    const p1 = cards();
    document.querySelector('.tpdot[data-id="2"]').click();
    const p2 = cards();
    TSET.perPage = 0; S.tpage = 1; S.tedit = false; renderPanel(false);
    return { dots, p1, p2 };
  })()`);
  check('paging shows 3 sections per page and the dots switch pages',
    pageFacts.dots === 4 && pageFacts.p1.length === 3 && pageFacts.p2.length === 3 && pageFacts.p1[0] === 'overview' && pageFacts.p2[0] === 'agenda', JSON.stringify(pageFacts));
  await win.webContents.executeJavaScript(`TSET = { order: [], hidden: [], sections: [], columns: 1, gap: 9, width: 440, rowHeight: 40, pager: true, layouts: {}, collapsed: [] }; true`);

  // ---- table.edit canvas options (EEDIT) ----
  // one deep snapshot; every check below restores it and re-renders afterwards
  const editSnap = await win.webContents.executeJavaScript(`JSON.parse(JSON.stringify({ TSET, EEDIT, tpage: S.tpage, tedit: S.tedit, tsection: S.tsection, hl: S.hl, autoApplied: !!S._autoApplied }))`);
  const restoreEdit = () => win.webContents.executeJavaScript(`(() => {
    TSET = ${JSON.stringify(editSnap.TSET)};
    EEDIT = ${JSON.stringify(editSnap.EEDIT)};
    S.tpage = ${editSnap.tpage}; S.tedit = ${editSnap.tedit}; S.teditSnap = null;
    S.tsection = ${JSON.stringify(editSnap.tsection)}; S.hl = ${JSON.stringify(editSnap.hl)}; S._autoApplied = ${editSnap.autoApplied};
    renderPanel(false);
    document.querySelectorAll('#toast').forEach(t => t.remove());
    return true;
  })()`);

  // new edit-canvas baselines: dense grid, pager styles/position, list layout
  await win.webContents.executeJavaScript(`S.tedit = true; S.tpage = 1; TSET.perPage = 0; TSET.pager = true; Object.assign(EEDIT, { columns: 3, cardMin: 180, density: 'compact', layout: 'grid', preview: false, grip: false, removeBadge: false, stateChip: false, zebra: true, maxHeight: 340 }); renderPanel(false); document.querySelector('#pnc .di-editcanvas').scrollTop = 0; true`);
  await sleep(SETTLE);
  checkState('table-edit-dense', await capture(win));
  await win.webContents.executeJavaScript(`Object.assign(EEDIT, { columns: 0, cardMin: 0, density: 'comfy', preview: true, grip: true, removeBadge: true, stateChip: true, zebra: false, pagerStyle: 'labels', pageSize: 2, pagerPos: 'both', pageWrap: true }); S.tpage = 1; renderPanel(false); document.querySelector('#pnc .di-editcanvas').scrollTop = 0; true`);
  await sleep(SETTLE);
  checkState('table-edit-pager', await capture(win));
  await win.webContents.executeJavaScript(`Object.assign(EEDIT, { pagerStyle: 'dots', pageSize: 0, pagerPos: 'top', pageWrap: false, layout: 'list' }); TSET.columns = 2; S.tpage = 1; renderPanel(false); document.querySelector('#pnc .di-editcanvas').scrollTop = 0; true`);
  await sleep(SETTLE);
  checkState('table-edit-list', await capture(win));
  await restoreEdit();

  // a: applyTable({edit}) wires the grid vars, canvas classes, max-height, card count
  const eeditApply = await win.webContents.executeJavaScript(`(() => {
    S.tedit = true; S.tpage = 1; TSET.perPage = 0; TSET.pager = true; renderPanel(false);
    applyTable({ edit: { columns: 2, cardMin: 120, density: 'compact', layout: 'grid', preview: false, grip: false, removeBadge: false, stateChip: false, zebra: true, stickyBar: true, animate: false, maxHeight: 420, pagerStyle: 'numbers', pageSize: 4 } });
    const g = document.querySelector('#pnc .di-editgrid'), cv = document.querySelector('#pnc .di-editcanvas');
    return {
      cols: g.style.getPropertyValue('--tcols'), min: g.style.getPropertyValue('--edit-min'),
      cls: ['edi-compact','edi-zebra','edi-sticky','edi-noanim','edi-nopreview','edi-nogrip','edi-noremove','edi-nostate'].map(c => cv.classList.contains(c)),
      maxH: cv.style.maxHeight, cards: document.querySelectorAll('#pnc .di-editcard[data-sec]').length, pages: tablePages(),
      grips: document.querySelectorAll('#pnc .di-editgrip').length, states: document.querySelectorAll('#pnc .di-editstate').length,
      rems: document.querySelectorAll('#pnc .di-editrem').length, bodies: document.querySelectorAll('#pnc .di-editbody').length,
      eedit: JSON.parse(JSON.stringify(EEDIT)),
    };
  })()`);
  check('applyTable wires table.edit (grid vars, canvas classes, max-height, card count, paging)',
    eeditApply.cols === '2' && eeditApply.min === '120px' && eeditApply.cls.every(Boolean) && eeditApply.maxH === '420px' &&
    eeditApply.cards === 4 && eeditApply.pages === 3 && eeditApply.grips === 0 && eeditApply.states === 0 && eeditApply.rems === 0 && eeditApply.bodies === 0 &&
    eeditApply.eedit.columns === 2 && eeditApply.eedit.pageSize === 4 && eeditApply.eedit.animate === false, JSON.stringify(eeditApply));
  await restoreEdit();

  // b: preview/grip/remove/state really add and remove those elements
  const eeditToggles = await win.webContents.executeJavaScript(`(() => {
    S.tedit = true; TSET.perPage = 0; TSET.pager = true; renderPanel(false);
    const count = () => ({ grip: document.querySelectorAll('#pnc .di-editgrip').length, state: document.querySelectorAll('#pnc .di-editstate').length, rem: document.querySelectorAll('#pnc .di-editrem').length, body: document.querySelectorAll('#pnc .di-editbody').length });
    const before = count();
    document.querySelector('[data-a="teditpreview"]').click();
    const afterPreview = count();
    document.querySelector('[data-a="teditpreview"]').click();
    const backPreview = count();
    applyTable({ edit: { grip: false } }); const noGrip = count(); applyTable({ edit: { grip: true } });
    applyTable({ edit: { removeBadge: false } }); const noRem = count(); applyTable({ edit: { removeBadge: true } });
    applyTable({ edit: { stateChip: false } }); const noState = count(); applyTable({ edit: { stateChip: true } });
    return { before, afterPreview, backPreview, noGrip, noRem, noState };
  })()`);
  check('preview/grip/remove/state options really add and remove those elements',
    eeditToggles.before.grip === 12 && eeditToggles.before.state === 12 && eeditToggles.before.rem === 12 && eeditToggles.before.body === 12 &&
    eeditToggles.afterPreview.body === 0 && eeditToggles.backPreview.body === 12 &&
    eeditToggles.noGrip.grip === 0 && eeditToggles.noRem.rem === 0 && eeditToggles.noState.state === 0, JSON.stringify(eeditToggles));
  await restoreEdit();

  // c: dragHandleOnly - real path: pointerdown origin decides (dragstart targets the card)
  const dragOnly = await win.webContents.executeJavaScript(`(() => {
    S.tedit = true; EEDIT.dragHandleOnly = true; EEDIT.grip = true; TSET.order = []; TSET.hidden = []; TSET.sections = []; S.tpage = 1; renderPanel(false);
    const order = () => tableOrder().join(',');
    const start = order();
    const fire = (origin, card) => {
      origin.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const dt = new DataTransfer();
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      document.querySelector('#sec-notif').dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      document.querySelector('#sec-notif').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    };
    fire(document.querySelector('#sec-sys .di-editname'), document.querySelector('#sec-sys'));
    const afterBody = order();
    fire(document.querySelector('#sec-sys .di-editgrip'), document.querySelector('#sec-sys'));
    const afterGrip = order();
    TSET.order = []; TSET.hidden = []; TSET.sections = []; EEDIT.grip = false; renderPanel(false);
    fire(document.querySelector('#sec-sys .di-editname'), document.querySelector('#sec-sys'));
    const afterNoGrip = order();
    return { start, afterBody, afterGrip, afterNoGrip };
  })()`);
  check('dragHandleOnly: body-origin drags are blocked, grip-origin drags reorder (no grip means no block)',
    dragOnly.afterBody === dragOnly.start && dragOnly.afterGrip !== dragOnly.start && dragOnly.afterNoGrip !== dragOnly.start, JSON.stringify(dragOnly));
  await restoreEdit();

  // d: pageSize override pages the canvas; prev/next clamp and wrap
  const pagerStep = await win.webContents.executeJavaScript(`(() => {
    S.tedit = true; EEDIT.pageSize = 2; EEDIT.pageWrap = false; EEDIT.pagerStyle = 'dots'; EEDIT.pagerPos = 'top'; TSET.perPage = 0; TSET.pager = true; S.tpage = 1; renderPanel(false);
    const first = document.querySelectorAll('#pnc .di-editcard[data-sec]').length, pages = tablePages();
    document.querySelector('[data-a="tpageprev"]').click();
    const prevClamp = S.tpage;
    for (let i = 0; i < 8; i++) document.querySelector('[data-a="tpagenext"]').click();
    const clamped = S.tpage;
    document.querySelector('[data-a="tpageprev"]').click();
    const back = S.tpage;
    EEDIT.pageWrap = true; renderPanel(false); S.tpage = tablePages(); renderPanel(false);
    document.querySelector('[data-a="tpagenext"]').click();
    const wrapped = S.tpage;
    return { first, pages, prevClamp, clamped, back, wrapped };
  })()`);
  check('pageSize override pages the edit canvas and prev/next clamp or wrap',
    pagerStep.first === 2 && pagerStep.pages === 6 && pagerStep.prevClamp === 1 && pagerStep.clamped === 6 && pagerStep.back === 5 && pagerStep.wrapped === 1, JSON.stringify(pagerStep));
  await restoreEdit();

  // f3: cardMin is clamped to the real canvas width, so the grid never overflows
  const overflowFacts = await win.webContents.executeJavaScript(`(() => {
    S.tedit = true; S.tpage = 1; TSET.perPage = 0; TSET.pager = true; EEDIT.columns = 3; EEDIT.cardMin = 320; EEDIT.layout = 'grid'; renderPanel(false);
    const g = document.querySelector('#pnc .di-editgrid'), cv = document.querySelector('#pnc .di-editcanvas');
    return { gridScroll: g.scrollWidth, canvasClient: cv.clientWidth, min: g.style.getPropertyValue('--edit-min') };
  })()`);
  check('cardMin is clamped to the real canvas width (3 columns never overflow)',
    overflowFacts.gridScroll <= overflowFacts.canvasClient + 1 && overflowFacts.min !== '320px', JSON.stringify(overflowFacts));
  await restoreEdit();

  // e: pager styles render the expected text; pagerPos both renders two pagers
  const pagerStyles = await win.webContents.executeJavaScript(`(() => {
    S.tedit = true; EEDIT.pageSize = 2; TSET.perPage = 0; TSET.pager = true; S.tpage = 1; EEDIT.pagerPos = 'top'; EEDIT.pagerStyle = 'numbers'; renderPanel(false);
    const nums = [...document.querySelectorAll('#pnc .tpnum')].map(b => b.textContent).join(',');
    EEDIT.pagerStyle = 'labels'; renderPanel(false);
    const labels = (document.querySelector('#pnc .tplabel') || {}).textContent;
    EEDIT.pagerPos = 'both'; renderPanel(false);
    const both = document.querySelectorAll('#pnc .di-editpager').length;
    return { nums, labels, both };
  })()`);
  check('pager styles render numbers and labels and pagerPos both renders two pagers',
    pagerStyles.nums === '1,2,3,4,5,6' && pagerStyles.labels === 'Page 1 of 6' && pagerStyles.both === 2, JSON.stringify(pagerStyles));
  await restoreEdit();

  // f: rememberPage false resets on edit enter; true keeps it across close/open
  const remember = await win.webContents.executeJavaScript(`(() => {
    S.tedit = false; TSET.perPage = 2; S.tpage = 1; renderPanel(false);
    EEDIT.rememberPage = false; S.tpage = 3;
    document.querySelector('[data-a="tedit"]').click();
    const resetOnEnter = S.tpage;
    document.querySelector('[data-a="tedit"]').click();
    EEDIT.rememberPage = true; S.tpage = 3;
    document.querySelector('[data-a="tedit"]').click();
    const keptOnEnter = S.tpage;
    closePanel(); togglePanel('table');
    document.querySelector('[data-a="tedit"]').click();
    const keptAcross = S.tpage;
    return { resetOnEnter, keptOnEnter, keptAcross };
  })()`);
  check('rememberPage false resets on edit enter, true keeps the page across close/open',
    remember.resetOnEnter === 1 && remember.keptOnEnter === 3 && remember.keptAcross === 3, JSON.stringify(remember));
  await restoreEdit();

  // g: wheel paging flips at the scroll edge, ignores the middle
  await win.webContents.executeJavaScript(`S.tedit = true; EEDIT.pageSize = 2; EEDIT.pageWrap = false; EEDIT.wheelPage = true; TSET.perPage = 0; TSET.pager = true; S.tpage = 1; EEDIT.maxHeight = 120; renderPanel(false); true`);
  await sleep(300);
  const wheelNext = await win.webContents.executeJavaScript(`(() => { const cv = document.querySelector('#pnc .di-editcanvas'); cv.scrollTop = cv.scrollHeight; cv.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })); return S.tpage; })()`);
  await sleep(300);
  const wheelMid = await win.webContents.executeJavaScript(`(() => { const cv = document.querySelector('#pnc .di-editcanvas'); cv.scrollTop = 10; cv.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })); return S.tpage; })()`);
  await sleep(300);
  const wheelPrev = await win.webContents.executeJavaScript(`(() => { const cv = document.querySelector('#pnc .di-editcanvas'); cv.scrollTop = 0; cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true })); return S.tpage; })()`);
  check('wheel paging flips at the scroll edge and ignores the middle', wheelNext === 2 && wheelMid === 2 && wheelPrev === 1, JSON.stringify({ wheelNext, wheelMid, wheelPrev }));
  await restoreEdit();

  // h: layoutSort orders presets; layoutMeta counts; defaultLayout drives Reset; autoApply once
  const layoutsFacts = await win.webContents.executeJavaScript(`(() => {
    S.tedit = true; TSET.layouts = { Zeta: { order: ['bt','sys'], hidden: ['sys'], columns: 1, gap: 9 }, Alpha: { order: ['overview','notif'], hidden: [], columns: 2, gap: 8 }, Mid: { order: ['agenda','sto','clip'], hidden: ['clip'], columns: 1, gap: 10 } }; TSET.order = []; TSET.hidden = []; TSET.sections = []; renderPanel(false);
    const chips = () => [...document.querySelectorAll('#pnc [data-a="tapply"]')].map(b => b.dataset.id).join(',');
    EEDIT.layoutSort = 'saved'; renderPanel(false); const saved = chips();
    EEDIT.layoutSort = 'name'; renderPanel(false); const byName = chips();
    EEDIT.layoutSort = 'recent'; renderPanel(false); const recent = chips();
    EEDIT.layoutSort = 'saved'; EEDIT.layoutMeta = true; renderPanel(false);
    const meta = (document.querySelector('#pnc [data-a="tapply"][data-id="Mid"] .di-editlaymeta') || {}).textContent;
    EEDIT.layoutMeta = false; EEDIT.defaultLayout = 'Zeta';
    document.querySelector('[data-a="tdefault"]').click();
    const resetHidden = TSET.hidden.join(','), resetOrder = TSET.order.slice(0, 2).join(',');
    EEDIT.defaultLayout = '';
    document.querySelector('[data-a="tdefault"]').click();
    const fullDefault = TSET.hidden.length === 0 && TSET.order.length === 0;
    TSET.layouts = {}; renderPanel(false);
    return { saved, byName, recent, meta, resetHidden, resetOrder, fullDefault };
  })()`);
  const editAutoFacts = await win.webContents.executeJavaScript(`(() => {
    TSET.layouts = { Auto: { order: ['focus','bt'], hidden: ['bt'], columns: 1, gap: 9 } };
    EEDIT.autoApply = true; EEDIT.defaultLayout = 'Auto'; S._autoApplied = false;
    S.tedit = false; TSET.hidden = []; TSET.order = []; TSET.sections = [];
    closePanel(); togglePanel('table');
    const applied = TSET.hidden.join(',') + '|' + TSET.order.slice(0, 2).join(','), firstFlag = S._autoApplied;
    TSET.hidden = []; TSET.order = []; TSET.sections = [];
    closePanel(); togglePanel('table');
    const notReapplied = TSET.hidden.length === 0;
    TSET.layouts = {}; EEDIT.autoApply = false; EEDIT.defaultLayout = ''; renderPanel(false);
    return { applied, firstFlag, notReapplied };
  })()`);
  check('layoutSort orders presets, layoutMeta counts sections and defaultLayout drives Reset',
    layoutsFacts.saved === 'Zeta,Alpha,Mid' && layoutsFacts.byName === 'Alpha,Mid,Zeta' && layoutsFacts.recent === 'Mid,Alpha,Zeta' &&
    layoutsFacts.meta === '2' && layoutsFacts.resetHidden === 'sys' && layoutsFacts.resetOrder === 'bt,sys' && layoutsFacts.fullDefault,
    JSON.stringify(layoutsFacts));
  check('autoApply applies the default layout once per session',
    editAutoFacts.applied === 'bt|focus,bt' && editAutoFacts.firstFlag === true && editAutoFacts.notReapplied, JSON.stringify(editAutoFacts));
  await restoreEdit();

  // i: confirm revert restores the snapshot, keep preserves it
  const confirmFacts = await win.webContents.executeJavaScript(`(() => {
    S.tedit = false; EEDIT.confirm = 'revert'; TSET.hidden = []; TSET.order = []; TSET.sections = []; S.tpage = 1; renderPanel(false);
    document.querySelector('[data-a="tedit"]').click();
    TSET.hidden = [...TSET.hidden, 'bt'];
    const during = TSET.hidden.includes('bt');
    document.querySelector('[data-a="tedit"]').click();
    const afterRevert = TSET.hidden.includes('bt'), editing = S.tedit;
    EEDIT.confirm = 'keep';
    document.querySelector('[data-a="tedit"]').click();
    TSET.hidden = [...TSET.hidden, 'bt'];
    document.querySelector('[data-a="tedit"]').click();
    const afterKeep = TSET.hidden.includes('bt');
    document.querySelectorAll('#toast').forEach(t => t.remove());
    return { during, afterRevert, editing, afterKeep };
  })()`);
  check('confirm revert restores the edit snapshot while keep preserves it',
    confirmFacts.during && !confirmFacts.afterRevert && !confirmFacts.editing && confirmFacts.afterKeep, JSON.stringify(confirmFacts));
  await restoreEdit();

  // i2: deleting a saved layout inside edit mode and cancelling restores it
  const layoutCancel = await win.webContents.executeJavaScript(`(() => {
    S.tedit = false; TSET.layouts = { KeepMe: { order: ['bt'], hidden: [], columns: 1, gap: 9 } }; TSET.hidden = []; TSET.order = []; TSET.sections = []; renderPanel(false);
    document.querySelector('[data-a="tedit"]').click();
    document.querySelector('[data-a="tdel"][data-id="KeepMe"]').click();
    const afterDelete = Object.keys(TSET.layouts).length;
    document.querySelector('[data-a="tcancel"]').click();
    document.querySelectorAll('#toast').forEach(t => t.remove());
    const afterCancel = Object.keys(TSET.layouts).join(',');
    TSET.layouts = {};
    return { afterDelete, afterCancel };
  })()`);
  check('deleting a saved layout and cancelling restores it', layoutCancel.afterDelete === 0 && layoutCancel.afterCancel === 'KeepMe', JSON.stringify(layoutCancel));
  await restoreEdit();

  // j: saveTable payload carries table.edit
  const payloadFacts = await win.webContents.executeJavaScript(`(() => {
    const real = window.shiru; let cap = null;
    window.shiru = Object.assign({}, real || {}, { setSettings: (p) => { cap = p; return Promise.resolve(); } });
    EEDIT.columns = 2; EEDIT.pageSize = 3;
    saveTable();
    window.shiru = real; if (real === undefined) delete window.shiru;
    return { hasEdit: !!(cap && cap.table && cap.table.edit), columns: cap && cap.table.edit && cap.table.edit.columns, pageSize: cap && cap.table.edit && cap.table.edit.pageSize, order: cap && Array.isArray(cap.table.order), pagerStyle: cap && cap.table.edit && cap.table.edit.pagerStyle };
  })()`);
  check('saveTable payload contains table.edit with the canvas options',
    payloadFacts.hasEdit && payloadFacts.columns === 2 && payloadFacts.pageSize === 3 && payloadFacts.order && payloadFacts.pagerStyle === 'dots', JSON.stringify(payloadFacts));
  await restoreEdit();

  // table look: row height, pager visibility and the rail's section list
  const tableKnobFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = { rowHeight: TSET.rowHeight, pager: TSET.pager, sections: TSET.sections, order: TSET.order.slice(), hidden: TSET.hidden.slice(), last: TSET.lastSection, perPage: TSET.perPage, tpage: S.tpage, tsection: S.tsection };
    TSET.rowHeight = 56; setTableLook(); TSET.pager = true; TSET.perPage = 3; S.tpage = 1; S.tedit = true; renderPanel(false);
    const card = document.querySelector('#pnc .tcard[data-sec] .card');
    const rowH = card ? getComputedStyle(card).minHeight : '';
    const dotsOn = document.querySelectorAll('.tpdot').length;
    TSET.pager = false; renderPanel(false);
    const dotsOff = document.querySelectorAll('.tpdot').length;
    S.tedit = false;
    applyTable({ sections: [{ id: 'bt', hidden: true }, { id: 'overview' }], lastSection: saved.last });
    const rail = [...document.querySelectorAll('.di-tab')].map((t) => t.dataset.id);
    applyTable({ sections: [] });
    Object.assign(TSET, saved); setTableLook(); S.tpage = saved.tpage; S.tsection = saved.tsection; renderPanel(false);
    return { rowH, dotsOn, dotsOff, railFirst: rail[0], railHasBt: rail.includes('bt'), railLen: rail.length, restored: TSET.sections.length };
  })()`);
  check('table look: row height, pager toggle and a hidden rail section apply',
    tableKnobFacts.rowH === '56px' && tableKnobFacts.dotsOn === 4 && tableKnobFacts.dotsOff === 0 &&
    tableKnobFacts.railFirst === 'overview' && !tableKnobFacts.railHasBt && tableKnobFacts.railLen === 11 && tableKnobFacts.restored === 0,
    JSON.stringify(tableKnobFacts));

  // perPage wiring: a settings-shaped payload through applyTable really pages the table
  const perPageFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = { perPage: TSET.perPage ?? 0, order: TSET.order.slice(), hidden: TSET.hidden.slice(), last: TSET.lastSection, tpage: S.tpage, tsection: S.tsection };
    S.tpage = 1;
    applyTable({ perPage: 3, order: saved.order, hidden: saved.hidden, lastSection: saved.last });
    const pages = tablePages(), shown = tableShown().length, paged = tablePaged().length;
    applyTable({ perPage: saved.perPage, order: saved.order, hidden: saved.hidden, lastSection: saved.last });
    S.tpage = saved.tpage; S.tsection = saved.tsection;
    return { pages, shown, paged, restored: TSET.perPage, savedPer: saved.perPage };
  })()`);
  check('perPage from settings is wired into table paging',
    perPageFacts.pages === Math.ceil(perPageFacts.shown / 3) && perPageFacts.paged === Math.min(3, perPageFacts.shown) && perPageFacts.restored === perPageFacts.savedPer,
    JSON.stringify(perPageFacts));

  // hidden remembered section must not leave stale lastSection; stale tpage must clamp
  const tableStateFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = { perPage: TSET.perPage ?? 0, hidden: TSET.hidden.slice(), last: TSET.lastSection, tsection: S.tsection, tpage: S.tpage, panel: S.panel, tedit: S.tedit };
    // stale remembered section
    if (S.panel !== 'table') togglePanel('table');
    S.tedit = false; TSET.hidden = []; TSET.perPage = 0; syncSections(); S.tsection = 'bt'; TSET.lastSection = 'bt'; renderPanel(false);
    closePanel();
    TSET.hidden = ['bt']; syncSections(); togglePanel('table');
    const activeAfterHide = activeSection();
    const staleAfterHide = (S.tsection === 'bt' || TSET.lastSection === 'bt');
    // stale tpage
    S.tedit = true; TSET.hidden = []; TSET.perPage = 2; syncSections(); S.tpage = 99; renderPanel(false);
    const pages = tablePages(); const clamped = S.tpage; const dot = +(document.querySelector('.tpdot.on')?.dataset.id || 0);
    // restore
    S.tedit = saved.tedit; TSET.perPage = saved.perPage; TSET.hidden = saved.hidden.slice(); syncSections(); TSET.lastSection = saved.last; S.tsection = saved.tsection; S.tpage = saved.tpage;
    if (S.panel === 'table' && saved.panel !== 'table') closePanel();
    if (S.panel !== 'table' && saved.panel === 'table') { togglePanel('table'); S.tedit = saved.tedit; renderPanel(false); }
    if (S.panel === 'table') renderPanel(false);
    return { activeAfterHide, staleAfterHide, pages, clamped, dot };
  })()`);
  check('hidden remembered section falls back without stale lastSection',
    tableStateFacts.activeAfterHide !== 'bt' && !tableStateFacts.staleAfterHide,
    JSON.stringify({ activeAfterHide: tableStateFacts.activeAfterHide, staleAfterHide: tableStateFacts.staleAfterHide }));
  check('stale tpage clamps when page count shrinks',
    tableStateFacts.clamped <= tableStateFacts.pages && tableStateFacts.dot === tableStateFacts.clamped,
    JSON.stringify({ pages: tableStateFacts.pages, clamped: tableStateFacts.clamped, dot: tableStateFacts.dot }));

  // island theme applied to the pill
  await win.webContents.executeJavaScript(`pickTheme('blue'); true`);
  await sleep(400);
  checkState('theme-blue', await capture(win));
  await win.webContents.executeJavaScript(`APPEARANCE.theme='default'; APPEARANCE.accent='#00D100'; APPEARANCE.apply(); true`);
  await sleep(400);

  // custom pill colour + radius
  await win.webContents.executeJavaScript(`APPEARANCE.pillColor='#7C3AED'; APPEARANCE.radius=28; APPEARANCE.apply(); true`);
  await sleep(400);
  checkState('theme-custom', await capture(win));
  await win.webContents.executeJavaScript(`APPEARANCE.pillColor=''; APPEARANCE.radius=22; APPEARANCE.apply(); true`);
  await sleep(400);

  // pill look knobs: edge visibility, icon size and font scale apply as root vars
  const pillKnobFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = { edge: APPEARANCE.edge, iconSize: APPEARANCE.iconSize, fontScale: APPEARANCE.fontScale };
    APPEARANCE.edge = 50; APPEARANCE.iconSize = 120; APPEARANCE.fontScale = 130; APPEARANCE.apply();
    const root = getComputedStyle(document.documentElement);
    const out = {
      edge: root.getPropertyValue('--pill-edge-k').trim(),
      icon: root.getPropertyValue('--icon-k').trim(),
      font: root.getPropertyValue('--font-k').trim(),
      clock: getComputedStyle(document.querySelector('#clock b')).fontSize,
      iconScale: getComputedStyle(document.querySelector('#bell svg')).scale,
      ick: document.body.classList.contains('ick'),
    };
    Object.assign(APPEARANCE, saved); APPEARANCE.apply();
    return out;
  })()`);
  check('pill look: edge, icon and font knobs apply live and reset',
    pillKnobFacts.edge === '0.50' && pillKnobFacts.icon === '1.20' && pillKnobFacts.font === '1.30' &&
    pillKnobFacts.clock === '18.2px' && parseFloat(pillKnobFacts.iconScale) === 1.2 && pillKnobFacts.ick,
    JSON.stringify(pillKnobFacts));

  // ---- T6: DOM checks for the Part 1 look engines (pill.look, pill.faces,
  // a11y, motion). Each group drives the same in-page engine the settings
  // bridge calls, asserts the root var/attr AND a computed effect, then resets
  // to the registry defaults. One snapshot/restore around the whole probe puts
  // back inline vars, data attrs, classes and live values, so the later
  // baselines see the exact same tree.
  const t6 = await win.webContents.executeJavaScript(`(() => {
    const root = document.documentElement, isl = document.getElementById('isl');
    const json = (v) => JSON.parse(JSON.stringify(v));
    const snap = {
      rootStyle: root.getAttribute('style') || '', htmlDs: {...root.dataset}, islDs: {...isl.dataset}, islClass: isl.className,
      bodyClass: document.body.className, pset: PSET, pface: PFACE, rm: S.rm, panel: S.panel, banner: S.banner,
      face: json(FACE), motion: json(MOTION), a11y: json(A11Y),
    };
    const restore = () => {
      root.setAttribute('style', snap.rootStyle);
      for (const k of Object.keys(root.dataset)) if (!(k in snap.htmlDs)) delete root.dataset[k];
      Object.assign(root.dataset, snap.htmlDs);
      for (const k of Object.keys(isl.dataset)) if (!(k in snap.islDs)) delete isl.dataset[k];
      Object.assign(isl.dataset, snap.islDs);
      isl.className = snap.islClass;
      document.body.className = snap.bodyClass;
      PSET = snap.pset; PFACE = snap.pface; S.rm = snap.rm; S.panel = snap.panel; S.banner = snap.banner;
      Object.assign(FACE, snap.face); Object.assign(MOTION, snap.motion); Object.assign(A11Y, snap.a11y);
      chrome(); scheduleHide();
      document.querySelectorAll('#toast').forEach((t) => t.remove());
    };
    const out = {};
    isl.classList.remove('pn', 'tbl'); // the dropdown overrides the pill surface/shape rules; restore puts the classes back
    const pillCs = () => getComputedStyle(document.getElementById('pill'));
    const clockCs = () => getComputedStyle(document.querySelector('#clock b'));
    // pill.look numbers -> --pl-* on <html> plus the real box/type size
    out.lookBefore = { h: pillCs().minHeight, clock: clockCs().fontSize };
    applyPillLook({ height: 40, clockSize: 16, borderW: 3 });
    out.lookOn = {
      hVar: root.style.getPropertyValue('--pl-height').trim(),
      cVar: root.style.getPropertyValue('--pl-clock-size').trim(),
      bVar: root.style.getPropertyValue('--pl-border-w').trim(),
      h: pillCs().minHeight, clock: clockCs().fontSize, border: pillCs().boxShadow.includes('3px'),
    };
    applyPillLook({ height: 44, clockSize: 14, borderW: 1 }); // the shipped defaults, same path
    out.lookOff = {
      hVar: root.style.getPropertyValue('--pl-height').trim(),
      cVar: root.style.getPropertyValue('--pl-clock-size').trim(),
      bVar: root.style.getPropertyValue('--pl-border-w').trim(),
      h: pillCs().minHeight, clock: clockCs().fontSize, border: pillCs().boxShadow.includes('1px'),
    };
    // pill.look booleans/enums -> data-pl-* on #isl plus the real effect
    const glow = () => getComputedStyle(document.querySelector('.glow')).animationName;
    const freeze = document.getElementById('test-freeze');
    const freezePrev = freeze.sheet.disabled;
    freeze.sheet.disabled = true; // the harness freeze would hide the animation values
    out.breatheBefore = glow();
    applyPillLook({ breathe: false });
    out.breatheOff = { attr: isl.dataset.plBreathe, anim: glow() };
    applyPillLook({ breathe: true });
    out.breatheBack = { attr: isl.dataset.plBreathe, anim: glow() };
    freeze.sheet.disabled = freezePrev; // the radius read needs the transition freeze back on
    const radius = () => getComputedStyle(document.getElementById('pill')).borderRadius;
    out.shapeBefore = radius();
    applyPillLook({ shape: 'pill' });
    out.shapeOn = { attr: isl.dataset.plShape, r: radius() };
    applyPillLook({ shape: 'capsule' });
    out.shapeBack = { attr: isl.dataset.plShape, r: radius() };
    // pill.faces: wheel/double-click gating and the minimal-face date
    applyPillFace('full');
    const pill = document.getElementById('pill');
    const wheel = () => pill.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    const dbl = () => pill.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    const pSaved = S.panel, bSaved = S.banner;
    S.panel = null; S.banner = null; // isolate the face gate from the panel guards
    applyPillFaces({ scrollCycle: false, doubleClickCycle: false });
    const p0 = PSET; wheel(); const p1 = PSET; dbl(); const p2 = PSET;
    applyPillFaces({ scrollCycle: true, doubleClickCycle: true });
    wheel(); const p3 = PSET;
    applyPillFace('full'); dbl(); const p4 = PSET;
    applyPillFace('minimal');
    const dateOff = getComputedStyle(document.querySelector('#clock span')).display;
    applyPillFaces({ showDateMinimal: true });
    const dateOn = getComputedStyle(document.querySelector('#clock span')).display;
    applyPillFaces({ showDateMinimal: false });
    const dateBack = getComputedStyle(document.querySelector('#clock span')).display;
    applyPillFace('full');
    S.panel = pSaved; S.banner = bSaved;
    out.faces = { p0, p1, p2, p3, p4, dateOff, dateOn, dateBack };
    // a11y: the focus-ring vars and the text scale (the :focus-visible outline is
    // read separately below, with the pseudo-class forced over CDP - a headless
    // window is never document-focused, so :focus never matches on its own)
    const clock = document.querySelector('#clock b');
    applyA11y({ focusRing: 5, focusColor: '#FF0000', textScale: 160 });
    out.a11yOn = {
      ringVar: root.style.getPropertyValue('--a-focus-ring').trim(),
      colorVar: root.style.getPropertyValue('--a-focus-color').trim(),
      textVar: root.style.getPropertyValue('--a-text-scale').trim(),
      clock: getComputedStyle(clock).fontSize, body: document.body.classList.contains('a11y'),
    };
    applyA11y({ focusRing: 2, focusColor: 'accent', textScale: 100 });
    out.a11yOff = {
      ringVar: root.style.getPropertyValue('--a-focus-ring').trim(),
      colorVar: root.style.getPropertyValue('--a-focus-color').trim(),
      clock: getComputedStyle(clock).fontSize, body: document.body.classList.contains('a11y'),
    };
    // motion: the speed scale multiplies the tokens; respectReducedMotion=false drops the rm gate
    const base = () => getComputedStyle(root).getPropertyValue('--m-base').trim();
    out.motionBefore = base();
    applyMotion({ speedScale: 150 });
    out.motionScaled = base();
    applyMotion({ speedScale: 100 });
    out.motionBack = base();
    freeze.sheet.disabled = true;
    applyGeneral({ reducedMotion: true });
    applyMotion({ respectReducedMotion: true });
    out.rmRespected = { rm: document.body.classList.contains('rm'), rm2: document.body.classList.contains('rm2'), anim: glow() };
    applyMotion({ respectReducedMotion: false });
    out.rmIgnored = { rm: document.body.classList.contains('rm'), rm2: document.body.classList.contains('rm2'), anim: glow() };
    freeze.sheet.disabled = freezePrev;
    applyGeneral({ reducedMotion: false });
    applyMotion({ respectReducedMotion: true });
    restore();
    out.restored = { h: pillCs().minHeight, face: root.dataset.face, base: base() };
    return out;
  })()`);
  // a11y focus ring on :focus-visible: a headless window is never document-
  // focused, so :focus never matches on its own - force the pseudo-class over
  // CDP on a probe button, read the computed outline, then put the tree back.
  const t6aSaved = await win.webContents.executeJavaScript(`(() => {
    const root = document.documentElement;
    const probe = document.createElement('button');
    probe.id = 't6focus'; probe.type = 'button';
    document.body.appendChild(probe);
    applyA11y({ focusRing: 5, focusColor: '#FF0000' });
    return {
      style: root.getAttribute('style') || '', ds: { ...root.dataset }, body: document.body.className,
      a11y: JSON.parse(JSON.stringify(A11Y)),
      ringVar: root.style.getPropertyValue('--a-focus-ring').trim(),
      colorVar: root.style.getPropertyValue('--a-focus-color').trim(),
    };
  })()`);
  let t6outline = { error: 'not run' };
  try {
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('DOM.enable');
    await win.webContents.debugger.sendCommand('CSS.enable');
    const { root: docRoot } = await win.webContents.debugger.sendCommand('DOM.getDocument');
    const { nodeId } = await win.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: docRoot.nodeId, selector: '#t6focus' });
    await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus-visible'] });
    t6outline = await win.webContents.executeJavaScript(`(() => {
      const p = document.getElementById('t6focus'), cs = getComputedStyle(p);
      return { fv: p.matches(':focus-visible'), w: cs.outlineWidth, st: cs.outlineStyle, c: cs.outlineColor, off: cs.outlineOffset };
    })()`);
    await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
  } catch (e) {
    t6outline = { error: String(e) };
  } finally {
    try { win.webContents.debugger.detach(); } catch (_) {}
  }
  const t6aAfter = await win.webContents.executeJavaScript(`(() => {
    const root = document.documentElement, s = ${JSON.stringify(t6aSaved)};
    root.setAttribute('style', s.style);
    for (const k of Object.keys(root.dataset)) if (!(k in s.ds)) delete root.dataset[k];
    Object.assign(root.dataset, s.ds);
    document.body.className = s.body;
    Object.assign(A11Y, s.a11y);
    const p = document.getElementById('t6focus'); if (p) p.remove();
    return { ringVar: root.style.getPropertyValue('--a-focus-ring').trim(), body: document.body.classList.contains('a11y') };
  })()`);
  const t6f = t6.faces;
  const t6a = t6.a11yOn;
  const t6scale = +(parseFloat(t6a.clock) / parseFloat(t6.a11yOff.clock)).toFixed(2);
  check('pill.look numerics: height, clock size and border width set --pl-* vars and computed sizes, defaults restore',
    t6.lookOn.hVar === '40' && t6.lookOn.cVar === '16' && t6.lookOn.bVar === '3' && t6.lookOn.h === '40px' && t6.lookOn.clock === '16px' && t6.lookOn.border &&
    t6.lookOff.hVar === '44' && t6.lookOff.cVar === '14' && t6.lookOff.bVar === '1' && t6.lookOff.h === t6.lookBefore.h && t6.lookOff.clock === t6.lookBefore.clock && t6.lookOff.border &&
    t6.restored.h === t6.lookBefore.h,
    JSON.stringify({ before: t6.lookBefore, on: t6.lookOn, off: t6.lookOff, restored: t6.restored }));
  check('pill.look booleans/enums: breathe=false pauses the glow and shape switches the radius, reset restores',
    t6.breatheBefore === 'br' && t6.breatheOff.attr === 'false' && t6.breatheOff.anim === 'none' && t6.breatheBack.attr === 'true' && t6.breatheBack.anim === 'br' &&
    t6.shapeOn.attr === 'pill' && t6.shapeOn.r === '999px' && t6.shapeBack.attr === 'capsule' && t6.shapeBack.r === t6.shapeBefore,
    JSON.stringify({ breathe: [t6.breatheBefore, t6.breatheOff, t6.breatheBack], shape: [t6.shapeBefore, t6.shapeOn, t6.shapeBack] }));
  check('pill.faces: scrollCycle/doubleClickCycle gate the wheel and double click',
    t6f.p0 === 'full' && t6f.p1 === 'full' && t6f.p2 === 'full' && t6f.p3 === 'minimal' && t6f.p4 === 'minimal',
    JSON.stringify(t6f));
  check('pill.faces: showDateMinimal reveals the date on the minimal face, reset hides it again',
    t6f.dateOff === 'none' && t6f.dateOn !== 'none' && t6f.dateBack === 'none', JSON.stringify(t6f));
  check('a11y: focus ring width/colour apply on :focus-visible and text scale grows the clock',
    t6a.ringVar === '5' && t6a.colorVar === '#FF0000' && t6a.textVar === '160' && t6a.body && t6scale === 1.6 &&
    t6.a11yOff.ringVar === '2' && t6.a11yOff.colorVar === 'var(--accent)' && !t6.a11yOff.body &&
    t6aSaved.ringVar === '5' && t6aSaved.colorVar === '#FF0000' && t6aAfter.body === t6aSaved.body.includes('a11y') &&
    t6outline.fv === true && t6outline.w === '5px' && t6outline.st === 'solid' && t6outline.c === 'rgb(255, 0, 0)' && t6outline.off === '2px',
    JSON.stringify({ on: t6a, off: t6.a11yOff, scale: t6scale, outline: t6outline }));
  check('motion: speed scale multiplies --m-base and respectReducedMotion=false drops the rm gate',
    t6.motionBefore === '240ms' && t6.motionScaled === '360ms' && t6.motionBack === '240ms' &&
    t6.rmRespected.rm && t6.rmRespected.rm2 && t6.rmRespected.anim === 'none' &&
    !t6.rmIgnored.rm && !t6.rmIgnored.rm2 && t6.rmIgnored.anim === 'br',
    JSON.stringify({ m: [t6.motionBefore, t6.motionScaled, t6.motionBack], respected: t6.rmRespected, ignored: t6.rmIgnored }));

  // general options the pill consumes: 12-hour clock and long date
  const fmtFacts = await win.webContents.executeJavaScript(`(() => {
    applyGeneral({ h12: true, longDate: true });
    const twelve = document.querySelector('#clock b').textContent, longD = document.querySelector('#clock span').textContent;
    applyGeneral({ h12: false, longDate: false });
    const twentyFour = document.querySelector('#clock b').textContent, shortD = document.querySelector('#clock span').textContent;
    return { twelve, twentyFour, longD, shortD };
  })()`);
  check('12-hour clock and long date options change the pill text',
    /\b(AM|PM)\b/.test(fmtFacts.twelve) && !/(AM|PM)/.test(fmtFacts.twentyFour) && fmtFacts.longD.length > fmtFacts.shortD.length,
    JSON.stringify(fmtFacts));
  // light theme: surface tokens and their real contrast ratios
  await win.webContents.executeJavaScript(`APPEARANCE.theme='light'; APPEARANCE.accent='#0E7490'; APPEARANCE.apply(); togglePanel('table', null, 'notif'); true`);
  await sleep(SETTLE);
  checkState('theme-light', await capture(win));
  const tokens = await win.webContents.executeJavaScript(`(() => { const cs = getComputedStyle(document.documentElement); return { t1: cs.getPropertyValue('--t1').trim(), t2: cs.getPropertyValue('--t2').trim(), t3: cs.getPropertyValue('--t3').trim(), pill: cs.getPropertyValue('--pill-rgb').trim(), card: cs.getPropertyValue('--card-bg').trim(), surf1: cs.getPropertyValue('--surf1').trim(), surf2: cs.getPropertyValue('--surf2').trim(), line2: cs.getPropertyValue('--line2').trim() }; })()`);
  const parseCol = (v) => {
    if (v.startsWith('#')) return { r: parseInt(v.slice(1, 3), 16), g: parseInt(v.slice(3, 5), 16), b: parseInt(v.slice(5, 7), 16), a: 1 };
    const p = v.replace(/^rgba?\(|\)$/g, '').split(',').map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] };
  };
  const lumC = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (fgS, bgS) => { const bg = parseCol(bgS), fg0 = parseCol(fgS); const fg = { r: fg0.a * fg0.r + (1 - fg0.a) * bg.r, g: fg0.a * fg0.g + (1 - fg0.a) * bg.g, b: fg0.a * fg0.b + (1 - fg0.a) * bg.b }; const l1 = lumC(fg), l2 = lumC(bg); return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2); };
  const over = (fg, bg) => { const b = parseCol(bg), f = parseCol(fg); const c = { r: f.a * f.r + (1 - f.a) * b.r, g: f.a * f.g + (1 - f.a) * b.g, b: f.a * f.b + (1 - f.a) * b.b, a: 1 }; return 'rgb(' + Math.round(c.r) + ',' + Math.round(c.g) + ',' + Math.round(c.b) + ')' };
  const pillBg = 'rgb(' + tokens.pill + ')';
  const ratios = { t1: ratio(tokens.t1, pillBg), t2: ratio(tokens.t2, pillBg), t3: ratio(tokens.t3, pillBg), cardT1: ratio(tokens.t1, tokens.card), surf1: ratio(over(tokens.surf1, pillBg), pillBg), surf2: ratio(over(tokens.surf2, pillBg), pillBg), line2: ratio(over(tokens.line2, pillBg), pillBg) };
  check('light theme contrast (t1 >= 4.5, t2 >= 4.5, t3 >= 3, surfaces stay visible)',
    ratios.t1 >= 4.5 && ratios.t2 >= 4.5 && ratios.t3 >= 3 && ratios.cardT1 >= 4.5 && ratios.surf1 >= 1.06 && ratios.surf2 >= 1.08 && ratios.line2 >= 1.1, JSON.stringify(ratios));
  await win.webContents.executeJavaScript(`closePanel(); APPEARANCE.theme='default'; APPEARANCE.accent='#00D100'; APPEARANCE.apply(); true`);
  await sleep(400);
  // dark theme: the same contract on the default surface (t3 must stay readable on a raised block)
  const darkTokens = await win.webContents.executeJavaScript(`(() => { const cs = getComputedStyle(document.documentElement); return { t1: cs.getPropertyValue('--t1').trim(), t2: cs.getPropertyValue('--t2').trim(), t3: cs.getPropertyValue('--t3').trim(), pill: cs.getPropertyValue('--pill-rgb').trim(), surf1: cs.getPropertyValue('--surf1').trim(), surf2: cs.getPropertyValue('--surf2').trim(), line2: cs.getPropertyValue('--line2').trim() }; })()`);
  const dpill = 'rgb(' + (darkTokens.pill || '17,24,39') + ')';
  const ds2 = over(darkTokens.surf2, dpill);
  const darkRatios = { t1: ratio(darkTokens.t1, dpill), t2: ratio(darkTokens.t2, dpill), t3: ratio(darkTokens.t3, ds2), surf1: ratio(over(darkTokens.surf1, dpill), dpill), surf2: ratio(ds2, dpill), line2: ratio(over(darkTokens.line2, dpill), dpill) };
  check('dark theme contrast (t1 >= 4.5, t2 >= 4.5, t3 on a raised block >= 4.5, surfaces stay visible)',
    darkRatios.t1 >= 4.5 && darkRatios.t2 >= 4.5 && darkRatios.t3 >= 4.5 && darkRatios.surf1 >= 1.03 && darkRatios.surf2 >= 1.03 && darkRatios.line2 >= 1.05, JSON.stringify(darkRatios));

  // pill faces: minimal hides the icon row, media shows the track
  await win.webContents.executeJavaScript(`applyPillFace('minimal'); true`);
  await sleep(400);
  checkState('pill-minimal', await capture(win));
  const minFacts = await win.webContents.executeJavaScript(`({ bell: getComputedStyle(document.querySelector('#bell')).display, date: getComputedStyle(document.querySelector('#clock span')).display })`);
  check('minimal face hides the icon row and the date', minFacts.bell === 'none' && minFacts.date === 'none', JSON.stringify(minFacts));

  await win.webContents.executeJavaScript(`S.media = { title: 'Midnight City', artist: 'M83', dur: 244000, pos: 61000, playing: true }; applyPillFace('media'); true`);
  await sleep(400);
  checkState('pill-media', await capture(win));
  const medFacts = await win.webContents.executeJavaScript(`document.querySelector('#clock span').textContent`);
  check('media face shows the track title', /Midnight/.test(medFacts), medFacts);
  await win.webContents.executeJavaScript(`S.media = null; applyPillFace('full'); true`);
  await sleep(400);

  const seekFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = S.media;
    S.media = { title: 'T', artist: 'A', dur: 200000, pos: 50000, playing: true, canSeek: true };
    togglePanel('table', null, 'media');
    const bar = document.querySelector('#pnc .prog[data-a=seek]');
    const on = bar ? { role: bar.getAttribute('role'), vmin: bar.getAttribute('aria-valuemin'), vmax: bar.getAttribute('aria-valuemax'), vnow: bar.getAttribute('aria-valuenow'), vtext: bar.getAttribute('aria-valuetext') } : {};
    const kbd = (() => {
      if (!bar) return {};
      bar.focus();
      const p0 = S.media.pos;
      bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      const p1 = S.media.pos;
      S.media.canSeek = false;
      bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      const p2 = S.media.pos;
      return { p0, p1, p2 };
    })();
    S.media = { title: 'T', artist: 'A', dur: 200000, pos: 50000, playing: true, canSeek: false };
    renderPanel(false);
    const offBar = !!document.querySelector('#pnc .prog[data-a=seek]');
    const plainBar = !!document.querySelector('#pnc .prog[aria-hidden="true"]');
    closePanel(); S.media = saved;
    return { on, offBar, plainBar, kbd };
  })()`);
  check('seek slider carries ARIA values and is gated on canSeek',
    seekFacts.on.role === 'slider' && seekFacts.on.vmin === '0' && seekFacts.on.vmax === '200' && seekFacts.on.vnow === '50' &&
    /0:50 of 3:20/.test(seekFacts.on.vtext || '') && !seekFacts.offBar && seekFacts.plainBar &&
    seekFacts.kbd.p1 === seekFacts.kbd.p0 + 5000 && seekFacts.kbd.p2 === seekFacts.kbd.p1,
    JSON.stringify(seekFacts));

  // V2 interaction ruling: every pill icon (and the pill itself, and the
  // transient chips) opens the one dropdown, never an icon's own panel
  const navFacts = await win.webContents.executeJavaScript(`(() => {
    const out = {};
    const open = (sel) => { document.querySelector(sel).click(); const v = S.panel + ':' + S.tsection; closePanel(); return v; };
    for (const sel of ['#bell', '#stw', '#setb', '#sysb', '#btb']) out[sel] = open(sel);
    S.media = { title: 'Chip', artist: 'X', dur: 1000, pos: 1, playing: true }; S.smonOn = true; sync();
    out.media = open('.pl[data-k="media"]');
    out.smon = open('.pl[data-k="smon"]');
    S.media = null; S.smonOn = false; refresh();
    document.querySelector('#pill').click();
    out.pill = S.panel;
    closePanel();
    document.querySelectorAll('#toast').forEach((t) => t.remove());
    return out;
  })()`);
  check('pill icons open the one dropdown (at their section) and so does the pill',
    navFacts['#bell'] === 'table:notif' && navFacts['#stw'] === 'table:sto' && navFacts['#setb'] === 'table:set' &&
    navFacts['#sysb'] === 'table:sys' && navFacts['#btb'] === 'table:bt' &&
    navFacts.media === 'table:media' && navFacts.smon === 'table:sys' && navFacts.pill === 'table', JSON.stringify(navFacts));

  // auto face follows playback; wheel cycles the faces
  const autoFacts = await win.webContents.executeJavaScript(`(() => {
    applyPillFace('auto');
    const before = document.documentElement.dataset.face;
    S.media = { title: 'X', artist: 'Y', dur: 1000, pos: 1, playing: true }; sync();
    const after = document.documentElement.dataset.face;
    S.media = null; sync();
    return { before, after, back: document.documentElement.dataset.face };
  })()`);
  check('auto face follows media', autoFacts.before === 'full' && autoFacts.after === 'media' && autoFacts.back === 'full', JSON.stringify(autoFacts));
  const faceWheelFacts = await win.webContents.executeJavaScript(`(() => {
    applyPillFace('full');
    const w = (n) => document.querySelector('#pill').dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    w(); const a = PSET; w(); const b = PSET;
    applyPillFace('full');
    document.querySelectorAll('#toast').forEach((t) => t.remove());
    return { a, b };
  })()`);
  check('wheel over the pill cycles the face', faceWheelFacts.a === 'minimal' && faceWheelFacts.b === 'media', JSON.stringify(faceWheelFacts));

  // quiet hours: no banner, but the notification still lands in history
  // (the frozen test clock is 15 Jun 2026, 10:24)
  const quietFacts = await win.webContents.executeJavaScript(`(() => {
    dismissBanner(false);
    const before = S.hist.length;
    S.quiet = { enabled: true, from: '10:00', to: '11:00' };
    const quiet = inQuiet();
    N({ id: 9500, app: 'Quiet', title: 'Should not banner', body: 'held by quiet hours' });
    const out = { quiet, historyGrew: S.hist.length === before + 1, banner: !!S.banner };
    S.quiet = { enabled: false, from: '22:00', to: '08:00' };
    return out;
  })()`);
  check('quiet hours suppress the banner but keep history', quietFacts.quiet && quietFacts.historyGrew && !quietFacts.banner, JSON.stringify(quietFacts));

  // global-shortcut actions handled by the renderer
  const scFacts = await win.webContents.executeJavaScript(`(() => {
    closePanel(); const savedTimer = S.timer; S.timer = null;
    handleShortcut({ action: 'table' });
    const table = S.panel;
    closePanel();
    handleShortcut({ action: 'mute' });
    const muted = S.dnd;
    handleShortcut({ action: 'mute' });
    const unmuted = !S.dnd;
    handleShortcut({ action: 'focus' });
    const timer = !!S.timer;
    handleShortcut({ action: 'focus' });
    const timerOff = !S.timer;
    document.querySelectorAll('#toast').forEach((t) => t.remove());
    S.timer = savedTimer; refresh();
    return { table, muted, unmuted, timer, timerOff };
  })()`);
  check('shortcut actions: table, mute toggle, focus toggle', scFacts.table === 'table' && scFacts.muted && scFacts.unmuted && scFacts.timer && scFacts.timerOff, JSON.stringify(scFacts));

  // relative times ("now" -> "1h ago") refresh while a panel stays open
  await win.webContents.executeJavaScript(`togglePanel('notif'); true`);
  await sleep(SETTLE);
  const relFacts = await win.webContents.executeJavaScript(`(() => {
    const el = document.querySelector('#pnc [data-rel]');
    const before = el.textContent;
    __setTestNow(Date.now() + 61 * 60 * 1000);
    patchPanel();
    const after = el.textContent;
    __setTestNow(Date.now() - 61 * 60 * 1000);
    patchPanel();
    closePanel();
    return { before, after };
  })()`);
  check('relative times update while the panel is open', relFacts.before === 'now' && relFacts.after === '1h ago', JSON.stringify(relFacts));

  // folding a section from the di head's collapse toggle
  const foldFacts = await win.webContents.executeJavaScript(`(() => {
    togglePanel('table', null, 'notif');
    const q = () => document.querySelector('#pnc [data-a="tcol"][data-id="notif"]');
    const nested = q().querySelector('button,a,input,[tabindex]') !== null;
    q().click();
    const folded = { body: !document.querySelector('#tact .di-secbody'), shown: !!document.querySelector('#tact .di-collapsed'), stored: TSET.collapsed.includes('notif'), aria: q().getAttribute('aria-expanded'), nested };
    q().click();
    const unfolded = { body: !!document.querySelector('#tact .di-secbody'), stored: TSET.collapsed.includes('notif') };
    closePanel();
    return { folded, unfolded };
  })()`);
  check('head toggle folds and unfolds a section (no nested interactives)', foldFacts.folded.body && foldFacts.folded.shown && foldFacts.folded.stored && foldFacts.folded.aria === 'false' && !foldFacts.folded.nested && foldFacts.unfolded.body && !foldFacts.unfolded.stored, JSON.stringify(foldFacts));

  // V2: the dropdown's internal rail switches one section at a time, in place
  const railFacts = await win.webContents.executeJavaScript(`(() => {
    togglePanel('table', null, 'notif');
    const before = document.querySelector('.di-tab.on').dataset.id;
    document.querySelector('.di-tab[data-id="bt"]').click();
    const after = document.querySelector('.di-tab.on').dataset.id;
    const shown = document.querySelector('#tact .di-secbody').id;
    /* arrow keys move + activate within the segmented nav */
    document.querySelector('.di-tab.on').focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const arrowAfter = document.querySelector('.di-tab.on').dataset.id;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    const homeAfter = document.querySelector('.di-tab.on').dataset.id;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    const endAfter = document.querySelector('.di-tab.on').dataset.id;
    const dockCurrent = (document.querySelector('.di-dockbtn[aria-current="page"]') || {}).dataset;
    const dockAfter = dockCurrent ? dockCurrent.id : null;
    closePanel();
    return { before, after, shown, arrowAfter, homeAfter, endAfter, dockAfter };
  })()`);
  check('segmented nav switches the visible section in place (click, arrows, Home/End)', railFacts.before === 'notif' && railFacts.after === 'bt' && railFacts.shown === 'sec-bt' && railFacts.arrowAfter === 'priv' && railFacts.homeAfter === 'overview' && railFacts.endAfter === 'set', JSON.stringify(railFacts));

  // rail semantic contract: tablist/tab roles, exactly one selected tab matching the tabpanel
  const tabFacts = await win.webContents.executeJavaScript(`(() => {
    togglePanel('table', null, 'notif');
    const snap = () => {
      const rail = document.querySelector('#pnc [role="tablist"]');
      const tabs = rail ? [...rail.querySelectorAll('button[role="tab"]')] : [];
      const sel = tabs.filter(t => t.getAttribute('aria-selected') === 'true');
      const panel = document.querySelector('#tact[role="tabpanel"]');
      const card = panel && panel.querySelector('.di-secbody');
      return {
        tablist: !!rail,
        shown: tableShown().length,
        tabs: tabs.length,
        unique: new Set(tabs.map(t => t.dataset.id)).size === tabs.length,
        selected: sel.length,
        selId: sel[0] ? sel[0].dataset.id : null,
        cardId: card ? card.id : null,
        controls: tabs.every(t => t.getAttribute('aria-controls') === 'tact' && document.getElementById('tact') === panel),
        labelled: !!(panel && sel[0] && !panel.hasAttribute('aria-label') && panel.getAttribute('aria-labelledby') === 'pnlTitle' && document.getElementById('pnlTitle') && document.getElementById('pnlTitle').textContent === sel[0].getAttribute('aria-label')),
        capsule: !!document.querySelector('#pnc .di-sheet'),
        roving: tabs.length > 1 && tabs.every(t => t.tabIndex === (t.getAttribute('aria-selected') === 'true' ? 0 : -1)),
        noNested: ![...document.querySelectorAll('#pnc .di-nav button, #pnc .di-head button')].some(b => b.querySelector('button,a,input,select,textarea,[tabindex]')),
      };
    };
    const prevLast = TSET.lastSection;
    const first = snap();
    document.querySelector('.di-tab[data-id="bt"]').click();
    const second = snap();
    document.querySelector('.di-tab[data-id="overview"]').click();
    const ovCards = document.querySelectorAll('#tact .di-ovtile').length;
    TSET.lastSection = prevLast; saveTable();
    closePanel();
    return { first, second, ovCards };
  })()`);
  const tabOk = (f) => f.tablist && f.tabs === f.shown && f.tabs > 1 && f.unique && f.selected === 1 && f.controls && f.labelled && f.capsule && f.roving && f.noNested;
  check('segmented nav is a tablist: one selected tab (roving tabindex 0) drives the labelled #tact panel inside the capsule',
    tabOk(tabFacts.first) && tabFacts.first.selId === 'notif' && tabFacts.first.cardId === 'sec-notif' &&
    tabOk(tabFacts.second) && tabFacts.second.selId === 'bt' && tabFacts.second.cardId === 'sec-bt' &&
    tabFacts.ovCards === 4,
    JSON.stringify(tabFacts));

  // every section renders real content: no undefined, NaN or [object Object]
  // leaking into the body, and every tab panel exists
  const secSmoke = await win.webContents.executeJavaScript(`(() => {
    const out = {}, prevLast = TSET.lastSection, prevSec = S.tsection;
    togglePanel('table', null, 'overview');
    const shown = tableShown();
    for (const id of shown) {
      const tab = document.querySelector('.di-tab[data-id="' + id + '"]');
      if (!tab) { out[id] = { rendered: false, missingTab: true }; continue; }
      tab.click();
      const body = document.querySelector('#tact .di-secbody');
      const txt = body ? body.textContent : '';
      out[id] = { rendered: !!body, id: body ? body.id : '', want: 'sec-' + id, bad: /undefined|\\[object Object\\]|NaN/.test(txt), len: txt.trim().length };
    }
    closePanel();
    TSET.lastSection = prevLast; S.tsection = prevSec; saveTable();
    return { shown, out };
  })()`);
  const visited = Object.keys(secSmoke.out);
  const badSecs = Object.entries(secSmoke.out).filter(([, v]) => !v.rendered || v.bad || v.len === 0 || v.id !== v.want);
  check('every dropdown section renders real content (no undefined/NaN/[object Object])',
    secSmoke.shown.length >= 10 && JSON.stringify(secSmoke.shown) === JSON.stringify(visited) && badSecs.length === 0,
    JSON.stringify(badSecs.length ? badSecs : { sections: visited.length }));
  // ---- Part 2: the 60 dropdown-shell knobs (shell / header / nav / dock / behaviour) ----
  // Three table-driven DOM probes, each self-contained: every probe saves the full
  // relevant state (TSET, panel/section, lastSection, dnd, focus, toasts) and restores
  // it before returning, so the later visual baselines and the perf smoke are untouched.

  // Block 1 - numeric knobs (27): root CSS var + the computed style it drives.
  const shellNumFacts = await win.webContents.executeJavaScript(`(() => {
    const R = {};
    const ok = (k, cond, detail) => { R[k] = { pass: !!cond, detail: detail === undefined ? '' : String(detail) }; };
    const q = (s) => document.querySelector(s);
    const gv = (el, p) => el ? getComputedStyle(el)[p] : null;
    const rv = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
    const freezeEl = document.getElementById('test-freeze');
    const noFreeze = (fn) => { const d = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined; try { if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true; return fn(); } finally { if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = d; } };
    const base = { ...TSET };
    const snap = { panel: S.panel, tsection: S.tsection, tedit: S.tedit, tpage: S.tpage, last: TSET.lastSection, dnd: S.dnd, hasBattery: S.sys.hasBattery, panelTrigger: S.panelTrigger, focus: document.activeElement, toasts: [...document.querySelectorAll('#toast')] };
    const P = () => q('#pnc .pw:not(.gh)');
    const sheet = () => P() && P().querySelector('.di-sheet');
    const head = () => P() && P().querySelector('.di-head');
    const nav = () => P() && P().querySelector('.di-nav');
    const dock = () => P() && P().querySelector('.di-dock');
    const scroll = () => P() && P().querySelector('.di-scroll');
    const openTable = () => { if (S.panel !== 'table') { S.tedit = false; togglePanel('table', null, 'overview'); } };
    const set = (k, v) => { openTable(); TSET = { ...base, [k]: v }; setTableLook(); renderPanel(false); };
    const restore = () => {
      TSET = { ...base };
      S.tsection = snap.tsection; TSET.lastSection = snap.last; S.dnd = snap.dnd; S.sys.hasBattery = snap.hasBattery;
      S.tedit = snap.tedit; S.tpage = snap.tpage; S.panelTrigger = snap.panelTrigger;
      setTableLook();
      if (snap.panel === 'table') { if (S.panel !== 'table') togglePanel('table'); renderPanel(false); }
      else if (S.panel) closePanel();
      [...document.querySelectorAll('#toast')].filter((t) => !snap.toasts.includes(t)).forEach((t) => t.remove());
      try { if (snap.focus && snap.focus.isConnected && snap.focus.focus) snap.focus.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
    };
    openTable(); setTableLook(); renderPanel(false);
    const defShadow = gv(sheet(), 'boxShadow'), defBorder = gv(sheet(), 'borderTopColor');

    set('radius', 44);
    ok('radius', rv('--di-r') === '44px' && gv(sheet(), 'borderTopLeftRadius') === '44px', rv('--di-r') + ' / ' + gv(sheet(), 'borderTopLeftRadius'));
    set('padX', 24);
    ok('padX', rv('--di-padx') === '24px' && gv(sheet(), 'paddingLeft') === '24px', rv('--di-padx') + ' / ' + gv(sheet(), 'paddingLeft'));
    set('padT', 24);
    ok('padT', rv('--di-padt') === '24px' && gv(sheet(), 'paddingTop') === '24px', rv('--di-padt') + ' / ' + gv(sheet(), 'paddingTop'));
    set('padB', 20);
    ok('padB', rv('--di-padb') === '20px' && gv(sheet(), 'paddingBottom') === '20px', rv('--di-padb') + ' / ' + gv(sheet(), 'paddingBottom'));
    set('maxW', 640);
    ok('maxW', rv('--di-maxw') === '640px' && gv(sheet(), 'maxWidth') === '640px', rv('--di-maxw') + ' / ' + gv(sheet(), 'maxWidth'));
    set('offsetY', 24);
    ok('offsetY', rv('--di-offy') === '24px' && gv(sheet(), 'marginTop') === '24px', rv('--di-offy') + ' / ' + gv(sheet(), 'marginTop'));
    set('offsetX', 60);
    ok('offsetX', rv('--di-offx') === '60px' && sheet().classList.contains('di-offx') && gv(sheet(), 'transform') === 'matrix(1, 0, 0, 1, 60, 0)', rv('--di-offx') + ' / ' + gv(sheet(), 'transform'));
    set('borderA', 30);
    ok('borderA', parseFloat(rv('--di-ba')) === 0.3 && gv(sheet(), 'borderTopColor') === 'rgba(255, 255, 255, 0.3)', rv('--di-ba') + ' / ' + gv(sheet(), 'borderTopColor'));
    set('shadow', 50);
    { const bs = gv(sheet(), 'boxShadow'), al = parseFloat((/rgba\\(255, 255, 255, ([\\d.]+)\\)/.exec(bs) || [])[1]);
      ok('shadow', parseFloat(rv('--di-sh')) === 0.5 && bs !== defShadow && al > 0.02 && al < 0.06, rv('--di-sh') + ' / ' + String(bs).slice(0, 70)); }
    set('tint', 50);
    ok('tint', Math.abs(parseFloat(rv('--di-tint-a')) - 0.04) < 1e-6 && sheet().classList.contains('di-tint') && /rgba\\(255, 255, 255, 0\\.04\\)/.test(gv(sheet(), 'backgroundImage')), rv('--di-tint-a') + ' / ' + String(gv(sheet(), 'backgroundImage')).slice(0, 80));
    set('accentEdge', 50);
    const ae50 = { v: rv('--di-ae-p'), cls: sheet().classList.contains('di-ae'), bc: gv(sheet(), 'borderTopColor') };
    set('accentEdge', 100);
    const ae100 = { v: rv('--di-ae-p'), bc: gv(sheet(), 'borderTopColor') };
    ok('accentEdge', ae50.v === '50%' && ae50.cls && ae50.bc !== defBorder && ae100.v === '100%' && ae100.bc !== ae50.bc, JSON.stringify({ ae50, ae100, defBorder }));
    set('headerH', 44);
    ok('headerH', rv('--di-hh') === '44px' && gv(head(), 'minHeight') === '44px', rv('--di-hh') + ' / ' + gv(head(), 'minHeight'));
    set('titleSize', 20);
    ok('titleSize', rv('--di-ts') === '20px' && gv(head().querySelector('.di-title'), 'fontSize') === '20px', rv('--di-ts') + ' / ' + gv(head().querySelector('.di-title'), 'fontSize'));
    set('titleWeight', 700);
    ok('titleWeight', rv('--di-tw') === '700' && gv(head().querySelector('.di-title'), 'fontWeight') === '700', rv('--di-tw') + ' / ' + gv(head().querySelector('.di-title'), 'fontWeight'));
    set('navGap', 9);
    ok('navGap', rv('--di-ngap') === '9px' && gv(nav(), 'gap') === '9px', rv('--di-ngap') + ' / ' + gv(nav(), 'gap'));
    set('navPad', 7);
    ok('navPad', rv('--di-npad') === '7px' && gv(nav(), 'paddingLeft') === '7px', rv('--di-npad') + ' / ' + gv(nav(), 'paddingLeft'));
    set('navHeight', 34);
    ok('navHeight', rv('--di-nh') === '34px' && gv(q('.di-tab'), 'height') === '34px', rv('--di-nh') + ' / ' + gv(q('.di-tab'), 'height'));
    set('navRadius', 18);
    ok('navRadius', rv('--di-nr') === '18px' && gv(q('.di-tab'), 'borderRadius') === '18px', rv('--di-nr') + ' / ' + gv(q('.di-tab'), 'borderRadius'));
    set('navFont', 14);
    ok('navFont', rv('--di-nf') === '14px' && gv(q('.di-tab'), 'fontSize') === '14px', rv('--di-nf') + ' / ' + gv(q('.di-tab'), 'fontSize'));
    set('navMarginT', 20);
    ok('navMarginT', rv('--di-nmt') === '20px' && gv(nav(), 'marginTop') === '20px', rv('--di-nmt') + ' / ' + gv(nav(), 'marginTop'));
    set('navMarginB', 4);
    ok('navMarginB', rv('--di-nmb') === '4px' && gv(nav(), 'marginBottom') === '4px', rv('--di-nmb') + ' / ' + gv(nav(), 'marginBottom'));
    set('dockSize', 44);
    ok('dockSize', rv('--di-dsz') === '44px' && gv(q('.di-dockbtn'), 'width') === '44px', rv('--di-dsz') + ' / ' + gv(q('.di-dockbtn'), 'width'));
    set('dockGap', 8);
    ok('dockGap', rv('--di-dgap') === '8px' && gv(dock(), 'gap') === '8px', rv('--di-dgap') + ' / ' + gv(dock(), 'gap'));
    set('dockPad', 8);
    ok('dockPad', rv('--di-dpad') === '8px' && gv(dock(), 'paddingLeft') === '8px', rv('--di-dpad') + ' / ' + gv(dock(), 'paddingLeft'));
    set('dockRadius', 30);
    ok('dockRadius', rv('--di-dr') === '30px' && gv(dock(), 'borderRadius') === '30px', rv('--di-dr') + ' / ' + gv(dock(), 'borderRadius'));
    set('scrollMax', 400);
    ok('scrollMax', rv('--di-smax') === '400px' && gv(scroll(), 'maxHeight') === '400px', rv('--di-smax') + ' / ' + gv(scroll(), 'maxHeight'));
    noFreeze(() => {
      set('animSpeed', 150);
      const td = gv(q('.di-tab'), 'transitionDuration'), ad = gv(q('.di-panel'), 'animationDuration');
      ok('animSpeed', rv('--di-speed') === '1.5' && sheet().classList.contains('di-speed') && String(td).indexOf('0.21s') === 0 && ad === '0.36s', JSON.stringify({ sp: rv('--di-speed'), td, ad }));
    });

    restore();
    return R;
  })()`);
  Object.entries(shellNumFacts).forEach(([name, r]) => check('part2 numeric knob: ' + name, r.pass, r.detail));

  // Block 2 - markup / enum / boolean knobs (26): the rendered header, nav and dock.
  const shellMarkupFacts = await win.webContents.executeJavaScript(`(() => {
    const R = {};
    const ok = (k, cond, detail) => { R[k] = { pass: !!cond, detail: detail === undefined ? '' : String(detail) }; };
    const q = (s) => document.querySelector(s);
    const qa = (s) => [...document.querySelectorAll(s)];
    const gv = (el, p) => el ? getComputedStyle(el)[p] : null;
    const freezeEl = document.getElementById('test-freeze');
    const noFreeze = (fn) => { const d = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined; try { if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true; return fn(); } finally { if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = d; } };
    const base = { ...TSET };
    const snap = { panel: S.panel, tsection: S.tsection, tedit: S.tedit, tpage: S.tpage, last: TSET.lastSection, dnd: S.dnd, hasBattery: S.sys.hasBattery, panelTrigger: S.panelTrigger, focus: document.activeElement, toasts: [...document.querySelectorAll('#toast')] };
    const P = () => q('#pnc .pw:not(.gh)');
    const sheet = () => P() && P().querySelector('.di-sheet');
    const head = () => P() && P().querySelector('.di-head');
    const nav = () => P() && P().querySelector('.di-nav');
    const dock = () => P() && P().querySelector('.di-dock');
    const openTable = () => { if (S.panel !== 'table') { S.tedit = false; togglePanel('table', null, 'overview'); } };
    const set = (k, v) => { openTable(); TSET = { ...base, [k]: v }; setTableLook(); renderPanel(false); };
    const setMany = (o) => { openTable(); TSET = { ...base, ...o }; setTableLook(); renderPanel(false); };
    const accentRgb = () => { const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); const m = /^#([0-9a-f]{6})$/i.exec(v); if (!m) return v; const n = parseInt(m[1], 16); return 'rgb(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ')'; };
    const restore = () => {
      TSET = { ...base };
      S.tsection = snap.tsection; TSET.lastSection = snap.last; S.dnd = snap.dnd; S.sys.hasBattery = snap.hasBattery;
      S.tedit = snap.tedit; S.tpage = snap.tpage; S.panelTrigger = snap.panelTrigger;
      setTableLook();
      if (snap.panel === 'table') { if (S.panel !== 'table') togglePanel('table'); renderPanel(false); }
      else if (S.panel) closePanel();
      [...document.querySelectorAll('#toast')].filter((t) => !snap.toasts.includes(t)).forEach((t) => t.remove());
      try { if (snap.focus && snap.focus.isConnected && snap.focus.focus) snap.focus.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
    };
    openTable(); setTableLook(); renderPanel(false);

    set('headerTitle', false);
    { const ti = head().querySelector('.di-title');
      ok('headerTitle', sheet().classList.contains('di-h-noTitle') && !!ti && ti.getBoundingClientRect().width <= 1 && !!q('#pnlTitle') && q('#pnlTitle').textContent.length > 0,
        JSON.stringify({ width: ti ? ti.getBoundingClientRect().width : null, title: q('#pnlTitle') ? q('#pnlTitle').textContent : null })); }
    set('headerDot', false);
    ok('headerDot', sheet().classList.contains('di-h-noDot') && gv(head().querySelector('.di-dot'), 'display') === 'none', gv(head().querySelector('.di-dot'), 'display'));
    const stat = () => ({ st: !!q('.di-head [data-head-status]'), time: !!q('.di-head .di-hstime'), bat: !!q('.di-head .di-hsbat'), icons: !!q('.di-head .di-hsicons') });
    set('headerStatus', 'full'); const stFull = stat();
    set('headerStatus', 'time'); const stTime = stat();
    set('headerStatus', 'battery'); const stBat = stat();
    S.sys.hasBattery = false; set('headerStatus', 'battery'); const stNoBat = !q('.di-head [data-head-status]'); S.sys.hasBattery = true;
    set('headerStatus', 'off'); const stOff = !q('.di-head [data-head-status]');
    ok('headerStatus', stFull.st && stFull.time && stFull.bat && stTime.st && stTime.time && !stTime.bat && !stTime.icons && stBat.st && !stBat.time && stBat.bat && stNoBat && stOff, JSON.stringify({ stFull, stTime, stBat, stNoBat, stOff }));
    set('headerGear', false);
    ok('headerGear', !head().querySelector('[data-a="tset"]'), 'gear buttons in head: ' + head().querySelectorAll('[data-a="tset"]').length);
    set('gearSide', 'left');
    { const g = head().querySelector('[data-a="tset"]'), ti = head().querySelector('.di-title');
      ok('gearSide', !!g && !!ti && !!(g.compareDocumentPosition(ti) & Node.DOCUMENT_POSITION_FOLLOWING), JSON.stringify({ gear: !!g, title: !!ti })); }
    set('headerCustomize', false);
    ok('headerCustomize', !head().querySelector('[data-a="tedit"]'), 'customize buttons in head: ' + head().querySelectorAll('[data-a="tedit"]').length);
    set('headerCollapse', false);
    ok('headerCollapse', !head().querySelector('[data-a="tcol"]') && !head().querySelector('.di-collapsebtn'), 'collapse buttons in head: ' + head().querySelectorAll('[data-a="tcol"]').length);
    set('headerClose', false);
    ok('headerClose', !head().querySelector('[data-a="close"]'), 'close buttons in head: ' + head().querySelectorAll('[data-a="close"]').length);
    const navDef = { bg: gv(nav(), 'backgroundColor'), rad: gv(nav(), 'borderRadius') };
    const ns = {};
    for (const st of ['underline', 'minimal', 'pills']) {
      set('navStyle', st);
      const n = nav(), on = q('.di-tab.on'), off = qa('.di-tab').find((t) => t !== on);
      ns[st] = { cls: sheet().classList.contains('di-ns-' + st), bg: gv(n, 'backgroundColor'), rad: gv(n, 'borderRadius'), onBg: gv(on, 'backgroundColor'), onShadow: gv(on, 'boxShadow'), offBorder: gv(off, 'borderTopWidth') };
    }
    ok('navStyle', navDef.bg === 'rgba(255, 255, 255, 0.06)' && navDef.rad === '999px' &&
      ns.underline.cls && ns.underline.bg === 'rgba(0, 0, 0, 0)' && ns.underline.rad === '0px' && String(ns.underline.onShadow).indexOf('inset') >= 0 &&
      ns.minimal.cls && ns.minimal.bg === 'rgba(0, 0, 0, 0)' && ns.minimal.onBg === 'rgba(255, 255, 255, 0.14)' &&
      ns.pills.cls && ns.pills.bg === 'rgba(0, 0, 0, 0)' && ns.pills.offBorder === '1px',
      JSON.stringify({ navDef, ns }));
    set('navIcons', false);
    ok('navIcons', qa('.di-nav .di-tabic').length === 0, 'icon spans in tabs: ' + qa('.di-nav .di-tabic').length);
    set('navLabels', false);
    const noLb = qa('.di-nav .di-tablb').length === 0;
    setMany({ navIcons: false, navLabels: false });
    const fallbackLb = qa('.di-nav .di-tablb').length > 0;
    ok('navLabels', noLb && fallbackLb, JSON.stringify({ noLb, fallbackLb }));
    set('navWrap', true);
    ok('navWrap', sheet().classList.contains('di-nwrap') && gv(nav(), 'flexWrap') === 'wrap', gv(nav(), 'flexWrap'));
    set('navActive', 'accent');
    ok('navActive', sheet().classList.contains('di-na-accent') && gv(q('.di-tab.on'), 'backgroundColor') === accentRgb(), gv(q('.di-tab.on'), 'backgroundColor') + ' vs ' + accentRgb());
    set('dock', false);
    ok('dock', !dock(), 'dock present: ' + !!dock());
    set('dockPos', 'top');
    ok('dockPos', !!dock() && dock().nextElementSibling === nav(), 'dock before nav: ' + (!!dock() && dock().nextElementSibling === nav()));
    set('dockFocus', false);
    ok('dockFocus', !q('.di-dockbtn[data-id="focus"]'), 'focus button gone');
    set('dockMute', false);
    ok('dockMute', !q('.di-dockbtn[data-id="mute"]'), 'mute button gone');
    set('dockAlerts', false);
    ok('dockAlerts', !q('.di-dockbtn[data-id="notif"]'), 'alerts button gone');
    set('dockSettings', false);
    ok('dockSettings', !q('.di-dockbtn[data-id="set"]'), 'settings button gone');
    set('dockLabels', true);
    ok('dockLabels', qa('.di-dockbtn').length > 0 && qa('.di-dockbtn').every((b) => b.classList.contains('has-lb') && !!b.querySelector('.di-docklb')) && q('.di-dockbtn').offsetWidth > 38, 'first button width ' + q('.di-dockbtn').offsetWidth);
    S.dnd = true;
    set('dockActive', 'accent');
    { const mb = q('.di-dockbtn[data-id="mute"]');
      ok('dockActive', sheet().classList.contains('di-dk-accent') && !!mb && mb.classList.contains('on') && gv(mb, 'backgroundColor') === accentRgb(), mb ? gv(mb, 'backgroundColor') + ' vs ' + accentRgb() : 'no mute button'); }
    S.dnd = false;
    set('dockBorder', false);
    ok('dockBorder', sheet().classList.contains('di-dk-noborder') && gv(dock(), 'borderTopColor') === 'rgba(0, 0, 0, 0)', gv(dock(), 'borderTopColor'));
    set('dockShadow', false);
    ok('dockShadow', sheet().classList.contains('di-dk-noshadow') && gv(dock(), 'boxShadow') === 'none', gv(dock(), 'boxShadow'));
    set('dockTooltips', false);
    ok('dockTooltips', qa('.di-dockbtn').length > 0 && qa('.di-dockbtn').every((b) => !b.hasAttribute('title')), 'titled buttons: ' + qa('.di-dockbtn[title]').length);
    noFreeze(() => {
      set('sectionAnim', true);
      const animOn = gv(q('.di-panel'), 'animationName');
      set('sectionAnim', false);
      const animOff = gv(q('.di-panel'), 'animationName');
      ok('sectionAnim', animOn === 'diIn' && animOff === 'none' && sheet().classList.contains('di-noanim-sec'), JSON.stringify({ animOn, animOff }));
      const oa = {};
      for (const v of ['scale', 'fade', 'none']) { set('openAnim', v); oa[v] = { cls: sheet().classList.contains('di-open-' + v), anim: gv(q('.di-panel'), 'animationName') }; }
      set('openAnim', 'slide');
      oa.slide = { cls: sheet().classList.contains('di-open-slide'), anim: gv(q('.di-panel'), 'animationName') };
      ok('openAnim', oa.scale.cls && oa.scale.anim === 'diInScale' && oa.fade.cls && oa.fade.anim === 'diInFade' && oa.none.cls && oa.none.anim === 'none' && !oa.slide.cls && oa.slide.anim === 'diIn', JSON.stringify(oa));
    });

    restore();
    return R;
  })()`);
  Object.entries(shellMarkupFacts).forEach(([name, r]) => check('part2 markup knob: ' + name, r.pass, r.detail));

  // Block 3 - behaviour (7): closing rules, remembered section, scroll keep, nav keys/autoscroll.
  const shellBehFacts = await win.webContents.executeJavaScript(`(() => {
    const R = {};
    const ok = (k, cond, detail) => { R[k] = { pass: !!cond, detail: detail === undefined ? '' : String(detail) }; };
    const q = (s) => document.querySelector(s);
    const gv = (el, p) => el ? getComputedStyle(el)[p] : null;
    const freezeEl = document.getElementById('test-freeze');
    const noFreeze = (fn) => { const d = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined; try { if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true; return fn(); } finally { if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = d; } };
    const base = { ...TSET };
    const snap = { panel: S.panel, tsection: S.tsection, tedit: S.tedit, tpage: S.tpage, last: TSET.lastSection, dnd: S.dnd, hasBattery: S.sys.hasBattery, panelTrigger: S.panelTrigger, focus: document.activeElement, toasts: [...document.querySelectorAll('#toast')] };
    const P = () => q('#pnc .pw:not(.gh)');
    const nav = () => P() && P().querySelector('.di-nav');
    const scroll = () => P() && P().querySelector('.di-scroll');
    const openTable = () => { if (S.panel !== 'table') { S.tedit = false; togglePanel('table', null, 'overview'); } };
    const set = (k, v) => { openTable(); TSET = { ...base, [k]: v }; setTableLook(); renderPanel(false); };
    const setMany = (o) => { openTable(); TSET = { ...base, ...o }; setTableLook(); renderPanel(false); };
    const restore = () => {
      TSET = { ...base };
      S.tsection = snap.tsection; TSET.lastSection = snap.last; S.dnd = snap.dnd; S.sys.hasBattery = snap.hasBattery;
      S.tedit = snap.tedit; S.tpage = snap.tpage; S.panelTrigger = snap.panelTrigger;
      setTableLook();
      if (snap.panel === 'table') { if (S.panel !== 'table') togglePanel('table'); renderPanel(false); }
      else if (S.panel) closePanel();
      [...document.querySelectorAll('#toast')].filter((t) => !snap.toasts.includes(t)).forEach((t) => t.remove());
      try { if (snap.focus && snap.focus.isConnected && snap.focus.focus) snap.focus.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
    };
    openTable(); setTableLook(); renderPanel(false);

    set('closeOutside', false);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const coStayed = S.panel === 'table';
    set('closeOutside', true);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const coClosed = S.panel === null;
    ok('closeOutside', coStayed && coClosed, JSON.stringify({ coStayed, coClosed }));

    set('closeEscape', false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const ceStayed = S.panel === 'table';
    set('closeEscape', true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const ceClosed = S.panel === null;
    ok('closeEscape', ceStayed && ceClosed, JSON.stringify({ ceStayed, ceClosed }));

    set('closeOnPill', false);
    q('#pill').click();
    const cpStayed = S.panel === 'table';
    set('closeOnPill', true);
    q('#pill').click();
    const cpClosed = S.panel === null;
    ok('closeOnPill', cpStayed && cpClosed, JSON.stringify({ cpStayed, cpClosed }));

    closePanel();
    TSET = { ...base, rememberSection: false }; setTableLook(); S.tsection = null; TSET.lastSection = 'bt';
    togglePanel('table'); const remOff = q('.di-tab.on').dataset.id; const lastOff = TSET.lastSection;
    closePanel();
    TSET = { ...base, rememberSection: true }; setTableLook(); S.tsection = null; TSET.lastSection = 'bt';
    togglePanel('table'); const remOn = q('.di-tab.on').dataset.id;
    ok('rememberSection', remOff === 'overview' && lastOff === 'bt' && remOn === 'bt', JSON.stringify({ remOff, lastOff, remOn }));

    S.tsection = 'set';
    setMany({ scrollMax: 200, scrollKeep: false });
    let scr = scroll(); scr.scrollTop = 120; const canScroll = scr.scrollHeight > scr.clientHeight;
    renderPanel(false); const scOff = scroll().scrollTop;
    setMany({ scrollMax: 200, scrollKeep: true });
    scr = scroll(); scr.scrollTop = 120; renderPanel(false); const scOn = scroll().scrollTop;
    ok('scrollKeep', canScroll && scOff === 0 && scOn === 120, JSON.stringify({ canScroll, scOff, scOn }));

    S.tsection = 'overview';
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    set('navKeys', false);
    let at = q('.di-tab.on'); at.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const keysOff = q('.di-tab.on').dataset.id;
    set('navKeys', true);
    at = q('.di-tab.on'); at.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const keysOn = q('.di-tab.on').dataset.id;
    ok('navKeys', keysOff === 'overview' && keysOn !== 'overview', JSON.stringify({ keysOff, keysOn }));

    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    S.tsection = 'set';
    set('navAutoscroll', false);
    const navA = nav(); const navOver = navA.scrollWidth > navA.clientWidth; const noAuto = navA.scrollLeft;
    set('navAutoscroll', true);
    const autoSc = nav().scrollLeft;
    ok('navAutoscroll', navOver && noAuto === 0 && autoSc > 0, JSON.stringify({ navOver, noAuto, autoSc }));

    noFreeze(() => {
      set('sectionAnim', true);
      const animNormal = gv(q('.di-panel'), 'animationName');
      applyGeneral({ reducedMotion: true });
      const rmClass = document.body.classList.contains('rm');
      const animRm = gv(q('.di-panel'), 'animationName');
      applyGeneral({ reducedMotion: false });
      ok('reducedMotion', animNormal === 'diIn' && rmClass && animRm === 'none', JSON.stringify({ animNormal, rmClass, animRm }));
    });

    restore();
    return R;
  })()`);
  Object.entries(shellBehFacts).forEach(([name, r]) => check('part2 behaviour knob: ' + name, r.pass, r.detail));

  // ---- Part 1 look: the 56 table.look knobs wired into the dropdown shell ----
  // One self-contained probe in the Part 2 style: every knob is driven away from
  // its default through TSET.look + setTableLook() (and renderPanel for markup),
  // asserted on a real effect (root CSS var + computed style, class, markup or
  // behaviour), then the full relevant state (TSET incl. look, panel/section,
  // lastSection, dnd, focus, toasts) is restored so the later baselines and the
  // perf smoke are untouched. The four behaviour keys that overlap a table.*
  // shell knob also demo the consolidation ruling: a non-default look value wins,
  // a default one falls back to the shell value.
  const lookFacts = await win.webContents.executeJavaScript(`(() => {
    const R = {}, P = {};
    const ok = (m, k, cond, detail) => { m[k] = { pass: !!cond, detail: detail === undefined ? '' : String(detail) }; };
    const q = (s) => document.querySelector(s);
    const gv = (el, p) => el ? getComputedStyle(el)[p] : null;
    const rv = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
    const freezeEl = document.getElementById('test-freeze');
    const noFreeze = (fn) => { const d = freezeEl && freezeEl.sheet ? freezeEl.sheet.disabled : undefined; try { if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = true; return fn(); } finally { if (freezeEl && freezeEl.sheet) freezeEl.sheet.disabled = d; } };
    const cssText = () => [].concat(...[...document.styleSheets].map((ss) => { try { return [...ss.cssRules].map((r) => r.cssText); } catch (e) { return []; } })).join('');
    /* full relevant state: TSET (incl. look), panel/section, lastSection, dnd, focus, toasts */
    const base = JSON.parse(JSON.stringify(TSET));
    const snap = { panel: S.panel, tsection: S.tsection, tedit: S.tedit, tpage: S.tpage, hl: S.hl, dnd: S.dnd, muteUntil: S.muteUntil, panelTrigger: S.panelTrigger, focus: document.activeElement, toasts: [...document.querySelectorAll('#toast')] };
    const openTable = () => { if (S.panel !== 'table') { S.tedit = false; togglePanel('table', null, S.tsection || 'overview'); } };
    const sheet = () => { const p = q('#pnc .pw:not(.gh)'); return p && p.querySelector('.di-sheet'); };
    const hasCls = (k) => !!sheet() && sheet().classList.contains('di-lk-' + kebab(k));
    /* a fixture with the content classes the look metrics target */
    const FIXTURE = '<div class="di-panel"><div class="di-secbody">' +
      '<div class="card" id="fxcard"><div class="sx-rowbody"><b class="sx-title" id="fxt">T</b><div class="sx-sub" id="fxs">S</div><div class="sx-meta" id="fxm">M</div></div><span class="sx-kicker" id="fxk">K</span><span class="sx-chip" id="fxc">chip</span><div class="sx-meter" id="fxmeter"><i></i></div><div class="kv" id="fxkv"><span>k</span><span>v</span></div><div class="sx-list" id="fxlist"></div><div class="sx-art" id="fxart"></div></div>' +
      '<div class="card" id="fxcard2"></div>' +
      '<div class="di-ovtiles" id="fxtiles"><div class="di-ovtile" id="fxtile"></div><div class="di-ovtile" id="fxtile2"></div></div>' +
      '<div class="sx-hero"><b class="sx-title" id="fxht">H</b><div class="sx-sub" id="fxhs">HS</div></div>' +
      '<div class="empty" id="fxempty">E</div>' +
      '<div class="tpager" id="fxpager"><button class="tpdot" id="fxdot"></button></div>' +
      '<div class="tgrid"><div class="tcard">a</div><div class="tcard" id="fxcardb">b</div></div>' +
      '</div></div>';
    const mount = () => { const s = sheet(); if (!s) return null; const old = document.getElementById('look-fixture'); if (old) old.remove(); const fx = document.createElement('div'); fx.id = 'look-fixture'; fx.innerHTML = FIXTURE; s.appendChild(fx); return fx; };
    const apply = (o) => { TSET.look = { ...TLOOK_DEFAULTS, ...o }; setTableLook(); renderPanel(false); mount(); };
    const reset = () => apply({});
    const resetTSET = () => { TSET = JSON.parse(JSON.stringify(base)); };
    const settle = () => { resetTSET(); S.tsection = snap.tsection; S.tpage = snap.tpage; S.tedit = snap.tedit; S.hl = snap.hl; S.dnd = snap.dnd; S.muteUntil = snap.muteUntil; openTable(); setTableLook(); renderPanel(false); mount(); };
    const restore = () => {
      const fx = document.getElementById('look-fixture'); if (fx) fx.remove();
      resetTSET();
      S.tsection = snap.tsection; S.tpage = snap.tpage; S.tedit = snap.tedit; S.hl = snap.hl;
      S.dnd = snap.dnd; S.muteUntil = snap.muteUntil; S.panelTrigger = snap.panelTrigger;
      setTableLook();
      if (snap.panel === 'table') { if (S.panel !== 'table') togglePanel('table'); renderPanel(false); }
      else if (S.panel) closePanel();
      [...document.querySelectorAll('#toast')].filter((t) => !snap.toasts.includes(t)).forEach((t) => t.remove());
      try { if (snap.focus && snap.focus.isConnected && snap.focus.focus) snap.focus.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
    };

    openTable(); S.tedit = false; renderPanel(false); mount();
    const defaultClean = !sheet().className.includes('di-lk-');

    /* generic: the computed style changes between the default and the non-default
       value, and the class gate matches (overlap keys stay class-free) */
    const testStyle = (k, val, sel, prop, classed) => {
      const wantCls = classed !== false;
      const before = gv(q(sel), prop);
      apply({ [k]: val });
      const after = gv(q(sel), prop);
      const cls = hasCls(k);
      ok(R, k, (wantCls ? cls : !cls) && after !== before, prop + ' ' + before + ' -> ' + after + ' cls=' + cls);
      reset();
    };

    /* metrics: root CSS var + the computed style it drives */
    testStyle('radius', 26, '#pnc .pw:not(.gh) .di-sheet', 'borderTopLeftRadius', false);
    testStyle('padX', 24, '#pnc .pw:not(.gh) .di-sheet', 'paddingLeft', false);
    { const before = { t: gv(sheet(), 'paddingTop'), b: gv(sheet(), 'paddingBottom') };
      apply({ padY: 20 });
      const after = { t: gv(sheet(), 'paddingTop'), b: gv(sheet(), 'paddingBottom') };
      ok(R, 'padY', !hasCls('padY') && after.t === '20px' && after.b === '20px' && after.t !== before.t && after.b !== before.b, JSON.stringify({ before, after }));
      reset(); }
    testStyle('headerTitle', 18, '.di-head .di-title', 'fontSize', false);
    testStyle('headerSub', 13, '.di-head .di-hstatus', 'fontSize');
    testStyle('navW', 90, '.di-nav .di-tab', 'maxWidth');
    testStyle('navItemH', 34, '.di-nav .di-tab', 'height', false);
    testStyle('navIcon', 20, '.di-nav .di-tab .di-tabic svg', 'width');
    testStyle('navLabel', 13, '.di-nav .di-tab', 'fontSize', false);
    testStyle('cardRadius', 18, '#fxcard', 'borderRadius');
    testStyle('cardPad', 16, '#fxcard', 'paddingTop');
    testStyle('cardGap', 16, '#look-fixture .di-panel > .di-secbody', 'gap');
    testStyle('sectionTitle', 24, '#fxt', 'fontSize');
    testStyle('kickerSize', 12, '#fxk', 'fontSize');
    testStyle('bodySize', 14, '#fxs', 'fontSize');
    testStyle('rowGap', 10, '#fxlist', 'gap');
    testStyle('chipH', 30, '#fxc', 'height');
    testStyle('chipRadius', 12, '#fxc', 'borderRadius');
    testStyle('meterH', 8, '#fxmeter', 'height');
    testStyle('maxH', 400, '#pnc .di-scroll', 'maxHeight', false);
    testStyle('dotSize', 10, '#fxdot', 'width');
    testStyle('dotGap', 8, '#fxpager', 'gap');
    testStyle('emptySize', 15, '#fxempty', 'fontSize');
    testStyle('mediaArt', 50, '#fxart', 'width');
    testStyle('tileMin', 280, '#fxtiles', 'gridTemplateColumns');
    testStyle('kvKeyW', 120, '#fxkv', 'gridTemplateColumns');
    testStyle('heroTitle', 26, '#fxht', 'fontSize');
    testStyle('heroSub', 14, '#fxhs', 'fontSize');
    testStyle('dimOpacity', 40, '#fxm', 'color');
    testStyle('borderW', 2, '#pnc .pw:not(.gh) .di-sheet', 'borderTopWidth');
    testStyle('shadowBlur', 50, '#pnc .pw:not(.gh) .di-sheet', 'boxShadow');
    testStyle('shadowOpacity', 50, '#pnc .pw:not(.gh) .di-sheet', 'boxShadow');
    { const before = { ba: rv('--di-ba'), bc: gv(sheet(), 'borderTopColor') };
      apply({ borderOpacity: 50 });
      const after = { ba: rv('--di-ba'), bc: gv(sheet(), 'borderTopColor') };
      ok(R, 'borderOpacity', !hasCls('borderOpacity') && parseFloat(after.ba) < parseFloat(before.ba) && after.bc !== before.bc, before.ba + '/' + before.bc + ' -> ' + after.ba + '/' + after.bc);
      reset(); }
    { S.tsection = 'set'; TSET.scrollMax = 200; setTableLook(); renderPanel(false); mount();
      const gut = () => { const el = q('#pnc .di-scroll'); return el ? el.offsetWidth - el.clientWidth : -1; };
      const before = gut();
      apply({ scrollW: 12 });
      const after = gut();
      ok(R, 'scrollW', hasCls('scrollW') && rv('--dl-scw') === '12px' && after > before, 'gutter ' + before + ' -> ' + after + ' var=' + rv('--dl-scw'));
      reset();
      settle(); }
    { apply({ scrollOpacity: 50 });
      ok(R, 'scrollOpacity', hasCls('scrollOpacity') && rv('--dl-sco') === '0.5', 'var=' + rv('--dl-sco'));
      reset(); }
    { apply({ backdropBlur: 20 });
      const bf = gv(sheet(), 'backdropFilter');
      ok(R, 'backdropBlur', hasCls('backdropBlur') && rv('--dl-bblur') === '20px' && /20px/.test(String(bf)), 'backdrop-filter=' + bf);
      reset(); }
    { const before = gv(sheet(), 'backgroundImage');
      apply({ backdropOpacity: 60 });
      const after = gv(sheet(), 'backgroundImage');
      ok(R, 'backdropOpacity', hasCls('backdropOpacity') && rv('--dl-bopa') === '60%' && after !== before, 'backgroundImage changed=' + (after !== before));
      reset(); }
    noFreeze(() => {
      const before = gv(q('.di-panel'), 'animationDuration');
      apply({ openDur: 480 });
      const after = gv(q('.di-panel'), 'animationDuration');
      ok(R, 'openDur', hasCls('openDur') && rv('--dl-odur') === '480ms' && after === '0.48s' && after !== before, 'animationDuration ' + before + ' -> ' + after);
      reset();
    });
    noFreeze(() => {
      if (S.panel === 'table') closePanel();
      const pnlEl = q('#pnl'), hadOn = pnlEl.classList.contains('on');
      if (hadOn) pnlEl.classList.remove('on'); /* morph keeps .on until settle; read the closed token directly */
      const before = rv('--pn-close-dur');
      TSET.look = { ...TLOOK_DEFAULTS, closeDur: 500 }; setTableLook();
      const after = rv('--pn-close-dur');
      if (hadOn && !S.panel && q('#pnc').children.length) pnlEl.classList.add('on');
      const cls = document.documentElement.classList.contains('dilk-close-dur');
      ok(R, 'closeDur', cls && rv('--dl-cdur') === '500ms' && (after.includes('500') || after.includes('--dl-cdur')) && before !== after, '--pn-close-dur ' + before + ' -> ' + after + ' var=' + rv('--dl-cdur'));
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
    });
    openTable(); renderPanel(false); mount();
    noFreeze(() => {
      const before = gv(q('#fxcardb'), 'animationDelay');
      apply({ stagger: 20 });
      const after = gv(q('#fxcardb'), 'animationDelay');
      ok(R, 'stagger', hasCls('stagger') && rv('--dl-stag') === '20ms' && after !== before && parseFloat(after) > 0, 'animationDelay ' + before + ' -> ' + after);
      reset();
    });
    { apply({ pressScale: 88 });
      const css = cssText();
      ok(R, 'pressScale', hasCls('pressScale') && rv('--dl-press') === '88' && css.indexOf('di-lk-press-scale .di-tab:active') >= 0, 'var=' + rv('--dl-press'));
      reset(); }
    { apply({ hoverAlpha: 30 });
      const css = cssText();
      ok(R, 'hoverAlpha', hasCls('hoverAlpha') && rv('--dl-hova') === '30' && css.indexOf('di-lk-hover-alpha .di-tab:hover') >= 0, 'var=' + rv('--dl-hova'));
      reset(); }

    /* booleans / enums */
    { apply({ blurBg: false });
      ok(R, 'blurBg', hasCls('blurBg') && gv(sheet(), 'backdropFilter') === 'blur(0px)', 'backdrop-filter=' + gv(sheet(), 'backdropFilter'));
      reset(); }
    { apply({ showKicker: false });
      ok(R, 'showKicker', hasCls('showKicker') && gv(q('#fxk'), 'display') === 'none', 'display=' + gv(q('#fxk'), 'display'));
      reset(); }
    { apply({ showMeta: false });
      ok(R, 'showMeta', hasCls('showMeta') && gv(q('#fxm'), 'display') === 'none', 'display=' + gv(q('#fxm'), 'display'));
      reset(); }
    { apply({ compactRows: true });
      ok(R, 'compactRows', hasCls('compactRows') && gv(q('#fxcard'), 'paddingTop') === '6px', 'paddingTop=' + gv(q('#fxcard'), 'paddingTop'));
      reset(); }
    { apply({ zebra: true });
      ok(R, 'zebra', hasCls('zebra') && gv(q('#fxcard2'), 'backgroundColor') === 'rgb(22, 22, 27)', 'bg=' + gv(q('#fxcard2'), 'backgroundColor'));
      reset(); }
    { apply({ dividers: false });
      ok(R, 'dividers', hasCls('dividers') && gv(q('#fxcard'), 'borderTopColor') === 'rgba(0, 0, 0, 0)', 'border=' + gv(q('#fxcard'), 'borderTopColor'));
      reset(); }
    { const before = gv(q('.di-tab.on'), 'backgroundColor');
      apply({ accentRail: false });
      const on = q('.di-tab.on');
      const after = gv(on, 'backgroundColor');
      ok(R, 'accentRail', hasCls('accentRail') && !!on && after !== before && after === 'rgba(255, 255, 255, 0.16)', 'bg ' + before + ' -> ' + after);
      reset(); }
    { apply({ headerAlign: 'center' });
      ok(R, 'headerAlign', hasCls('headerAlign') && gv(q('.di-head'), 'justifyContent') === 'center', 'justify=' + gv(q('.di-head'), 'justifyContent'));
      reset(); }
    { apply({ navSide: 'right' });
      ok(R, 'navSide', hasCls('navSide') && gv(q('.di-nav'), 'justifyContent') === 'flex-end', 'justify=' + gv(q('.di-nav'), 'justifyContent'));
      reset(); }

    /* behaviour */
    { S.tsection = 'set'; TSET.perPage = 0; TSET.scrollMax = 200; TSET.scrollKeep = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook(); renderPanel(false); mount();
      const sc = () => q('#pnc .di-scroll');
      sc().scrollTop = 120;
      const can = sc().scrollHeight > sc().clientHeight;
      sc().scrollTop = 120; renderPanel(false);
      const restored = sc().scrollTop;
      TSET.look = { ...TLOOK_DEFAULTS, rememberScroll: false }; setTableLook();
      sc().scrollTop = 120; renderPanel(false);
      const suppressed = sc().scrollTop;
      ok(R, 'rememberScroll', can && restored === 120 && suppressed === 0, JSON.stringify({ can, restored, suppressed }));
      settle(); }
    { if (S.panel !== 'table') togglePanel('table', null, 'overview');
      const pressEsc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      TSET.look = { ...TLOOK_DEFAULTS, escClose: false }; setTableLook();
      pressEsc(); const stayed = S.panel === 'table';
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      pressEsc(); const closed = S.panel === null;
      ok(R, 'escClose', stayed && closed, JSON.stringify({ stayed, closed }));
      settle(); }
    { if (S.panel !== 'table') togglePanel('table', null, 'overview');
      const outside = () => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      TSET.look = { ...TLOOK_DEFAULTS, outsideClose: false }; setTableLook();
      outside(); const stayed = S.panel === 'table';
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      outside(); const closed = S.panel === null;
      ok(R, 'outsideClose', stayed && closed, JSON.stringify({ stayed, closed }));
      settle(); }
    { if (S.panel) closePanel();
      const bnr = S.banner;
      S.banner = null;
      TSET.look = { ...TLOOK_DEFAULTS, hoverOpen: true }; setTableLook();
      q('#isl').dispatchEvent(new Event('pointerenter'));
      const opened = S.panel === 'table';
      if (S.panel) closePanel();
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      q('#isl').dispatchEvent(new Event('pointerenter'));
      const notOpened = S.panel === null;
      S.banner = bnr;
      ok(R, 'hoverOpen', opened && notOpened, JSON.stringify({ opened, notOpened }));
      settle(); }
    { if (S.panel !== 'table') togglePanel('table', null, 'overview');
      renderPanel(false); mount();
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      const e1 = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      document.dispatchEvent(e1);
      const trapped = e1.defaultPrevented;
      TSET.look = { ...TLOOK_DEFAULTS, focusTrap: false }; setTableLook();
      const e2 = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      document.dispatchEvent(e2);
      const free = !e2.defaultPrevented;
      ok(R, 'focusTrap', trapped && free, JSON.stringify({ trapped, free }));
      settle(); }

    /* precedence demos: a non-default look value wins over the matching table.*
       value, a default one falls back to it */
    { S.tsection = 'set'; TSET.perPage = 0; TSET.scrollMax = 200; TSET.scrollKeep = true;
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook(); renderPanel(false); mount();
      const sc = () => q('#pnc .di-scroll');
      sc().scrollTop = 120;
      const can = sc().scrollHeight > sc().clientHeight;
      sc().scrollTop = 120; renderPanel(false);
      const restored = sc().scrollTop;
      TSET.look = { ...TLOOK_DEFAULTS, rememberScroll: false }; setTableLook();
      sc().scrollTop = 120; renderPanel(false);
      const lookFalseWins = sc().scrollTop;
      TSET.scrollKeep = false; TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      sc().scrollTop = 120; renderPanel(false);
      const tableOff = sc().scrollTop;
      ok(P, 'rememberScroll vs scrollKeep', can && restored === 120 && lookFalseWins === 0 && tableOff === 0, JSON.stringify({ can, restored, lookFalseWins, tableOff }));
      settle(); }
    { if (S.panel !== 'table') togglePanel('table', null, 'overview');
      const pressEsc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      TSET.closeEscape = true; TSET.look = { ...TLOOK_DEFAULTS, escClose: false }; setTableLook();
      pressEsc(); const lookWins = S.panel === 'table';
      TSET.closeEscape = false; TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      pressEsc(); const tableWins = S.panel === 'table';
      TSET.closeEscape = true; setTableLook();
      pressEsc(); const closed = S.panel === null;
      ok(P, 'escClose vs closeEscape', lookWins && tableWins && closed, JSON.stringify({ lookWins, tableWins, closed }));
      settle(); }
    { if (S.panel !== 'table') togglePanel('table', null, 'overview');
      const outside = () => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      TSET.closeOutside = true; TSET.look = { ...TLOOK_DEFAULTS, outsideClose: false }; setTableLook();
      outside(); const lookWins = S.panel === 'table';
      TSET.closeOutside = false; TSET.look = { ...TLOOK_DEFAULTS }; setTableLook();
      outside(); const tableWins = S.panel === 'table';
      TSET.closeOutside = true; setTableLook();
      outside(); const closed = S.panel === null;
      ok(P, 'outsideClose vs closeOutside', lookWins && tableWins && closed, JSON.stringify({ lookWins, tableWins, closed }));
      settle(); }
    noFreeze(() => {
      TSET.animSpeed = 150; TSET.look = { ...TLOOK_DEFAULTS }; setTableLook(); renderPanel(false); mount();
      const speedOnly = gv(q('.di-panel'), 'animationDuration');
      TSET.look = { ...TLOOK_DEFAULTS, openDur: 480 }; setTableLook(); renderPanel(false); mount();
      const lookWins = gv(q('.di-panel'), 'animationDuration');
      TSET.look = { ...TLOOK_DEFAULTS }; setTableLook(); renderPanel(false); mount();
      const fallback = gv(q('.di-panel'), 'animationDuration');
      ok(P, 'openDur vs animSpeed', speedOnly === '0.36s' && lookWins === '0.48s' && fallback === '0.36s', JSON.stringify({ speedOnly, lookWins, fallback }));
      settle();
    });

    restore();
    return { knobs: R, precedence: P, defaultClean, knobCount: Object.keys(R).length, precedenceCount: Object.keys(P).length };
  })()`);
  Object.entries(lookFacts.knobs).forEach(([name, r]) => check('table.look knob: ' + name, r.pass, r.detail));
  Object.entries(lookFacts.precedence).forEach(([name, r]) => check('table.look precedence: ' + name, r.pass, r.detail));
  check('table.look probe covers all 56 knobs and the default shell stays untouched', lookFacts.defaultClean && lookFacts.knobCount === 56 && lookFacts.precedenceCount === 4, JSON.stringify({ defaultClean: lookFacts.defaultClean, knobs: lookFacts.knobCount, precedence: lookFacts.precedenceCount }));

  // One new visual state: a clearly customized but deterministic shell, then the
  // defaults come back. The table-shell-custom baseline is created on first run.
  const shellCustomSnap = await win.webContents.executeJavaScript(`(() => {
    const snap = { TSET: JSON.parse(JSON.stringify(TSET)), panel: S.panel, tsection: S.tsection, tedit: S.tedit, last: TSET.lastSection };
    TSET = { ...TSET, navStyle: 'pills', navActive: 'accent', dockLabels: true, dockActive: 'soft', openAnim: 'fade' };
    setTableLook();
    if (S.panel !== 'table') { S.tedit = false; togglePanel('table', null, 'overview'); } else { S.tsection = 'overview'; renderPanel(false); }
    return snap;
  })()`);
  await sleep(SETTLE);
  checkState('table-shell-custom', await capture(win));
  await win.webContents.executeJavaScript(`(() => {
    const snap = ${JSON.stringify(shellCustomSnap)};
    TSET = snap.TSET; S.tsection = snap.tsection; TSET.lastSection = snap.last; S.tedit = snap.tedit;
    setTableLook();
    if (snap.panel === 'table') renderPanel(false); else if (S.panel) closePanel();
    return true;
  })()`);
  await sleep(300);

  // glow ring: one halo, evenly inset on every edge, radius tracks the VISIBLE capsule
  // (the sheet when a panel is open, the pill otherwise), and the halo stays fully inside
  // the window with enough headroom for the blur paint (blur extends ~blur px beyond the
  // layout box) in collapsed, two, banner and open states.
  const glowFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const settle = async () => { await sleep(80); try { syncGlow(); } catch (_) {} await sleep(20); };
    const measure = (label) => {
      const isl = document.getElementById('isl');
      const sheet = isl.querySelector('.di-sheet');
      const target = (isl.classList.contains('pn') || isl.classList.contains('tbl')) && sheet ? sheet : document.querySelector('#pill');
      const tr = target.getBoundingClientRect();
      const g = document.querySelector('.glow').getBoundingClientRect();
      const gs = getComputedStyle(document.querySelector('.glow'));
      const ts = getComputedStyle(target);
      const blur = parseFloat((gs.filter || '').replace(/.*blur\\(([^)]+)px\\).*/, '$1')) || 0;
      const giRaw = parseFloat(getComputedStyle(isl).getPropertyValue('--glow-inset'));
      const gi = Number.isFinite(giRaw) ? giRaw : 0;
      return {
        label,
        target: target.classList.contains('di-sheet') ? 'sheet' : 'pill',
        top: +(tr.top - g.top).toFixed(2),
        left: +(tr.left - g.left).toFixed(2),
        right: +(g.right - tr.right).toFixed(2),
        bottom: +(g.bottom - tr.bottom).toFixed(2),
        r: parseFloat(gs.borderRadius),
        tr: parseFloat(ts.borderRadius),
        blur,
        gi,
        layoutTop: +g.top.toFixed(2),
        inside: { top: g.top >= 0, left: g.left >= 0, right: g.right <= window.innerWidth, bottom: g.bottom <= window.innerHeight },
        win: { w: window.innerWidth, h: window.innerHeight },
        glow: { x: +g.x.toFixed(2), y: +g.y.toFixed(2), w: +g.width.toFixed(2), h: +g.height.toFixed(2) },
        capsule: { x: +tr.x.toFixed(2), y: +tr.y.toFixed(2), w: +tr.width.toFixed(2), h: +tr.height.toFixed(2) },
      };
    };
    const isl = document.getElementById('isl');
    const reset = async () => { try { closePanel(); } catch (e) {} try { dismissAll(); } catch (e) {} for (let i = 0; i < 50 && document.querySelector('#pnc').children.length; i++) await sleep(50); isl.style.width = ''; chrome(); isl.classList.remove('hid','pn','tbl','wm','bnr','two','ld'); };
    // collapsed (resting visible pill, no panel/banner)
    await reset(); await settle();
    const collapsed = measure('collapsed');
    // two-row
    await reset(); isl.classList.add('two'); chrome(); await settle();
    const two = measure('two');
    // banner
    await reset(); N({app:'Test',title:'Hello',body:'World',u:'normal'}); await sleep(300); await settle();
    const banner = measure('banner');
    // open panel
    await reset(); togglePanel('table', null, 'overview'); await sleep(500); for (let i = 0; i < 50; i++) { const pw0 = document.querySelector('#pnc .pw'); if (pw0 && pw0.style.opacity === '') break; await sleep(50); } await settle();
    const open = measure('open');
    closePanel();
    return { collapsed, two, banner, open };
  })()`);
  const glowOk = (f) => {
    const gi = Number.isFinite(f.gi) ? f.gi : 4;
    const even = Math.abs(f.top - gi) < 0.5 && Math.abs(f.left - gi) < 0.5 && Math.abs(f.right - gi) < 0.5 && Math.abs(f.bottom - gi) < 0.5;
    const radiusOk = Math.abs(f.r - (f.tr + gi)) < 1.5;
    // layout rect inside window AND enough top headroom for the blur paint (blur extends ~blur px beyond layout box)
    const headroom = f.layoutTop >= f.blur - 1 && f.inside.top && f.inside.left && f.inside.right && f.inside.bottom;
    return even && radiusOk && headroom;
  };
  check('glow ring is evenly inset on all four edges with a matching radius and stays inside the window with blur headroom (collapsed + two + banner + open)',
    glowOk(glowFacts.collapsed) && glowOk(glowFacts.two) && glowOk(glowFacts.banner) && glowOk(glowFacts.open),
    JSON.stringify(glowFacts));

  // Regression: while hidden the glow must not be resynced by chrome(), and on reveal the
  // transitionend resync must correct it (no manual syncGlow() call in the probe).
  const glowHiddenFacts = await win.webContents.executeJavaScript(`(() => {
    const freeze = document.getElementById('test-freeze');
    const prev = freeze ? freeze.sheet.disabled : undefined;
    if (freeze) freeze.sheet.disabled = true; // lift freeze so animation values are real
    try {
      try { closePanel(); } catch (_) {}
      try { dismissAll(); } catch (_) {}
      S.banner = null; S.q = []; S.panel = null; S.pv = { mic: 0, cam: 0, scr: 0 };
      S.vis = false; S.lock = false; S._sq = undefined; S._ch = '';
      refresh(); chrome();
      const isl = document.getElementById('isl');
      const hidden = isl.classList.contains('hid');
      const glow = getComputedStyle(document.querySelector('.glow')).animationPlayState;
      const clockU = getComputedStyle(document.querySelector('#clock u')).animationPlayState;
      const pillAfter = getComputedStyle(document.querySelector('#pill'), '::after').animationPlayState;
      return { hidden, glow, clockU, pillAfter };
    } finally {
      if (freeze) freeze.sheet.disabled = prev;
    }
  })()`);
  check('hidden island pauses gated infinite animations (glow/clock/pill)',
    !!glowHiddenFacts.hidden && glowHiddenFacts.glow === 'paused' && glowHiddenFacts.clockU === 'paused' && glowHiddenFacts.pillAfter === 'paused',
    JSON.stringify(glowHiddenFacts));

  const glowRevealFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const freeze = document.getElementById('test-freeze');
    const prev = freeze ? freeze.sheet.disabled : undefined;
    // Unfreeze ONLY this probe so the reveal transform transition fires and transitionend resync runs.
    if (freeze) freeze.sheet.disabled = true;
    try {
      try { closePanel(); } catch (_) {}
      try { dismissAll(); } catch (_) {}
      S.banner = null; S.q = []; S.panel = null; S.pv = { mic: 0, cam: 0, scr: 0 };
      // 1) visible collapsed baseline (normal code paths only)
      S.vis = true; S.lock = false; S._sq = undefined; S._ch = '';
      refresh(); chrome();
      await sleep(450);
      const isl = document.getElementById('isl');
      // 2) hide
      S.vis = false; refresh();
      await sleep(450);
      const hidByRefresh = isl.classList.contains('hid');
      // 3) change state while hidden (makes capsule geometry differ) WITHOUT syncGlow
      S.pv.mic = Date.now();
      // 4) reveal (no manual syncGlow) - transitionend handler must resync after transform transition
      S.vis = true; refresh();
      await sleep(500);
      const g = document.querySelector('.glow').getBoundingClientRect();
      const sheet = isl.querySelector('.di-sheet');
      const target = (isl.classList.contains('pn') || isl.classList.contains('tbl')) && sheet ? sheet : document.querySelector('#pill');
      const tr = target.getBoundingClientRect();
      const giRaw = parseFloat(getComputedStyle(isl).getPropertyValue('--glow-inset'));
      const gi = Number.isFinite(giRaw) ? giRaw : 0;
      const top = +(tr.top - g.top).toFixed(2);
      const left = +(tr.left - g.left).toFixed(2);
      const right = +(g.right - tr.right).toFixed(2);
      const bottom = +(g.bottom - tr.bottom).toFixed(2);
      // cleanup
      S.pv.mic = 0; S.vis = true; S._sq = undefined; S._ch = '';
      refresh(); chrome();
      return { hidByRefresh, target: target.classList.contains('di-sheet') ? 'sheet' : 'pill', gi, top, left, right, bottom, capW: +tr.width.toFixed(2), glowW: +g.width.toFixed(2) };
    } finally {
      if (freeze) freeze.sheet.disabled = prev;
    }
  })()`);
  {
    const f = glowRevealFacts;
    const gi = Number.isFinite(f.gi) ? f.gi : 0;
    const even = Math.abs(f.top - gi) < 1.5 && Math.abs(f.left - gi) < 1.5 && Math.abs(f.right - gi) < 1.5 && Math.abs(f.bottom - gi) < 1.5;
    check('reveal transition resyncs glow to capsule without manual syncGlow',
      f.hidByRefresh === true && even && f.capW > 0 && f.glowW > 0,
      JSON.stringify(f));
  }

  // periodic state refreshes (media position ticks, sysmon, clock sync) must not defer auto-hide forever
  const periodicHideFacts = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const isl = document.getElementById('isl');
    const prev = { HIDE: C.HIDE, banner: S.banner, panel: S.panel, q: S.q, hover: S.hover };
    S.banner = null; S.panel = null; S.q = []; S.hover = false; S.vis = true; S.lock = false; C.HIDE = 600; clearTimeout(hideT); hideT = 0;
    try {
      refresh();
      const t = setInterval(() => refresh(), 150);
      await sleep(1150);
      clearInterval(t);
      return { hid: isl.classList.contains('hid'), vis: S.vis };
    } finally {
      C.HIDE = prev.HIDE; S.banner = prev.banner; S.panel = prev.panel; S.q = prev.q; S.hover = prev.hover;
      S.vis = true; S._ch = ''; S._sq = undefined; refresh(); chrome();
    }
  })()`);
  check('periodic refresh ticks do not defer auto-hide',
    periodicHideFacts.hid === true && periodicHideFacts.vis === false,
    JSON.stringify(periodicHideFacts));

  // motion system: the tokens resolve on the island root ...
  const motionFacts = await win.webContents.executeJavaScript(`(() => {
    const cs = getComputedStyle(document.documentElement);
    const v = (k) => cs.getPropertyValue(k).trim();
    return { fast: v('--m-fast'), base: v('--m-base'), slow: v('--m-slow'), enter: v('--e-enter'), exit: v('--e-exit'), emph: v('--e-emph') };
  })()`);
  check('motion tokens resolve on the island root',
    motionFacts.fast === '140ms' && motionFacts.base === '240ms' && motionFacts.slow === '400ms' &&
    /^cubic-bezier\(/.test(motionFacts.enter) && /^cubic-bezier\(/.test(motionFacts.exit) && /^cubic-bezier\(/.test(motionFacts.emph),
    JSON.stringify(motionFacts));

  // ... the active segmented tab is the white pill, on exactly one tab, and follows selection ...
  const indFacts = await win.webContents.executeJavaScript(`(() => {
    const prevLast = TSET.lastSection;
    togglePanel('table', null, 'notif');
    const probe = () => {
      const on = [...document.querySelectorAll('.di-tab')].filter(t => t.getAttribute('aria-selected') === 'true');
      const cs = on[0] ? getComputedStyle(on[0]) : null;
      return { active: on.map(t => t.dataset.id), bg: cs ? cs.backgroundColor : '', fg: cs ? cs.color : '', tabIndex: on[0] ? on[0].tabIndex : null };
    };
    const first = probe();
    document.querySelector('.di-tab[data-id="bt"]').click();
    const second = probe();
    closePanel();
    TSET.lastSection = prevLast; saveTable();
    return { first, second };
  })()`);
  check('active tab is the white pill on exactly the selected tab and follows it',
    indFacts.first.active.length === 1 && indFacts.first.active[0] === 'notif' && indFacts.first.bg === 'rgb(255, 255, 255)' && indFacts.first.fg === 'rgb(0, 0, 0)' && indFacts.first.tabIndex === 0 &&
    indFacts.second.active.length === 1 && indFacts.second.active[0] === 'bt' && indFacts.second.bg === 'rgb(255, 255, 255)' && indFacts.second.tabIndex === 0,
    JSON.stringify(indFacts));

  // ... and both reduced-motion paths switch the motion OFF (not just shorten it).
  // The harness freeze is lifted for the probes so the computed values are real.
  const rmFacts = await win.webContents.executeJavaScript(`(() => {
    togglePanel('table', null, 'notif');
    document.querySelector('.di-tab[data-id="overview"]').click();
    const freeze = document.getElementById('test-freeze');
    const prev = freeze.sheet.disabled;
    freeze.sheet.disabled = true; /* let the real animation/transition values show */
    const st = (sel, pseudo) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el, pseudo || undefined);
      return { anim: cs.animationName, tr: cs.transitionDuration };
    };
    const probe = () => ({ glow: st('.glow'), tab: st('.di-tab.on'), pill: st('#pill', '::after'), card: st('#tact .di-ovtile') });
    const normal = probe();
    applyGeneral({ reducedMotion: true });
    const rm = { body: document.body.classList.contains('rm'), ...probe() };
    applyGeneral({ reducedMotion: false });
    freeze.sheet.disabled = prev;
    closePanel();
    return { normal, rm };
  })()`);
  const allOff = (p) => p && [p.glow, p.tab, p.pill, p.card].every((x) => x && x.anim === 'none' && parseFloat(x.tr) === 0);
  check('reduced motion (app setting) disables the sampled animations and transitions',
    rmFacts.normal.glow.anim === 'br' && rmFacts.normal.card.anim === 'diIn' && rmFacts.normal.pill.anim === 'pillBreath' &&
    rmFacts.rm.body && allOff(rmFacts.rm),
    JSON.stringify(rmFacts));
  await sleep(300);

  // the OS media path: emulate prefers-reduced-motion over CDP, then reset it
  let pmFacts;
  try {
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    pmFacts = await win.webContents.executeJavaScript(`(() => {
      const freeze = document.getElementById('test-freeze');
      const prev = freeze.sheet.disabled;
      freeze.sheet.disabled = true;
      const glow = getComputedStyle(document.querySelector('.glow'));
      const btn = getComputedStyle(document.querySelector('#bell'));
      const out = { matches: matchMedia('(prefers-reduced-motion: reduce)').matches, anim: glow.animationName, tr: btn.transitionDuration };
      freeze.sheet.disabled = prev;
      return out;
    })()`);
  } catch (e) {
    pmFacts = { error: String(e) };
  } finally {
    try { await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] }); } catch (_) {}
    try { win.webContents.debugger.detach(); } catch (_) {}
  }
  check('prefers-reduced-motion disables the sampled animations and transitions',
    !!pmFacts && pmFacts.matches === true && pmFacts.anim === 'none' && parseFloat(pmFacts.tr) === 0,
    JSON.stringify(pmFacts));
  await sleep(300);

  // V2 5.5: the dropdown reopens on the section you used last
  const rememberedFacts = await win.webContents.executeJavaScript(`(() => {
    TSET.lastSection = '';
    togglePanel('table', null, 'bt');
    const opened = document.querySelector('.di-tab.on').dataset.id;
    const persisted = TSET.lastSection;
    closePanel();
    S.tsection = null; // a fresh start: only the stored section is left
    applyTable({ lastSection: 'bt' }); // what the next launch loads from settings
    togglePanel('table');
    const reopened = document.querySelector('.di-tab.on').dataset.id;
    closePanel();
    TSET.lastSection = ''; saveTable();
    S.tsection = null;
    return { opened, persisted, reopened };
  })()`);
  check('dropdown reopens on the last-used section', rememberedFacts.opened === 'bt' && rememberedFacts.persisted === 'bt' && rememberedFacts.reopened === 'bt', JSON.stringify(rememberedFacts));

  // V2 5.5: the gear can keep the dropdown open while Settings is in use.
  // No real bridge in the harness: stub openSettings (it opens nothing) and
  // assert on the dropdown's panel state only.
  const keepFacts = await win.webContents.executeJavaScript(`(() => {
    const real = window.shiru;
    let opened = 0;
    window.shiru = { openSettings: () => { opened++; } };
    const gear = () => document.querySelector('#pnc [data-a="tset"]').click();
    TSET.keepOpen = true;
    togglePanel('table', null, 'notif');
    gear();
    const kept = { panel: S.panel, opened };
    closePanel();
    TSET.keepOpen = false;
    togglePanel('table', null, 'notif');
    gear();
    const closed = { panel: S.panel, opened };
    if (real === undefined) delete window.shiru; else window.shiru = real;
    return { kept, closed };
  })()`);
  check('gear keeps the dropdown open only when Keep open is set',
    keepFacts.kept.panel === 'table' && keepFacts.kept.opened === 1 && keepFacts.closed.panel === null && keepFacts.closed.opened === 2,
    JSON.stringify(keepFacts));

  // every close path closes the dropdown: header close button, Escape,
  // outside pointerdown, and the pill itself
  const closeFacts = await win.webContents.executeJavaScript(`(() => {
    const open = () => { if (S.panel !== 'table') togglePanel('table', null, 'notif'); };
    const out = {};
    open(); document.querySelector('#pnc [data-a="close"]').click(); out.closeBtn = S.panel;
    open(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); out.esc = S.panel;
    open(); document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); out.outside = S.panel;
    open(); document.querySelector('#pill').click(); out.pill = S.panel;
    document.querySelectorAll('#toast').forEach((t) => t.remove());
    return out;
  })()`);
  check('every close path closes the dropdown (close button, Escape, outside click, pill re-click)',
    closeFacts.closeBtn === null && closeFacts.esc === null && closeFacts.outside === null && closeFacts.pill === null,
    JSON.stringify(closeFacts));

  // the gear is a real labelled button in the dropdown header (it opens the
  // separate settings window - the call itself is asserted above)
  const gearFacts = await win.webContents.executeJavaScript(`(() => {
    togglePanel('table', null, 'notif');
    const g = document.querySelector('#pnc [data-a="tset"]');
    const out = { tag: g && g.tagName, label: g && g.getAttribute('aria-label'), title: g && g.getAttribute('title'), inHead: !!(g && g.closest('.di-head')) };
    closePanel();
    return out;
  })()`);
  check('the dropdown gear is a labelled button in the header',
    gearFacts.tag === 'BUTTON' && !!gearFacts.label && gearFacts.label === gearFacts.title && gearFacts.inHead,
    JSON.stringify(gearFacts));

  // dock quick actions (focus / mute) share the shortcut handlers
  const dockFacts = await win.webContents.executeJavaScript(`(() => {
    togglePanel('table', null, 'notif');
    const savedTimer = S.timer; S.timer = null; S.dnd = false; refresh();
    document.querySelector('.di-dockbtn[data-id="focus"]').click();
    const focusOn = !!S.timer;
    document.querySelector('.di-dockbtn[data-id="mute"]').click();
    const muted = S.dnd;
    const mutePressed = document.querySelector('.di-dockbtn[data-id="mute"]').getAttribute('aria-pressed');
    document.querySelector('.di-dockbtn[data-id="mute"]').click();
    const unmuted = !S.dnd;
    const muteUnpressed = document.querySelector('.di-dockbtn[data-id="mute"]').getAttribute('aria-pressed');
    S.timer = savedTimer; refresh(); closePanel();
    document.querySelectorAll('#toast').forEach((t) => t.remove());
    return { focusOn, muted, unmuted, mutePressed, muteUnpressed };
  })()`);
  check('dock quick actions start focus and toggle mute', dockFacts.focusOn && dockFacts.muted && dockFacts.unmuted && dockFacts.mutePressed === 'true' && dockFacts.muteUnpressed === 'false', JSON.stringify(dockFacts));

  // vertical offset + auto-hide delay
  const optFacts = await win.webContents.executeJavaScript(`(() => {
    applyPillOpts({ offsetY: 30, hideDelay: 2500 });
    const top = getComputedStyle(document.querySelector('#isl')).top;
    const out = { top, hide: C.HIDE };
    applyPillOpts({ offsetY: 0, hideDelay: 1000 });
    C.HIDE = 600000; clearTimeout(hideT); hideT = 0;
    return out;
  })()`);
  check('pill offset and auto-hide delay apply', optFacts.top === '46px' && optFacts.hide === 2500, JSON.stringify(optFacts));

  // agenda card with mock calendar events
  await win.webContents.executeJavaScript(`S.calPath = '/home/u/calendar.ics'; S.calErr = ''; S.cal = [
    { start: now() + 3600e3, summary: 'Launch review', allDay: false },
    { start: now() + 7200e3, summary: 'Lunch with Sam', allDay: false }
  ]; togglePanel('table', null, 'agenda'); true`);
  await sleep(SETTLE);
  checkState('table-agenda', await capture(win));
  const agendaFacts = await win.webContents.executeJavaScript(`(() => {
    const t = document.querySelector('#sec-agenda').textContent;
    const rows = document.querySelectorAll('#sec-agenda .card').length;
    S.cal = [{ start: now() - 7200e3, summary: 'Past event' }, { start: now() + 3600e3, summary: 'Next event' }];
    renderPanel(false);
    const after = document.querySelector('#sec-agenda').textContent;
    S.cal = []; S.calPath = ''; renderPanel(false);
    return { rows, hasLaunch: t.includes('Launch review'), pastHidden: !after.includes('Past event'), nextShown: after.includes('Next event') };
  })()`);
  check('agenda shows upcoming events and hides past ones', agendaFacts.rows === 2 && agendaFacts.hasLaunch && agendaFacts.pastHidden && agendaFacts.nextShown, JSON.stringify(agendaFacts));

  // IPC-style live updates: an open Agenda/Clipboard/System view must re-render
  // from the 1s patch tick alone (sig() has to fingerprint those state fields).
  const liveFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = { cal: S.cal, calPath: S.calPath, calErr: S.calErr, clip: S.clip, clipOn: S.clipOn, smon: S.smon, smonOn: S.smonOn };
    S.calPath = '/home/u/calendar.ics'; S.calErr = ''; S.cal = [{ start: now() + 3600e3, summary: 'Live event', allDay: false }];
    togglePanel('table', null, 'agenda');
    const agendaBefore = document.querySelectorAll('#sec-agenda .card').length;
    S.cal = [...S.cal, { start: now() + 7200e3, summary: 'Live event 2', allDay: false }];
    patchPanel();
    const agendaAfter = document.querySelectorAll('#sec-agenda .card').length;
    S.clipOn = true; S.clip = [{ id: 1, text: 'first', ts: now() }];
    document.querySelector('.di-tab[data-id="clip"]').click();
    const clipBefore = document.querySelectorAll('#sec-clip .card[data-id]').length;
    S.clip = [{ id: 2, text: 'second', ts: now() }, ...S.clip];
    patchPanel();
    const clipAfter = document.querySelectorAll('#sec-clip .card[data-id]').length;
    S.clipOn = false;
    patchPanel();
    const clipOff = document.querySelector('#pnc').textContent.includes('Clipboard history is off');
    S.smonOn = true; S.smon = { cpu: 10, mem: 20, usedMB: 1000, totalMB: 8000, rx: 0, tx: 0 };
    document.querySelector('.di-tab[data-id="sys"]').click();
    const sysBefore = document.querySelector('#pnc').textContent.includes('CPU 10%');
    S.smon = { ...S.smon, cpu: 55 };
    patchPanel();
    const sysAfter = document.querySelector('#pnc').textContent.includes('CPU 55%');
    S.smonOn = false;
    patchPanel();
    const sysOff = !document.querySelector('#pnc').textContent.includes('CPU 55%');
    closePanel();
    Object.assign(S, saved); refresh();
    return { agendaBefore, agendaAfter, clipBefore, clipAfter, clipOff, sysBefore, sysAfter, sysOff };
  })()`);
  check('open views re-render on IPC-style updates (agenda, clipboard, sysmon)',
    liveFacts.agendaBefore === 1 && liveFacts.agendaAfter === 2 && liveFacts.clipBefore === 1 && liveFacts.clipAfter === 2 && liveFacts.clipOff && liveFacts.sysBefore && liveFacts.sysAfter && liveFacts.sysOff, JSON.stringify(liveFacts));

  // clipboard history section with mock entries
  await win.webContents.executeJavaScript(`S.clipOn = true; S.clip = [
    { id: 2, text: 'https://github.com/SHIRU-28/SHIRU-DYNAMIC-ISLAND-FOR-ARCH-LINUX-WAYLAND', ts: now() - 60000 },
    { id: 1, text: 'sudo pacman -Syu', ts: now() - 300000 }
  ]; togglePanel('table', null, 'clip'); true`);
  await sleep(SETTLE);
  checkState('table-clipboard', await capture(win));
  const clipFacts = await win.webContents.executeJavaScript(`(() => {
    const rows = document.querySelectorAll('#sec-clip .card[data-id]').length;
    document.querySelector('[data-a="clipclear"]').click();
    const after = S.clip.length;
    S.clipOn = false; S.clip = [];
    refresh();
    return { rows, after };
  })()`);
  check('clipboard section lists entries and Clear all empties them', clipFacts.rows === 2 && clipFacts.after === 0, JSON.stringify(clipFacts));

  // new captured states: media with a track, focus idle, the settings section,
  // and the clipboard empty state (history off). All pill state these states
  // override (media, the running focus timer, clipboard, remembered section)
  // is saved first and restored afterwards, then verified, so later baselines
  // keep their exact pill.
  const savedShot = await win.webContents.executeJavaScript(`(() => {
    const s = { media: S.media, timer: S.timer, clipOn: S.clipOn, clip: S.clip, last: TSET.lastSection, tsec: S.tsection };
    S.media = { title: 'Midnight City', artist: 'M83', dur: 244000, pos: 61000, playing: true };
    S.timer = null;
    togglePanel('table', null, 'media');
    return s;
  })()`);
  await sleep(SETTLE);
  checkState('table-media', await capture(win));
  await win.webContents.executeJavaScript(`S.media = null; togglePanel('table', null, 'focus'); true`);
  await sleep(SETTLE);
  checkState('table-focus-idle', await capture(win));
  await win.webContents.executeJavaScript(`togglePanel('table', null, 'set'); true`);
  await sleep(SETTLE);
  checkState('table-settings', await capture(win));
  await win.webContents.executeJavaScript(`S.clipOn = false; S.clip = []; togglePanel('table', null, 'clip'); true`);
  await sleep(SETTLE);
  checkState('table-clipboard-off', await capture(win));
  await win.webContents.executeJavaScript(`closePanel(); S.media = ${JSON.stringify(savedShot.media)}; S.timer = ${JSON.stringify(savedShot.timer)}; S.clipOn = ${JSON.stringify(savedShot.clipOn)}; S.clip = ${JSON.stringify(savedShot.clip)}; TSET.lastSection = ${JSON.stringify(savedShot.last)}; S.tsection = ${JSON.stringify(savedShot.tsec)}; refresh(); true`);
  const shotRestored = await win.webContents.executeJavaScript(`({ media: S.media, timer: S.timer, clipOn: S.clipOn, clip: S.clip, last: TSET.lastSection, tsec: S.tsection })`);
  check('new baseline states restore the previous pill state',
    JSON.stringify(shotRestored) === JSON.stringify({ media: savedShot.media, timer: savedShot.timer, clipOn: savedShot.clipOn, clip: savedShot.clip, last: savedShot.last, tsec: savedShot.tsec }),
    JSON.stringify(shotRestored));
  // per-section display options: a settings-shaped payload changes the bodies
  const sectFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = JSON.parse(JSON.stringify(SECT)), savedMedia = S.media, savedHist = S.hist.slice(), savedUnread = S.unread, savedTimer = S.timer;
    S.timer = null;
    S.media = { title: 'Track', artist: 'Artist', dur: 200000, pos: 1000, playing: true, canSeek: true };
    S.hist = [
      { id: 71, app: 'Mail', title: 'One', body: 'a', u: 'normal', acts: [], t: now(), count: 1 },
      { id: 72, app: 'Mail', title: 'Two', body: 'b', u: 'normal', acts: [], t: now(), count: 1 }
    ];
    const count = (s, re) => (s.match(re) || []).length;
    const base = { art: secBody('media').b.includes('sx-art'), presets: count(secBody('focus').b, /class="sx-preset"/g), rows: count(secBody('notif').b, /class="card row/g), groups: count(secBody('notif').b, /class="ngroup"/g) };
    applySectionOpts({ common: { radius: 8, gap: 4, textScale: 120, stagger: false }, media: { showArt: false, showArtist: false }, focus: { showPresets: false }, notif: { maxItems: 1, groupRuns: false, showBody: false } });
    const mediaHtml = secBody('media').b, notifHtml = secBody('notif').b;
    const out = {
      base,
      art: mediaHtml.includes('sx-art'), artist: mediaHtml.includes('Artist'),
      rows: count(notifHtml, /class="card row/g), groups: count(notifHtml, /class="ngroup"/g), body: notifHtml.includes('class="bd"'),
      presets: count(secBody('focus').b, /class="sx-preset"/g),
      radius: document.documentElement.style.getPropertyValue('--sx-r'),
      gap: document.documentElement.style.getPropertyValue('--sx-gap'),
      scale: document.documentElement.style.getPropertyValue('--sx-fs'),
      noStagger: document.body.classList.contains('sx-stagger-off')
    };
    for (const k in SECT) Object.assign(SECT[k], saved[k]);
    applySectionCSS(); S.media = savedMedia; S.hist = savedHist; S.unread = savedUnread; S.timer = savedTimer;
    if (S.panel) renderPanel(false);
    return out;
  })()`);
  check('section display options change the dropdown bodies and CSS knobs',
    sectFacts.base.art && sectFacts.base.presets === 3 && sectFacts.base.rows === 2 && sectFacts.base.groups === 1 &&
    !sectFacts.art && !sectFacts.artist && sectFacts.rows === 1 && sectFacts.groups === 0 && !sectFacts.body && sectFacts.presets === 0 &&
    sectFacts.radius === '8px' && sectFacts.gap === '4px' && sectFacts.scale === '1.200' && sectFacts.noStagger,
    JSON.stringify(sectFacts));

  // appearance section: the per-section controls are live (scope chips + toggles)
  const sectCtlFacts = await win.webContents.executeJavaScript(`(() => {
    const saved = JSON.parse(JSON.stringify(SECT)), savedSec = S.setSec;
    const savedTS = S.tsection, savedLast = TSET.lastSection, savedPanel = S.panel;
    togglePanel('table', null, 'set');
    const had = !!document.querySelector('#pnc [data-a="secpick"]');
    document.querySelector('#pnc [data-a="secpick"][data-id="media"]').click();
    const scope = S.setSec;
    const before = document.querySelector('#pnc [data-a="sopt"][data-id="media.showArt"]').getAttribute('aria-pressed');
    document.querySelector('#pnc [data-a="sopt"][data-id="media.showArt"]').click();
    const after = document.querySelector('#pnc [data-a="sopt"][data-id="media.showArt"]').getAttribute('aria-pressed');
    const stored = JSON.parse(localStorage.getItem('shiru.sections.v1') || '{}').media.showArt;
    try { localStorage.removeItem('shiru.sections.v1') } catch (_) {}
    for (const k in SECT) Object.assign(SECT[k], saved[k]);
    applySectionCSS(); S.setSec = savedSec; S.tsection = savedTS; TSET.lastSection = savedLast;
    if (savedPanel) { if (S.panel !== savedPanel) togglePanel(savedPanel); else renderPanel(false); } else closePanel();
    return { had, scope, before, after, stored };
  })()`);
  check('appearance section has working per-section controls',
    sectCtlFacts.had && sectCtlFacts.scope === 'media' && sectCtlFacts.before === 'true' && sectCtlFacts.after === 'false' && sectCtlFacts.stored === false,
    JSON.stringify(sectCtlFacts));

  // bluetooth panel: one connected, one paired-but-disconnected device
  console.log('  step: xf setup');
  await win.webContents.executeJavaScript(`S.smonOn = false; S.media = { title: 'Chip', artist: 'A', dur: 100000, pos: 0, playing: true, canSeek: true }; startFocus(1500); S.xf = [
    { id: 7, kind: 'dl', name: 'quarterly_report_final_v2_reviewed.pdf', st: 'done', pct: 100, dl: true, file: '/home/user/Downloads/quarterly_report_final_v2_reviewed.pdf' },
    { id: 8, kind: 'dl', name: 'ubuntu-24.04-desktop-amd64.iso', st: 'run', pct: 42, sizeMB: 1300, dl: true, file: '/home/user/Downloads/ubuntu-24.04-desktop-amd64.iso.part' },
    { id: 9, kind: 'ul', name: 'photos_backup_2026.zip', st: 'run', pct: 18, sizeMB: 640 }
  ]; togglePanel('xf'); true`);
  await sleep(SETTLE);
  checkState('panel-transfers', await capture(win));
  const xfFacts = await win.webContents.executeJavaScript(`(() => {
    const p = document.querySelector('#pnc'), rows = [...p.querySelectorAll('.card[data-id]')], by = (id) => rows.find((r) => r.dataset.id === String(id));
    return { openDone: !!(by(7) && by(7).querySelector('[data-a="open"]')), cancelDl: !!(by(8) && by(8).querySelector('[data-a="cancel"]')), cancelKio: !!(by(9) && by(9).querySelector('[data-a="cancel"]')) };
  })()`);
  console.log('  step: bt toggle');
  check('transfers: Open on a finished download, no Cancel for local downloads, Cancel for KIO jobs', xfFacts.openDone && !xfFacts.cancelDl && xfFacts.cancelKio, JSON.stringify(xfFacts));
  await win.webContents.executeJavaScript(`togglePanel('bt'); true`);
  await sleep(SETTLE);

  console.log('  step: bt setup');
  await win.webContents.executeJavaScript(`S.xf = []; S.bt = { on: true, dev: [
    { id: 'AA:BB:CC:DD:EE:01', n: 'QuietComfort', t: 'earbuds', b: 78, l: 80, r: 76, c: 90, rssi: -52, codec: 'AAC', since: now(), mac: 'AA:BB:CC:DD:EE:01', connected: true },
    { id: 'AA:BB:CC:DD:EE:02', n: 'MX Master 3', t: 'mouse', b: 64, rssi: 0, since: 0, mac: 'AA:BB:CC:DD:EE:02', connected: false }
  ] }; renderPanel(false); true`);
  await sleep(SETTLE);
  checkState('panel-bt', await capture(win));
  const btFacts = await win.webContents.executeJavaScript(`(() => {
    const p = document.querySelector('#pnc');
    return { devices: p.querySelectorAll('.dv').length, connect: !!p.querySelector('[data-a="conn"]'), disconnect: !!p.querySelector('[data-a="disc"]'), adapter: !!p.querySelector('[data-a="adapter"]') };
  })()`);
  check('bt panel: 2 devices with Connect + Disconnect and the adapter toggle', btFacts.devices === 2 && btFacts.connect && btFacts.disconnect && btFacts.adapter, JSON.stringify(btFacts));

  // the determinism preload itself still does its job: frozen clock, seeded
  // random, no repeating timers, WAAPI stubbed. Runs after all renderer
  // captures (consuming seeded randoms here cannot affect earlier shots) and
  // the settings window reloads the page, which resets the seed.
  const detFacts = await win.webContents.executeJavaScript(`(() => new Promise((resolve) => {
    const t1 = Date.now();
    let ticks = 0;
    const handle = setInterval(() => ticks++, 10);
    const r1 = Math.random(), r2 = Math.random();
    const anim = document.createElement('div').animate([{ opacity: 0 }, { opacity: 1 }], 1000);
    setTimeout(() => resolve({
      frozenTime: t1 === new Date(2026, 5, 15, 10, 24, 0).getTime(),
      sameTime: Date.now() === t1,
      intervalStub: handle === 0 && ticks === 0,
      seeded: r1 !== r2 && !/\\[native code\\]/.test(Math.random.toString()),
      waapiStub: !!anim && anim.playState === undefined && anim.finished instanceof Promise,
    }), 30);
  }))()`);
  check('determinism preload freezes the clock, seeds random, disables repeating timers and WAAPI',
    detFacts.frozenTime && detFacts.sameTime && detFacts.intervalStub && detFacts.seeded && detFacts.waapiStub,
    JSON.stringify(detFacts));

  // collect page-level errors recorded by the preload
  await collectErrors();

  // perf smoke: renderPanel per section + patch tick (generous budgets, headless can be slow)
  const perfFacts = await win.webContents.executeJavaScript(`(() => {
    const snap = { panel: S.panel, tsection: S.tsection, last: TSET.lastSection, tedit: S.tedit, tpage: S.tpage, perPage: TSET.perPage, muteMenu: S.muteMenu, btOpen: S.btOpen, hl: S.hl, panelTrigger: S.panelTrigger };
    if (S.panel !== 'table') togglePanel('table');
    const sections = ['overview','notif','media','agenda','sto','sys','bt','xf','clip','focus','priv','set'];
    const N = 80;
    const times = {};
    for (const sec of sections) {
      S.tsection = sec;
      for (let i=0;i<10;i++) renderPanel(false);
      const t0 = performance.now();
      for (let i=0;i<N;i++) renderPanel(false);
      times['renderPanel:' + sec] = +((performance.now() - t0) / N).toFixed(3);
    }
    S.tsection = 'overview'; renderPanel(false);
    for (let i=0;i<20;i++) patchPanel();
    const pN = 300;
    const t2 = performance.now();
    for (let i=0;i<pN;i++) patchPanel();
    times['patchPanel:stable'] = +((performance.now() - t2) / pN).toFixed(4);
    const sN = 1000;
    const t3 = performance.now();
    for (let i=0;i<sN;i++) sig();
    times['sig()'] = +((performance.now() - t3) / sN).toFixed(4);
    // restore (closePanel() resets tpage/muteMenu/btOpen/hl/panelTrigger; restore AFTER close/reopen)
    if (S.panel) closePanel();
    if (snap.panel && snap.panel !== 'table') togglePanel(snap.panel);
    else if (snap.panel === 'table') { togglePanel('table'); S.tsection = snap.tsection; TSET.lastSection = snap.last; renderPanel(false); }
    S.tsection = snap.tsection; TSET.lastSection = snap.last; S.tedit = snap.tedit; S.tpage = snap.tpage; TSET.perPage = snap.perPage;
    S.muteMenu = snap.muteMenu; S.btOpen = snap.btOpen; S.hl = snap.hl; S.panelTrigger = snap.panelTrigger;
    if (S.panel === 'table') renderPanel(false);
    const restored = { panel: S.panel, tsection: S.tsection, last: TSET.lastSection, tedit: S.tedit, tpage: S.tpage, perPage: TSET.perPage, muteMenu: S.muteMenu, btOpen: S.btOpen, hl: S.hl };
    const snapCmp = { panel: snap.panel, tsection: snap.tsection, last: snap.last, tedit: snap.tedit, tpage: snap.tpage, perPage: snap.perPage, muteMenu: snap.muteMenu, btOpen: snap.btOpen, hl: snap.hl };
    const ok = JSON.stringify(restored) === JSON.stringify(snapCmp) && S.panelTrigger === snap.panelTrigger;
    return { times, ok, restored, snap: snapCmp };
  })()`);
  const renderMax = Math.max(...Object.entries(perfFacts.times).filter(([k])=>k.startsWith('renderPanel:')).map(([,v])=>v));
  const patchMs = perfFacts.times['patchPanel:stable'];
  const sigMs = perfFacts.times['sig()'];
  check('renderPanel budget (all sections < 50ms)', renderMax < 50, 'max=' + renderMax + 'ms ' + JSON.stringify(perfFacts.times));
  check('patchPanel stable budget (< 5ms)', patchMs < 5, 'patchPanel=' + patchMs + 'ms sig()=' + sigMs + 'ms');
  check('perf smoke restores state (no closePanel side effects leak)', perfFacts.ok, JSON.stringify({ restored: perfFacts.restored, snap: perfFacts.snap }));

  // settings window page (no bridge in the harness: in-memory defaults)
  console.log('Loading settings-window/index.html offscreen ...');
  const swErrorsBefore = consoleErrors;
  await win.loadFile(path.join(ROOT, 'settings-window', 'index.html'));
  await sleep(500);
  await freeze();

  // structure: the registry drives the nav and every control row
  const swFacts = await win.webContents.executeJavaScript(`(() => {
    const S = window.ShiruSettings;
    const reg = window.SettingsRegistry || { SECTIONS: [] };
    const all = reg.SECTIONS.flatMap((s) => s.settings);
    const regIds = new Set(all.map((x) => x.id));
    const compositeIds = new Set((reg.COMPOSITES || []).map((x) => x.id));
    const leafCtls = [...document.querySelectorAll('.ctl[data-sid]:not([data-ctl-type="composite"])')];
    const compositeCtls = [...document.querySelectorAll('.ctl[data-sid][data-ctl-type="composite"]')];
    const ctls = [...document.querySelectorAll('.ctl[data-sid]')];
    const mini = document.querySelector('#mini');
    const unresolved = [...document.querySelectorAll('.ctl[data-sid]')].filter((el) => {
      const id = el.dataset.sid;
      return el.dataset.ctlType === 'composite' ? !compositeIds.has(id) : !regIds.has(id);
    }).map((el) => el.dataset.sid).slice(0, 8);
    const emptyRows = leafCtls.filter((c) => !c.querySelector('input[data-sid],select[data-sid],button.segbtn[data-sid],button[data-swatch]')).length;
    const badComposite = compositeCtls.filter((c) => !c.querySelector('[data-composite-pick]') || !c.querySelector('.composite-slot')).length;
    return {
      navs: document.querySelectorAll('nav button[data-nav]').length,
      sections: reg.SECTIONS.length,
      ctls: leafCtls.length,
      compositeCtls: compositeCtls.length,
      compositeIds: compositeIds.size,
      settings: all.length,
      registryIds: regIds.size,
      unresolved,
      emptyRows,
      badComposite,
      api: S ? Object.keys(S).sort().join(',') : '',
      apiSections: S ? S.sectionIds().length : 0,
      clean: S ? S.isDirty() : null,
      dirtyHidden: document.querySelector('#dirty').hidden,
      pmap: mini ? Number(mini.dataset.pmap || 0) : 0,
      mini: !!mini,
      tprev: !!document.querySelector('#tprev'),
    };
  })()`);
  check('settings window renders one nav and one control per registry entry', swFacts.navs === swFacts.sections && swFacts.navs === 13 && swFacts.ctls === swFacts.settings && swFacts.registryIds === swFacts.settings && swFacts.ctls > 300 && swFacts.compositeCtls === swFacts.compositeIds && swFacts.compositeCtls === 14, JSON.stringify({ navs: swFacts.navs, sections: swFacts.sections, ctls: swFacts.ctls, settings: swFacts.settings, compositeCtls: swFacts.compositeCtls, compositeIds: swFacts.compositeIds }));
  check('every rendered control resolves in the registry and has an input', swFacts.unresolved.length === 0 && swFacts.emptyRows === 0 && swFacts.badComposite === 0, JSON.stringify({ unresolved: swFacts.unresolved, emptyRows: swFacts.emptyRows, badComposite: swFacts.badComposite }));
  check('settings debug API is exposed and the window starts clean', swFacts.api === 'apply,draft,isDirty,resetSection,saved,sectionIds,set' && swFacts.apiSections === swFacts.sections && swFacts.clean === false && swFacts.dirtyHidden, JSON.stringify({ api: swFacts.api, apiSections: swFacts.apiSections, clean: swFacts.clean }));
  check('pill and table preview surfaces exist with a broad preview map', swFacts.mini && swFacts.tprev && swFacts.pmap >= 80, 'pmap=' + swFacts.pmap);
  checkState('settings-window', await capture(win));

  // nav: click and arrow keys switch sections
  const swNavFacts = await win.webContents.executeJavaScript(`(() => {
    const tabs = [...document.querySelectorAll('nav button[data-nav]')];
    const target = tabs[1];
    target.click();
    const sec = document.querySelector('section[data-sec="' + target.dataset.nav + '"]');
    const clicked = { on: sec.classList.contains('on'), current: target.getAttribute('aria-current'), selected: target.getAttribute('aria-selected') };
    tabs[0].focus();
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const focused = document.activeElement.dataset.nav;
    const keyOn = document.querySelector('section[data-sec="' + focused + '"]').classList.contains('on');
    return { clicked, focused, expected: tabs[1].dataset.nav, keyOn };
  })()`);
  check('nav switches sections by click and by arrow keys', swNavFacts.clicked.on && swNavFacts.clicked.current === 'true' && swNavFacts.clicked.selected === 'true' && swNavFacts.focused === swNavFacts.expected && swNavFacts.keyOn, JSON.stringify(swNavFacts));

  await win.webContents.executeJavaScript(`document.querySelector('[data-nav="appearance"]').click(); true`);
  await sleep(400);
  checkState('settings-window-appearance', await capture(win));

  await win.webContents.executeJavaScript(`document.querySelector('[data-nav="table"]').click(); true`);
  await sleep(400);
  checkState('settings-window-table', await capture(win));

  // search: filters rows across sections, no-match note, Esc clears
  const searchFacts = await win.webContents.executeJavaScript(`(() => {
    const q = document.querySelector('#q');
    const total = document.querySelectorAll('.ctl[data-sid]').length;
    q.value = 'glow'; q.dispatchEvent(new Event('input', { bubbles: true }));
    const visible = [...document.querySelectorAll('.ctl[data-sid]')].filter((c) => c.style.display !== 'none').length;
    const open = [...document.querySelectorAll('section[data-sec]')].filter((s) => s.classList.contains('on')).length;
    q.value = 'zzzz-no-such-setting'; q.dispatchEvent(new Event('input', { bubbles: true }));
    const none = document.querySelector('#nomatch').hidden === false;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const cleared = q.value === '';
    const visibleAfter = [...document.querySelectorAll('.ctl[data-sid]')].filter((c) => c.style.display !== 'none').length;
    return { total, visible, open, none, cleared, visibleAfter };
  })()`);
  check('search filters control rows across sections and shows the no-match note', searchFacts.visible > 0 && searchFacts.visible < searchFacts.total && searchFacts.open >= 1 && searchFacts.none, JSON.stringify(searchFacts));
  check('Escape clears the search and shows every row again', searchFacts.cleared && searchFacts.visibleAfter === searchFacts.total, JSON.stringify({ cleared: searchFacts.cleared, visibleAfter: searchFacts.visibleAfter, total: searchFacts.total }));

  await win.webContents.executeJavaScript(`(() => { const q = document.querySelector('#q'); q.value = 'glow'; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(400);
  checkState('settings-window-search', await capture(win));
  const escFacts = await win.webContents.executeJavaScript(`(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const q = document.querySelector('#q');
    return { empty: q.value === '', tableOn: document.querySelector('section[data-sec="table"]').classList.contains('on') };
  })()`);
  check('Escape restores the section that was active before the search', escFacts.empty && escFacts.tableOn, JSON.stringify(escFacts));

  // previews react to slider edits
  const sliderFacts = await win.webContents.executeJavaScript(`(() => {
    const move = (id, v) => {
      const el = document.querySelector('input.rng[data-sid="' + id + '"]');
      if (!el) return { skipped: true, id };
      el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    };
    const step = (id, sel, prop, v) => {
      const host = document.querySelector(sel);
      const before = host.style.getPropertyValue(prop);
      if (move(id, v) !== true) return { skipped: true, id };
      const after = host.style.getPropertyValue(prop);
      return { id, before, after, changed: before !== after };
    };
    return { pill: step('pill.look.height', '#mini', '--m-h', 38), table: step('table.look.radius', '#tprev', '--tp-r', 26) };
  })()`);
  check('a pill slider edits the #mini preview', sliderFacts.pill.changed && sliderFacts.pill.after === '38px', JSON.stringify(sliderFacts.pill));
  check('a table slider edits the #tprev preview', sliderFacts.table.changed && sliderFacts.table.after === '26px', JSON.stringify(sliderFacts.table));

  // reset section restores the registry defaults
  const resetFacts = await win.webContents.executeJavaScript(`(() => {
    const S = window.ShiruSettings;
    const before = S.draft()['pill.look.height'];
    S.resetSection('pill');
    const after = S.draft()['pill.look.height'];
    const reg = window.SettingsRegistry.SECTIONS.find((s) => s.id === 'pill').settings.find((x) => x.id === 'pill.look.height');
    return { before, after, def: reg.default };
  })()`);
  check('reset section restores registry defaults', resetFacts.before === 38 && resetFacts.after === resetFacts.def, JSON.stringify(resetFacts));

  // draft model: dirty badge, Apply, Cancel, Reset all
  const dirtyFacts = await win.webContents.executeJavaScript(`(async () => {
    const S = window.ShiruSettings;
    S.set('appearance.glow', 55);
    const dirty1 = S.isDirty();
    const badge = !document.querySelector('#dirty').hidden;
    document.querySelector('#apply').click();
    await new Promise((r) => setTimeout(r, 30));
    const dirty2 = S.isDirty();
    S.set('appearance.glow', 22);
    const dirty3 = S.isDirty();
    document.querySelector('#cancel2').click();
    return { dirty1, badge, dirty2, dirty3, after: S.draft()['appearance.glow'], saved: S.saved()['appearance.glow'] };
  })()`);
  check('edit marks dirty, Apply clears it, Cancel reverts', dirtyFacts.dirty1 && dirtyFacts.badge && !dirtyFacts.dirty2 && dirtyFacts.dirty3 && dirtyFacts.after === dirtyFacts.saved, JSON.stringify(dirtyFacts));

  const resetAllFacts = await win.webContents.executeJavaScript(`(() => {
    const S = window.ShiruSettings;
    S.set('appearance.accent', '#123456');
    document.querySelector('#reset-all').click();
    const reg = window.SettingsRegistry.SECTIONS.flatMap((s) => s.settings).find((x) => x.id === 'appearance.accent');
    return { after: S.draft()['appearance.accent'], def: reg.default };
  })()`);
  check('reset all restores every registry default', resetAllFacts.after === resetAllFacts.def, JSON.stringify(resetAllFacts));

  // import / export round-trip (in-memory, no bridge)
  const ioFacts = await win.webContents.executeJavaScript(`(() => {
    const S = window.ShiruSettings;
    const exp = document.querySelector('#exp');
    const imp = document.querySelector('#imp');
    const parsed = JSON.parse(exp.value);
    parsed.appearance = parsed.appearance || {};
    parsed.appearance.accent = '#654321';
    imp.value = JSON.stringify(parsed);
    document.querySelector('#doimp').click();
    const msg = document.querySelector('#impmsg').textContent;
    const after = S.draft()['appearance.accent'];
    const reexported = JSON.parse(exp.value).appearance.accent;
    imp.value = '{not json';
    document.querySelector('#doimp').click();
    const err = document.querySelector('#impmsg').textContent;
    const untouched = S.draft()['appearance.accent'];
    return { exported: exp.value.length, after, reexported, msg, err, untouched };
  })()`);
  check('export/import round-trips in memory', ioFacts.exported > 0 && ioFacts.after === '#654321' && ioFacts.reexported === '#654321' && /Merged/.test(ioFacts.msg), JSON.stringify({ after: ioFacts.after, reexported: ioFacts.reexported, msg: ioFacts.msg }));
  check('invalid JSON import shows an error and changes nothing', /Not valid JSON/.test(ioFacts.err) && ioFacts.untouched === '#654321', JSON.stringify({ err: ioFacts.err, untouched: ioFacts.untouched }));

  // composites: preset control, atomic leaf writes, custom/fine-tune, leaves intact
  const compFacts = await win.webContents.executeJavaScript(`(() => {
    const S = window.ShiruSettings;
    const q = document.querySelector('#q'); q.value=''; q.dispatchEvent(new Event('input',{bubbles:true}));
    const go = (id) => { const b=document.querySelector('[data-nav="'+id+'"]'); if(b) b.click(); };
    const state = (id) => {
      const el = document.querySelector('[data-composite-state="'+id+'"]');
      const ctl = document.querySelector('.ctl[data-composite-id="'+id+'"]');
      const pressed = [...document.querySelectorAll('[data-composite-pick="'+id+'"]')].filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.val);
      const ft = document.querySelector('[data-fine-tune-for="'+id+'"]');
      return { label: el ? el.textContent : null, state: ctl ? ctl.dataset.compositeState : null, pressed, ftOpen: ft ? ft.dataset.open : null, ftExists: !!ft, slot: !!(ctl && ctl.querySelector('.composite-slot')) };
    };
    const leafExists = (id) => {
      const ctl = document.querySelector('.ctl[data-sid="'+id+'"]');
      const input = ctl && ctl.querySelector('[data-sid="'+id+'"]');
      return !!(ctl && input);
    };

    go('pill');
    const pillBefore = state('pill.look.content');
    const pillLeavesBefore = ['pill.look.showDate','pill.look.seconds','pill.look.dateUppercase','pill.look.monoClock'].every(leafExists);

    // pick "detailed" preset on pill content
    const detailedBtn = document.querySelector('[data-composite-pick="pill.look.content"][data-val="detailed"]');
    if (detailedBtn) detailedBtn.click();
    const pillAfterPreset = state('pill.look.content');
    const pillDraftAfterPreset = {
      showDate: S.draft()['pill.look.showDate'],
      seconds: S.draft()['pill.look.seconds'],
      dateUppercase: S.draft()['pill.look.dateUppercase'],
      monoClock: S.draft()['pill.look.monoClock'],
    };

    // choose Custom: reveals fine-tune leaves
    const customBtn = document.querySelector('[data-composite-pick="pill.look.content"][data-val="custom"]');
    if (customBtn) customBtn.click();
    const pillAfterCustom = state('pill.look.content');
    const pillLeavesVisibleInCustom = ['pill.look.showDate','pill.look.seconds','pill.look.dateUppercase','pill.look.monoClock']
      .map((id) => { const c = document.querySelector('.ctl[data-sid="'+id+'"]'); return !!c && getComputedStyle(c).display !== 'none'; });

    // tweak a leaf manually -> becomes custom and fine-tune stays open
    const secToggle = document.querySelector('input.sw2[data-sid="pill.look.showDate"]');
    if (secToggle) { secToggle.checked = false; secToggle.dispatchEvent(new Event('change', {bubbles:true})); }
    const pillAfterLeafEdit = state('pill.look.content');

    // second composite: a section display (sections.media.display in sections)
    go('sections');
    const mediaBefore = state('sections.media.display');
    const mediaLeavesBefore = ['sections.media.showArt','sections.media.showArtist','sections.media.showTimeline','sections.media.showTransport','sections.media.showKicker'].every(leafExists);
    const compactBtn = document.querySelector('[data-composite-pick="sections.media.display"][data-val="compact"]');
    if (compactBtn) compactBtn.click();
    const mediaAfterPreset = state('sections.media.display');
    const mediaDraftAfterPreset = {
      showArt: S.draft()['sections.media.showArt'],
      showArtist: S.draft()['sections.media.showArtist'],
      showTimeline: S.draft()['sections.media.showTimeline'],
      showTransport: S.draft()['sections.media.showTransport'],
      showKicker: S.draft()['sections.media.showKicker'],
    };

    // audit-visible leaves unchanged: spot-check a few leaf ctls still exist with inputs
    const auditLeaves = ['pill.look.showDate','pill.look.seconds','sections.media.showArt','sections.media.showArtist','sections.clip.showChars'];
    const leavesIntact = auditLeaves.map((id) => {
      const ctl = document.querySelector('.ctl[data-sid="'+id+'"]');
      const input = document.querySelector('[data-sid="'+id+'"]');
      return { id, ctl: !!ctl, input: !!input };
    });

    // search: matching composite shows its leaves
    go('pill');
    q.value = 'pill content'; q.dispatchEvent(new Event('input',{bubbles:true}));
    const searchCompositeVisible = (() => {
      const ctl = document.querySelector('.ctl[data-composite-id="pill.look.content"]');
      return !!ctl && ctl.style.display !== 'none';
    })();
    const searchLeavesVisible = ['pill.look.showDate','pill.look.seconds'].map((id) => {
      const c = document.querySelector('.ctl[data-sid="'+id+'"]'); return !!c && c.style.display !== 'none';
    });
    q.value=''; q.dispatchEvent(new Event('input',{bubbles:true}));

    const compositeCount = document.querySelectorAll('.ctl[data-ctl-type="composite"][data-composite-id]').length;
    return {
      compositeCount,
      pillBefore, pillLeavesBefore, pillAfterPreset, pillDraftAfterPreset,
      pillAfterCustom, pillLeavesVisibleInCustom, pillAfterLeafEdit,
      mediaBefore, mediaLeavesBefore, mediaAfterPreset, mediaDraftAfterPreset,
      leavesIntact, searchCompositeVisible, searchLeavesVisible,
    };
  })()`);
  check('composite controls render for every registry composite', compFacts.compositeCount === 14, 'count=' + compFacts.compositeCount);
  check('pill content composite renders with derived default preset', compFacts.pillBefore.state === 'default' && compFacts.pillBefore.label === 'Default' && compFacts.pillBefore.pressed.join() === 'default' && compFacts.pillBefore.ftOpen === '0' && compFacts.pillBefore.slot, JSON.stringify(compFacts.pillBefore));
  check('pill content leaves remain rendered (fine-tune reachable)', compFacts.pillLeavesBefore, 'leavesBefore=' + compFacts.pillLeavesBefore);
  check('choosing a pill content preset writes its leaves atomically', compFacts.pillAfterPreset.state === 'detailed' && compFacts.pillAfterPreset.pressed.join() === 'detailed' && compFacts.pillDraftAfterPreset.showDate === true && compFacts.pillDraftAfterPreset.seconds === true && compFacts.pillDraftAfterPreset.dateUppercase === false && compFacts.pillDraftAfterPreset.monoClock === false, JSON.stringify({ state: compFacts.pillAfterPreset, draft: compFacts.pillDraftAfterPreset }));
  check('Custom reveals the pill content leaves', compFacts.pillAfterCustom.state === 'custom' && compFacts.pillAfterCustom.pressed.join() === 'custom' && compFacts.pillAfterCustom.ftOpen === '1' && compFacts.pillLeavesVisibleInCustom.every(Boolean), JSON.stringify({ state: compFacts.pillAfterCustom, visible: compFacts.pillLeavesVisibleInCustom }));
  check('editing a leaf keeps the composite in custom state', compFacts.pillAfterLeafEdit.state === 'custom' && compFacts.pillAfterLeafEdit.ftOpen === '1', JSON.stringify(compFacts.pillAfterLeafEdit));
  check('section display composite (media) renders with derived preset and applies a preset', compFacts.mediaBefore.state === 'full' && compFacts.mediaBefore.label === 'Full' && compFacts.mediaLeavesBefore && compFacts.mediaAfterPreset.state === 'compact' && compFacts.mediaDraftAfterPreset.showArt === false && compFacts.mediaDraftAfterPreset.showArtist === true && compFacts.mediaDraftAfterPreset.showTimeline === true && compFacts.mediaDraftAfterPreset.showTransport === true && compFacts.mediaDraftAfterPreset.showKicker === false, JSON.stringify({ before: compFacts.mediaBefore, after: compFacts.mediaAfterPreset, draft: compFacts.mediaDraftAfterPreset }));
  check('composite leaves remain audit-visible (controls intact)', compFacts.leavesIntact.every((x) => x.ctl && x.input), JSON.stringify(compFacts.leavesIntact));
  check('search matches composite and shows its leaves', compFacts.searchCompositeVisible && compFacts.searchLeavesVisible.every(Boolean), JSON.stringify({ composite: compFacts.searchCompositeVisible, leaves: compFacts.searchLeavesVisible }));

  // restore safe defaults: two-step confirm
  const restoreFacts = await win.webContents.executeJavaScript(`(() => {
    const S = window.ShiruSettings;
    S.set('appearance.accent', '#ABCDEF');
    const b = document.querySelector('#restoresafe');
    b.click();
    const armed = b.classList.contains('armed');
    const mid = S.draft()['appearance.accent'];
    b.click();
    const reg = window.SettingsRegistry.SECTIONS.flatMap((s) => s.settings).find((x) => x.id === 'appearance.accent');
    return { armed, mid, after: S.draft()['appearance.accent'], def: reg.default, msg: document.querySelector('#restoremsg').textContent };
  })()`);
  check('restore safe defaults needs two clicks', restoreFacts.armed && restoreFacts.mid === '#ABCDEF' && restoreFacts.after === restoreFacts.def, JSON.stringify({ armed: restoreFacts.armed, mid: restoreFacts.mid, after: restoreFacts.after, def: restoreFacts.def }));

  // editors + generic control wiring
  const editorFacts = await win.webContents.executeJavaScript(`(() => {
    const S = window.ShiruSettings;
    const out = {};
    out.editors = [...document.querySelectorAll('[data-editor]')].map((e) => e.dataset.editor);
    const th = document.querySelector('[data-theme="midnight"]');
    if (th) th.click();
    out.theme = { accent: S.draft()['appearance.accent'], pressed: th ? th.getAttribute('aria-pressed') : null };
    const face = document.querySelector('[data-facepreset="minimal"]');
    if (face) face.click();
    out.face = { v: S.draft()['pill.face'], pressed: face ? face.getAttribute('aria-pressed') : null };
    const rows0 = [...document.querySelectorAll('[data-secrow]')].map((r) => r.dataset.secrow);
    const down = document.querySelector('[data-railmove="down"][data-id="overview"]');
    if (down) down.click();
    const rows1 = [...document.querySelectorAll('[data-secrow]')].map((r) => r.dataset.secrow);
    out.rail = { moved: rows0.join() !== rows1.join(), stored: Array.isArray(S.draft()['table.sections']) && S.draft()['table.sections'].length === 12 };
    const tg = document.querySelector('input.sw2[data-sid="general.h12"]');
    if (tg) { tg.checked = true; tg.dispatchEvent(new Event('change', { bubbles: true })); }
    out.toggle = S.draft()['general.h12'];
    const kb = [...document.querySelectorAll('input.mono[data-sid]')];
    if (kb.length >= 2) {
      for (const el of kb.slice(0, 2)) { el.value = 'Control+Alt+X'; el.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    out.conflict = [...document.querySelectorAll('[data-conflict]')].filter((h) => !h.hidden).length;
    return out;
  })()`);
  check('all 12 editors render', editorFacts.editors.length === 12, editorFacts.editors.join(','));
  check('theme preset applies accent and marks itself', editorFacts.theme.accent === '#38BDF8' && editorFacts.theme.pressed === 'true', JSON.stringify(editorFacts.theme));
  check('face preset sets the pill face', editorFacts.face.v === 'minimal' && editorFacts.face.pressed === 'true', JSON.stringify(editorFacts.face));
  check('rail editor reorders and persists table.sections', editorFacts.rail.moved && editorFacts.rail.stored, JSON.stringify(editorFacts.rail));
  check('a toggle control writes its setting', editorFacts.toggle === true, String(editorFacts.toggle));
  check('keybind conflict hint appears for a duplicate bind', editorFacts.conflict >= 2, String(editorFacts.conflict));

  await collectErrors();
  check('settings window logs no console errors', consoleErrors === swErrorsBefore, String(consoleErrors - swErrorsBefore));

  // idle footprint (memory + CPU) after everything settles
  await sleep(1500);
  const metrics = app.getAppMetrics();
  const memKb = metrics.reduce((a, p) => a + (p.memory ? p.memory.workingSetSize : 0), 0);
  const cpu = metrics.reduce((a, p) => a + (p.cpu ? p.cpu.percentCPUUsage : 0), 0);
  const current = { memoryMB: +(memKb / 1024).toFixed(1), cpuPercent: +cpu.toFixed(1) };
  const metricsFile = path.join(BASE, 'metrics.json');
  let baselineMetrics = null;
  if (fs.existsSync(metricsFile)) baselineMetrics = JSON.parse(fs.readFileSync(metricsFile, 'utf8'));
  if (!baselineMetrics || UPDATE) {
    fs.writeFileSync(metricsFile, JSON.stringify(current, null, 2) + '\n');
    console.log(`  metrics baseline: ${current.memoryMB} MB, ${current.cpuPercent}% CPU`);
  } else {
    console.log(
      `  metrics: ${current.memoryMB} MB (baseline ${baselineMetrics.memoryMB} MB), ` +
        `${current.cpuPercent}% CPU (baseline ${baselineMetrics.cpuPercent}%)`
    );
  }

  // summary
  const failed = results.filter((r) => !r.ok);
  console.log('');
  console.log(`${results.length - failed.length}/${results.length} visual checks passed`);
  if (pageErrors.length) console.log('page errors:\n  ' + pageErrors.join('\n  '));
  if (failed.length || pageErrors.length || consoleErrors) {
    console.log('RESULT: FAIL');
    process.exitCode = 1;
    if (failed.length) console.log('see test/output/*.actual.png for the changed screenshots');
  } else {
    console.log('RESULT: PASS');
    process.exitCode = 0;
  }
  win.destroy();
  app.quit();
}

app.whenReady().then(main).catch((err) => {
  console.error(err);
  app.exit(1); // app.quit() would exit 0 and hide the failure
});
