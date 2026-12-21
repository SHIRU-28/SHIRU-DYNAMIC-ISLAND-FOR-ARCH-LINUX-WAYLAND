// Tiny iCalendar reader for the agenda card (electron-free, unit-tested).
// Reads VEVENT blocks from a local .ics file and returns the upcoming events.
'use strict';

// Unfold RFC 5545 folding (continuation lines start with a space or tab).
function unfold(text) {
  return String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

// "20260615T102400" (+ optional Z), "20260615" or a TZID variant -> epoch ms.
// TZIDs are ignored (the local wall-clock time is used as-is); date-only
// values become all-day events at local midnight.
function parseDate(value) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?/.exec(String(value || '').trim());
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0', se = '0'] = m;
  const t = new Date(+y, +mo - 1, +d, +h, +mi, +se).getTime();
  return Number.isFinite(t) ? t : null;
}

function unescapeText(s) {
  return String(s || '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

// Property line "DTSTART;TZID=Foo:20260615T102400" -> { name, params, value }
function parseProp(line) {
  const i = line.indexOf(':');
  if (i < 0) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const [name, ...params] = head.split(';');
  const p = {};
  for (const x of params) {
    const j = x.indexOf('=');
    if (j > 0) p[x.slice(0, j).toUpperCase()] = x.slice(j + 1);
  }
  return { name: name.toUpperCase(), params: p, value };
}

// Upcoming events sorted by start: [{ start, end, summary, allDay }]
// `limit` keeps the list short; events older than `from` are dropped.
function upcoming(text, from = Date.now(), limit = 10) {
  const lines = unfold(text).split('\n');
  const out = [];
  let ev = null;
  const flush = () => {
    if (ev && ev.start !== null && ev.start >= from) out.push(ev);
    ev = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (line === 'BEGIN:VEVENT') {
      ev = { start: null, end: null, summary: '', allDay: false };
      continue;
    }
    if (line === 'END:VEVENT') {
      flush();
      continue;
    }
    if (!ev) continue;
    const p = parseProp(line);
    if (!p) continue;
    if (p.name === 'DTSTART') {
      ev.start = parseDate(p.value);
      ev.allDay = p.params.VALUE === 'DATE' || !/T/.test(p.value);
    } else if (p.name === 'DTEND') {
      ev.end = parseDate(p.value);
    } else if (p.name === 'SUMMARY') {
      ev.summary = unescapeText(p.value).trim();
    }
  }
  flush();
  return out.sort((a, b) => a.start - b.start).slice(0, limit);
}

module.exports = { unfold, parseDate, parseProp, upcoming };
