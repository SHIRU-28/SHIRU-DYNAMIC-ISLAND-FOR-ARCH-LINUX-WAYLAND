// Unit tests for daemon/status.js - plain node, fake probe context only.
// No real hardware, filesystem or D-Bus is touched.
const test = require('node:test');
const assert = require('node:assert');
const { SOURCE_NAMES, _snapshot } = require('../daemon/status');

function ctx (over) {
  return Object.assign({
    env: {},
    uid: 1000,
    homedir: '/home/u',
    exists: () => false,
    isDir: () => false,
    list: () => [],
    read: () => '',
    which: () => '',
  }, over || {});
}

// A context where every probe finds its source.
function fullCtx () {
  return ctx({
    env: { DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus', DISPLAY: ':0' },
    exists: (p) => p === '/run/user/1000/bus' || p === '/dev/dri' || p === '/sys/class/power_supply' || p === '/sys/class/net/wlan0/wireless' || p === '/tmp/cal.ics',
    list: (p) => {
      if (p === '/sys/class/power_supply') return ['BAT0'];
      if (p === '/sys/class/net') return ['lo', 'wlan0', 'eth0'];
      if (p === '/sys/class/bluetooth') return ['hci0'];
      if (p === '/sys/class/hwmon') return ['hwmon0'];
      if (p === '/sys/class/hwmon/hwmon0') return ['temp1_input', 'name'];
      if (p === '/dev') return ['video0', 'null'];
      return [];
    },
    read: (p) => {
      if (p === '/sys/class/power_supply/BAT0/type') return 'Battery\n';
      if (p === '/proc/asound/cards') return ' 0 [PCH]: HDA-Intel\n';
      if (p === '/proc/mounts') return '/dev/nvme0n1p2 / ext4 rw 0 0\n';
      return '';
    },
    which: (bin) => (['pactl', 'checkupdates', 'nmcli', 'upower'].includes(bin) ? '/usr/bin/' + bin : ''),
  });
}

test('every source is named once and always present', () => {
  const { sources, overall } = _snapshot({}, ctx());
  assert.deepStrictEqual(Object.keys(sources), [...SOURCE_NAMES]);
  assert.strictEqual(overall, 'unavailable');
  for (const name of SOURCE_NAMES) {
    assert.ok(['ok', 'unavailable', 'error'].includes(sources[name].state), name + ' has a known state');
    assert.strictEqual(typeof sources[name].detail, 'string', name + ' has a detail');
  }
});

test('missing sources are unavailable with a reason, never fake zeros', () => {
  const { sources } = _snapshot({}, ctx());
  assert.strictEqual(sources.battery.state, 'unavailable');
  assert.match(sources.battery.detail, /no battery/);
  assert.strictEqual(sources.bluetooth.state, 'unavailable');
  assert.strictEqual(sources.sensors.state, 'unavailable');
  assert.strictEqual(sources.calendar.state, 'unavailable');
  assert.match(sources.calendar.detail, /no calendar file/);
});

test('present sources are ok', () => {
  const { sources, overall } = _snapshot({ calendar: { icsPath: '/tmp/cal.ics' } }, fullCtx());
  for (const name of SOURCE_NAMES) assert.strictEqual(sources[name].state, 'ok', name + ' should be ok: ' + sources[name].detail);
  assert.strictEqual(overall, 'ok');
});

test('a configured calendar file that is missing is an error, not ok', () => {
  const s = { calendar: { icsPath: '/tmp/nope.ics' } };
  const { sources } = _snapshot(s, fullCtx());
  assert.strictEqual(sources.calendar.state, 'error');
  assert.match(sources.calendar.detail, /not found/);
});

test('a throwing probe only errors that source', () => {
  const c = fullCtx();
  c.list = (p) => {
    if (p === '/sys/class/power_supply') throw new Error('boom');
    return fullCtx().list(p);
  };
  const { sources } = _snapshot({}, c);
  assert.strictEqual(sources.battery.state, 'error');
  assert.match(sources.battery.detail, /boom/);
  assert.strictEqual(sources.audio.state, 'ok');
});

test('daemon reports override a probe and keep their own state', () => {
  const { sources } = _snapshot({}, fullCtx(), {
    mpris: { state: 'error', detail: 'no player' },
    bluetooth: { state: 'unavailable', detail: 'adapter off' },
  });
  assert.deepStrictEqual(sources.mpris, { state: 'error', detail: 'no player' });
  assert.deepStrictEqual(sources.bluetooth, { state: 'unavailable', detail: 'adapter off' });
});

test('overall is partial when only some sources work', () => {
  const { overall } = _snapshot({}, ctx({ which: () => '/usr/bin/pactl' }));
  assert.strictEqual(overall, 'partial');
});
