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

function capture(win) {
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

  await win.webContents.executeJavaScript(`togglePanel('table', null, 'bt'); true`);
  await sleep(SETTLE);
  checkState('table-highlight', await capture(win));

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
  const wheelFacts = await win.webContents.executeJavaScript(`(() => {
    applyPillFace('full');
    const w = (n) => document.querySelector('#pill').dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    w(); const a = PSET; w(); const b = PSET;
    applyPillFace('full');
    document.querySelectorAll('#toast').forEach((t) => t.remove());
    return { a, b };
  })()`);
  check('wheel over the pill cycles the face', wheelFacts.a === 'minimal' && wheelFacts.b === 'media', JSON.stringify(wheelFacts));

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

  // glow ring: one halo, evenly inset on every edge, radius tracks the capsule radius,
  // and the halo stays fully inside the window with enough headroom for the blur paint
  // (blur extends ~blur px beyond the layout box) in collapsed, two, banner and open states.
  const glowFacts = await win.webContents.executeJavaScript(`(() => {
    const measure = (label) => {
      const pill = document.querySelector('#pill').getBoundingClientRect();
      const g = document.querySelector('.glow').getBoundingClientRect();
      const gs = getComputedStyle(document.querySelector('.glow'));
      const ps = getComputedStyle(document.querySelector('#pill'));
      const blur = parseFloat((gs.filter || '').replace(/.*blur\\(([^)]+)px\\).*/, '$1')) || 0;
      const gi = parseFloat(getComputedStyle(document.getElementById('isl')).getPropertyValue('--glow-inset')) || 4;
      return {
        label,
        top: +(pill.top - g.top).toFixed(2),
        left: +(pill.left - g.left).toFixed(2),
        right: +(g.right - pill.right).toFixed(2),
        bottom: +(g.bottom - pill.bottom).toFixed(2),
        r: parseFloat(gs.borderRadius),
        pr: parseFloat(ps.borderRadius),
        blur,
        gi,
        layoutTop: +g.top.toFixed(2),
        inside: { top: g.top >= 0, left: g.left >= 0, right: g.right <= window.innerWidth, bottom: g.bottom <= window.innerHeight },
        win: { w: window.innerWidth, h: window.innerHeight },
        glow: { x: +g.x.toFixed(2), y: +g.y.toFixed(2), w: +g.width.toFixed(2), h: +g.height.toFixed(2) },
      };
    };
    const isl = document.getElementById('isl');
    const reset = () => { try { closePanel(); } catch (e) {} try { dismissAll(); } catch (e) {} chrome(); isl.classList.remove('hid','pn','tbl','wm','bnr','two','ld'); };
    // collapsed (resting visible pill, no panel/banner)
    reset();
    const collapsed = measure('collapsed');
    // two-row
    reset();
    isl.classList.add('two');
    const two = measure('two');
    // banner
    reset();
    isl.classList.add('bnr');
    const banner = measure('banner');
    // open panel
    reset();
    togglePanel('table', null, 'overview');
    const open = measure('open');
    closePanel();
    return { collapsed, two, banner, open };
  })()`);
  const glowOk = (f) => {
    const gi = f.gi || 4;
    const even = Math.abs(f.top - gi) < 0.5 && Math.abs(f.left - gi) < 0.5 && Math.abs(f.right - gi) < 0.5 && Math.abs(f.bottom - gi) < 0.5;
    const radiusOk = Math.abs(f.r - (f.pr + gi)) < 0.5;
    // layout rect inside window AND enough top headroom for the blur paint (blur extends ~blur px beyond layout box)
    const headroom = f.layoutTop >= f.blur && f.inside.top && f.inside.left && f.inside.right && f.inside.bottom;
    return even && radiusOk && headroom;
  };
  check('glow ring is evenly inset on all four edges with a matching radius and stays inside the window with blur headroom (collapsed + two + banner + open)',
    glowOk(glowFacts.collapsed) && glowOk(glowFacts.two) && glowOk(glowFacts.banner) && glowOk(glowFacts.open),
    JSON.stringify(glowFacts));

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

  // bluetooth panel: one connected, one paired-but-disconnected device
  console.log('  step: xf setup');
  await win.webContents.executeJavaScript(`S.xf = [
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
  await win.loadFile(path.join(ROOT, 'settings-window', 'index.html'));
  await sleep(500);
  await freeze();
  checkState('settings-window', await capture(win));
  const alive = await win.webContents.executeJavaScript(`({ accents: document.querySelectorAll('#swatches .sw').length, themes: document.querySelectorAll('[data-thm]').length, toggles: document.querySelectorAll('[data-g]').length, navs: document.querySelectorAll('[data-nav]').length })`);
  check('settings window script is alive (controls rendered)', alive.accents === 6 && alive.themes === 6 && alive.toggles === 4 && alive.navs === 8, JSON.stringify(alive));

  await win.webContents.executeJavaScript(`document.querySelector('[data-nav="appearance"]').click(); true`);
  await sleep(400);
  checkState('settings-window-appearance', await capture(win));

  // theme picker: applies to the preview and restores cleanly
  const thFacts = await win.webContents.executeJavaScript(`(() => {
    const btn = (id) => document.querySelector('[data-thm="' + id + '"]');
    btn('blue').click();
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    const pill = document.querySelector('#mini').style.getPropertyValue('--pill-rgb').trim();
    btn('default').click();
    apply({ accent: '#00D100' });
    return { accent, pill };
  })()`);
  check('theme picker applies accent + surface to the preview', thFacts.accent === '#38BDF8' && thFacts.pill === '8,20,38', JSON.stringify(thFacts));

  // custom pill colour + radius controls
  const customFacts = await win.webContents.executeJavaScript(`(() => {
    const range = document.querySelector('[data-t="radius"]');
    range.value = 28;
    range.dispatchEvent(new Event('input', { bubbles: true }));
    const color = document.querySelector('#pillcolor');
    color.value = '#7c3aed';
    color.dispatchEvent(new Event('input', { bubbles: true }));
    const out = {
      radius: document.querySelector('#mini').style.getPropertyValue('--pill-r').trim(),
      rgb: document.querySelector('#mini').style.getPropertyValue('--pill-rgb').trim(),
      miniRadius: getComputedStyle(document.querySelector('.mini')).borderRadius,
      radiusLabel: document.querySelector('[data-v="radius"]').textContent,
    };
    document.querySelector('#colreset').click();
    range.value = 22;
    range.dispatchEvent(new Event('input', { bubbles: true }));
    return out;
  })()`);
  check('custom pill colour + radius apply to the preview',
    customFacts.radius === '28px' && customFacts.rgb === '124,58,237' && customFacts.miniRadius === '34px' && /28/.test(customFacts.radiusLabel), JSON.stringify(customFacts));

  // pill look controls: live preview vars, labels and the per-group reset
  const lookFacts = await win.webContents.executeJavaScript(`(() => {
    const move = (k, v) => { const r = document.querySelector('[data-k2="' + k + '"]'); r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); };
    move('fontScale', 130); move('iconSize', 120); move('edge', 50);
    const mini = document.querySelector('#mini');
    const out = {
      fontK: mini.style.getPropertyValue('--font-k').trim(),
      iconK: mini.style.getPropertyValue('--icon-k').trim(),
      edgeK: mini.style.getPropertyValue('--edge-k').trim(),
      fontPx: getComputedStyle(mini.querySelector('b')).fontSize,
      bellW: getComputedStyle(mini.querySelector('.bell')).width,
      labels: ['fontScale', 'iconSize', 'edge'].map((k) => document.querySelector('[data-v="' + k + '"]').textContent).join('|'),
    };
    document.querySelector('#pilllookreset').click();
    out.afterReset = document.querySelector('[data-v="fontScale"]').textContent;
    return out;
  })()`);
  check('settings pill look controls update the live preview and reset',
    lookFacts.fontK === '1.30' && lookFacts.iconK === '1.20' && lookFacts.edgeK === '0.50' &&
    lookFacts.fontPx === '19.5px' && Math.abs(parseFloat(lookFacts.bellW) - 19.2) < 0.05 && lookFacts.labels === '130%|120%|50%' && lookFacts.afterReset === '100%',
    JSON.stringify(lookFacts));

  // the search finds the new pill look options
  const lookSearch = await win.webContents.executeJavaScript(`(() => {
    const q = document.querySelector('#q');
    q.value = 'icon';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    const vis = (k) => document.querySelector('[data-k2="' + k + '"]').closest('.ctl').style.display !== 'none';
    const out = { icon: vis('iconSize'), font: vis('fontScale'), edge: vis('edge') };
    q.value = '';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    return out;
  })()`);
  check('settings search finds the new pill look options', lookSearch.icon && !lookSearch.font && !lookSearch.edge, JSON.stringify(lookSearch));

  await win.webContents.executeJavaScript(`document.querySelector('[data-nav="table"]').click(); true`);
  await sleep(400);
  checkState('settings-window-table', await capture(win));

  // table look controls: row height preview, pager toggle and the section editor
  const tableLookFacts = await win.webContents.executeJavaScript(`(() => {
    const move = (sel, v, ev) => { const i = document.querySelector(sel); i.value = v; i.dispatchEvent(new Event(ev, { bubbles: true })); };
    move('[data-t6="rowHeight"]', 56, 'input');
    const prev = document.querySelector('#tprev');
    const out = { rowH: getComputedStyle(prev.querySelector('.tprev-row')).minHeight, label: document.querySelector('[data-v="rowHeight"]').textContent, previewVar: prev.style.getPropertyValue('--row-h').trim() };
    const cb = document.querySelector('[data-t7="pager"]'); cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true }));
    out.pagerOff = prev.querySelector('.tprev-pager').classList.contains('off');
    const rows = [...document.querySelectorAll('.secrow')].map((r) => r.dataset.secrow);
    document.querySelector('[data-sl="hide"][data-id="bt"]').click();
    out.btOff = document.querySelector('.secrow[data-secrow="bt"]').classList.contains('off');
    document.querySelector('[data-sl="up"][data-id="notif"]').click();
    out.reordered = [...document.querySelectorAll('.secrow')].map((r) => r.dataset.secrow).join(',') !== rows.join(',');
    out.before = rows.length;
    document.querySelector('#tablelookreset').click();
    out.afterReset = document.querySelector('[data-v="rowHeight"]').textContent;
    return out;
  })()`);
  check('settings table look controls preview live and the section editor reorders/hides',
    tableLookFacts.rowH === '56px' && tableLookFacts.label === '56 px' && tableLookFacts.previewVar === '56px' &&
    tableLookFacts.pagerOff && tableLookFacts.btOff && tableLookFacts.reordered && tableLookFacts.before === 12 && tableLookFacts.afterReset === '40 px',
    JSON.stringify(tableLookFacts));

  await win.webContents.executeJavaScript(`(() => {
    const q = document.querySelector('#q');
    q.value = 'glow';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(400);
  checkState('settings-window-search', await capture(win));
  const escFacts = await win.webContents.executeJavaScript(`(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const q = document.querySelector('#q');
    const generalVisible = document.querySelector('section[data-sec="general"]').classList.contains('on');
    return { empty: q.value === '', generalVisible };
  })()`);
  check('Escape clears the settings search', escFacts.empty && escFacts.generalVisible, JSON.stringify(escFacts));
  await collectErrors();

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
