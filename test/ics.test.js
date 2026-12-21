// Unit tests for the iCalendar reader - plain node:test, no electron.
const test = require('node:test');
const assert = require('node:assert');
const { upcoming, parseDate, unfold } = require('../daemon/ics');

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:1@x',
  'DTSTART;TZID=Europe/Berlin:20260615T100000',
  'DTEND;TZID=Europe/Berlin:20260615T110000',
  'SUMMARY:Launch review',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:2@x',
  'DTSTART:20260615T123000',
  'SUMMARY:Lunch with Sam',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:3@x',
  'DTSTART;VALUE=DATE:20260616',
  'SUMMARY:Design sync with a very long title that is folded',
  '  across two lines',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:4@x',
  'DTSTART:20200101T090000',
  'SUMMARY:Old event',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('upcoming events are parsed, unfolded, sorted and filtered', () => {
  const from = new Date(2026, 5, 15, 0, 0, 0).getTime();
  const events = upcoming(ICS, from);
  assert.deepStrictEqual(events.map((e) => e.summary), [
    'Launch review',
    'Lunch with Sam',
    'Design sync with a very long title that is folded across two lines',
  ]);
  assert.strictEqual(events[0].start, new Date(2026, 5, 15, 10, 0, 0).getTime());
  assert.strictEqual(events[2].allDay, true);
});

test('limit and bad input are safe', () => {
  const from = new Date(2026, 5, 15, 0, 0, 0).getTime();
  assert.strictEqual(upcoming(ICS, from, 1).length, 1);
  assert.deepStrictEqual(upcoming('not an ics', from), []);
  assert.deepStrictEqual(upcoming('', from), []);
  assert.strictEqual(parseDate('garbage'), null);
  assert.strictEqual(unfold('A:1\r\n 2'), 'A:12');
});
