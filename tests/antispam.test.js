const test = require('node:test');
const assert = require('node:assert/strict');
const { formatCode, commitCode, runCode, isoToEpoch, simulate } = require('./harness');

const START_ISO = '2026-12-21T00:00:00+05:30'; // Monday
const GROUP_A = '120363000000000001@g.us';
const GROUP_B = '120363000000000002@g.us';

function baseFixtures() {
  const cf = [
    { id: 2010, name: 'Codeforces Round 1010 (Div. 2)', start: isoToEpoch('2026-12-22T20:05:00+05:30'), dur: 7200 },
    { id: 2011, name: 'Codeforces Round 1011 (Div. 1)', start: isoToEpoch('2026-12-24T20:05:00+05:30'), dur: 7200 },
    { id: 2012, name: 'Codeforces Round 1011 (Div. 2)', start: isoToEpoch('2026-12-24T20:05:00+05:30'), dur: 7200 },
    { id: 2013, name: 'Codeforces Round 1012 (Div. 2)', start: isoToEpoch('2026-12-26T20:05:00+05:30'), dur: 7200 },
    { id: 2014, name: 'Educational Codeforces Round 180', start: isoToEpoch('2026-12-29T20:05:00+05:30'), dur: 7200 },
    { id: 2015, name: 'Codeforces Hello 2027', start: isoToEpoch('2027-01-01T20:05:00+05:30'), dur: 7200 }
  ];
  const lc = [
    { slug: 'biweekly-contest-199', name: 'Biweekly Contest 199', start: isoToEpoch('2026-12-26T20:00:00+05:30'), dur: 5400 },
    { slug: 'weekly-contest-534', name: 'Weekly Contest 534', start: isoToEpoch('2026-12-27T08:00:00+05:30'), dur: 5400 },
    { slug: 'weekly-contest-535', name: 'Weekly Contest 535', start: isoToEpoch('2027-01-03T08:00:00+05:30'), dur: 5400 }
  ];
  return { cf, lc };
}

function istParts(epoch) {
  const fmt = Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false
  });
  const parts = fmt.formatToParts(new Date(epoch * 1000));
  const get = t => parts.find(p => p.type === t)?.value ?? '';
  const rawHour = parseInt(get('hour'), 10);
  return {
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: parseInt(get('minute'), 10),
    weekday: get('weekday')
  };
}

test('1. Each contest gets exactly one siren, sent 50-65 min before start (offsetMin 0 and 7)', () => {
  for (const offsetMin of [0, 7]) {
    const { cf, lc } = baseFixtures();
    const { messages } = simulate({ startIso: START_ISO, days: 14, offsetMin, cf, lc });
    const sirens = messages.filter(m => m.text.includes('CONTEST STARTING SOON!'));
    const allContests = [...cf, ...lc];

    for (const c of allContests) {
      const hits = sirens.filter(m => m.text.includes(c.name));
      assert.equal(hits.length, 1, `Expected 1 siren for ${c.name} at offsetMin=${offsetMin}, got ${hits.length}`);
      const minsBefore = (c.start - hits[0].t) / 60;
      assert.ok(
        minsBefore >= 50 && minsBefore <= 65,
        `Expected ${c.name} siren 50-65m before start at offsetMin=${offsetMin}, got ${minsBefore}m`
      );
    }
  }
});

test('2. Today alert fires once per contest at first run >= 08:00 IST, bundling same-day contests', () => {
  const { cf, lc } = baseFixtures();
  const { messages } = simulate({ startIso: START_ISO, days: 14, cf, lc });
  const todays = messages.filter(m => m.text.includes('Contests Happening Today!'));

  // Expect 5 contest days with >= 08:00 contests: Dec 22, Dec 24 (bundled 2), Dec 26 (bundled 2), Dec 29, Jan 1
  // (Dec 27 & Jan 3 are 08:00 IST LC Weekly, handled by 07:00 siren)
  assert.equal(todays.length, 5);

  for (const m of todays) {
    const p = istParts(m.t);
    assert.equal(p.hour, 8);
    assert.equal(p.minute, 0);
  }

  const dec24 = todays.find(m => istParts(m.t).dateStr === '2026-12-24');
  assert.ok(dec24.text.includes('Codeforces Round 1011 (Div. 1)'));
  assert.ok(dec24.text.includes('Codeforces Round 1011 (Div. 2)'));

  const dec26 = todays.find(m => istParts(m.t).dateStr === '2026-12-26');
  assert.ok(dec26.text.includes('Biweekly Contest 199'));
  assert.ok(dec26.text.includes('Codeforces Round 1012 (Div. 2)'));

  // Verify every non-08:00 contest appears in exactly one Today alert
  for (const c of [...cf, ...lc].filter(x => x.slug !== 'weekly-contest-534' && x.slug !== 'weekly-contest-535')) {
    const hits = todays.filter(m => m.text.includes(c.name));
    assert.equal(hits.length, 1, `Expected 1 Today alert for ${c.name}, got ${hits.length}`);
  }
});

test('3. Sunday 08:00 LC contest gets siren at ~07:00 and no separate Today alert afterwards', () => {
  const { cf, lc } = baseFixtures();
  const { messages } = simulate({ startIso: START_ISO, days: 14, cf, lc });

  for (const dateStr of ['2026-12-27', '2027-01-03']) {
    const dayMsgs = messages.filter(m => istParts(m.t).dateStr === dateStr);
    assert.equal(dayMsgs.length, 1, `Expected only 1 message on ${dateStr}`);
    assert.ok(dayMsgs[0].text.includes('CONTEST STARTING SOON!'));
    assert.equal(istParts(dayMsgs[0].t).hour, 7);
    assert.equal(dayMsgs.filter(m => m.text.includes('Contests Happening Today!')).length, 0);
  }
});

test('4. Over 14 days: exactly 4 weekly overviews, only on Mon/Thu at first run >= 18:00 IST', () => {
  const { cf, lc } = baseFixtures();
  const { messages } = simulate({ startIso: START_ISO, days: 14, cf, lc });
  const weeklies = messages.filter(m => m.text.includes('Weekly Contest Overview'));

  assert.equal(weeklies.length, 4);
  const expectedDates = ['2026-12-21', '2026-12-24', '2026-12-28', '2026-12-31'];
  assert.deepEqual(
    weeklies.map(m => istParts(m.t).dateStr),
    expectedDates
  );
  for (const w of weeklies) {
    const p = istParts(w.t);
    assert.ok(['Mon', 'Thu'].includes(p.weekday));
    assert.equal(p.hour, 18);
    assert.equal(p.minute, 0);
  }
});

test('5. Send failure on first siren opportunity retries and delivers once >= 50 min before start', () => {
  const { cf, lc } = baseFixtures();
  const targetStart = cf[0].start; // 2026-12-22 20:05 IST -> first siren at 19:00 (65m before)
  let failedOnce = false;

  const { messages } = simulate({
    startIso: START_ISO,
    days: 3,
    offsetMin: 0,
    cf,
    lc,
    sendFails: t => {
      if (targetStart - t === 65 * 60 && !failedOnce) {
        failedOnce = true;
        return true;
      }
      return false;
    }
  });

  assert.equal(failedOnce, true);
  const sirens = messages.filter(m => m.text.includes('CONTEST STARTING SOON!') && m.text.includes(cf[0].name));
  assert.equal(sirens.length, 1);
  const minsBefore = (targetStart - sirens[0].t) / 60;
  assert.equal(minsBefore, 50);
  assert.ok(minsBefore >= 50);
});

test('6. Degraded weekly after 21:00 if one source down; no weekly if both down', () => {
  const { cf, lc } = baseFixtures();

  // Case A: LC down all of Monday evening (Dec 21 17:00 - 23:59 IST)
  const monStart = isoToEpoch('2026-12-21T17:00:00+05:30');
  const monEnd = isoToEpoch('2026-12-22T00:00:00+05:30');
  const resA = simulate({
    startIso: START_ISO,
    days: 2,
    cf,
    lc,
    lcDown: t => t >= monStart && t < monEnd
  });
  const weekliesA = resA.messages.filter(m => m.text.includes('Weekly Contest Overview'));
  assert.equal(weekliesA.length, 1);
  assert.equal(istParts(weekliesA[0].t).hour, 21);
  assert.equal(istParts(weekliesA[0].t).minute, 0);
  assert.ok(weekliesA[0].text.includes('⚠️ _LeetCode data unavailable right now._'));

  // Case B: Both CF and LC down all of Monday evening
  const resB = simulate({
    startIso: START_ISO,
    days: 2,
    cf,
    lc,
    cfDown: t => t >= monStart && t < monEnd,
    lcDown: t => t >= monStart && t < monEnd
  });
  const weekliesB = resB.messages.filter(m => m.text.includes('Weekly Contest Overview'));
  assert.equal(weekliesB.length, 0);
});

test('7. Daily cap: 20 contests at distinct times in one day yield <= 8 messages in any rolling 24h', () => {
  const cf = [];
  const base = isoToEpoch('2026-12-22T09:00:00+05:30');
  for (let i = 0; i < 20; i++) {
    cf.push({
      id: 3000 + i,
      name: `Spam Contest ${i + 1}`,
      start: base + i * 3600, // 09:00, 10:00, ..., 04:00 next day
      dur: 1800
    });
  }

  const { messages } = simulate({ startIso: '2026-12-22T00:00:00+05:30', days: 3, cf, lc: [] });
  assert.ok(messages.length > 0);
  for (let i = 0; i < messages.length; i++) {
    const windowMsgs = messages.filter(m => m.t >= messages[i].t && m.t < messages[i].t + 86400);
    assert.ok(windowMsgs.length <= 8, `Expected <= 8 messages in 24h window, got ${windowMsgs.length}`);
  }
});

test('8. Debounce: two runs 30s apart cause the second run to return []', () => {
  const staticData = {};
  const { cf, lc } = baseFixtures();
  const t0 = isoToEpoch('2026-12-22T08:00:00+05:30');
  const nodes = {
    'Fetch Codeforces': {
      status: 'OK',
      result: cf.map(c => ({ id: c.id, name: c.name, startTimeSeconds: c.start, durationSeconds: c.dur, phase: 'BEFORE' }))
    },
    'Fetch LeetCode': {
      data: { topTwoContests: lc.map(c => ({ title: c.name, titleSlug: c.slug, startTime: c.start, duration: c.dur })) }
    }
  };

  const out1 = runCode(formatCode, {
    nowMs: t0 * 1000,
    staticData,
    nodes,
    mode: 'trigger',
    env: { WHATSAPP_GROUP_JID: GROUP_A }
  });
  assert.equal(out1.length, 1);

  const out2 = runCode(formatCode, {
    nowMs: (t0 + 30) * 1000,
    staticData,
    nodes,
    mode: 'trigger',
    env: { WHATSAPP_GROUP_JID: GROUP_A }
  });
  assert.deepEqual(out2, []);
});

test('9. Target namespacing: switching WHATSAPP_GROUP_JID to B sends Today alert to B without touching A state', () => {
  const { cf, lc } = baseFixtures();
  const staticData = {};
  const tMs = Date.parse('2026-12-22T08:00:00+05:30');
  const nodes = {
    'Fetch Codeforces': {
      status: 'OK',
      result: cf.map(c => ({ id: c.id, name: c.name, startTimeSeconds: c.start, durationSeconds: c.dur, phase: 'BEFORE' }))
    },
    'Fetch LeetCode': {
      data: { topTwoContests: [] }
    }
  };

  const outA = runCode(formatCode, { nowMs: tMs, staticData, nodes, env: { WHATSAPP_GROUP_JID: GROUP_A } });
  assert.equal(outA.length, 1);
  runCode(commitCode, {
    nowMs: tMs,
    staticData,
    nodes: { ...nodes, 'Format Message': outA[0].json },
    env: { WHATSAPP_GROUP_JID: GROUP_A },
    inputItems: outA
  });

  const snapshotA = JSON.stringify(staticData.targets[GROUP_A]);

  // Run 2 minutes later (past debounce) for GROUP_B
  const outB = runCode(formatCode, {
    nowMs: tMs + 120 * 1000,
    staticData,
    nodes,
    env: { WHATSAPP_GROUP_JID: GROUP_B }
  });
  assert.equal(outB.length, 1);
  assert.equal(outB[0].json.target, GROUP_B);
  assert.ok(outB[0].json.message.includes('Contests Happening Today!'));

  runCode(commitCode, {
    nowMs: tMs + 120 * 1000,
    staticData,
    nodes: { ...nodes, 'Format Message': outB[0].json },
    env: { WHATSAPP_GROUP_JID: GROUP_B },
    inputItems: outB
  });

  assert.equal(JSON.stringify(staticData.targets[GROUP_A]), snapshotA);
  assert.ok(staticData.targets[GROUP_B].todaySent['cf:2010']);
});

test('10. Manual mode returns message but leaves staticData without targets or lastRunStartedAt', () => {
  const staticData = {};
  const { cf } = baseFixtures();
  const tMs = Date.parse('2026-12-22T08:00:00+05:30');
  const nodes = {
    'Fetch Codeforces': {
      status: 'OK',
      result: cf.map(c => ({ id: c.id, name: c.name, startTimeSeconds: c.start, durationSeconds: c.dur, phase: 'BEFORE' }))
    },
    'Fetch LeetCode': { data: { topTwoContests: [] } }
  };

  const out = runCode(formatCode, {
    nowMs: tMs,
    staticData,
    nodes,
    mode: 'manual',
    env: { WHATSAPP_GROUP_JID: GROUP_A }
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].json.pendingState, null);

  runCode(commitCode, {
    nowMs: tMs,
    staticData,
    nodes: { ...nodes, 'Format Message': out[0].json },
    mode: 'manual',
    env: { WHATSAPP_GROUP_JID: GROUP_A },
    inputItems: out
  });

  assert.equal(staticData.targets, undefined);
  assert.equal(staticData.lastRunStartedAt, undefined);
});

test('11. Self-test returns message starting with 🧪 and leaves staticData unchanged', () => {
  const staticData = { targets: { [GROUP_A]: { sent1h: { 'cf:1': 1234 } } } };
  const before = JSON.stringify(staticData);
  const { cf, lc } = baseFixtures();
  const tMs = Date.parse('2026-12-22T08:00:00+05:30');
  const nodes = {
    'Fetch Codeforces': {
      status: 'OK',
      result: cf.map(c => ({ id: c.id, name: c.name, startTimeSeconds: c.start, durationSeconds: c.dur, phase: 'BEFORE' }))
    },
    'Fetch LeetCode': {
      data: { topTwoContests: lc.map(c => ({ title: c.name, titleSlug: c.slug, startTime: c.start, duration: c.dur })) }
    },
    'Wake Listener Webhook': { body: { selftest: true } }
  };

  const out = runCode(formatCode, {
    nowMs: tMs,
    staticData,
    nodes,
    mode: 'webhook',
    env: { WHATSAPP_GROUP_JID: GROUP_A }
  });
  assert.equal(out.length, 1);
  assert.ok(out[0].json.message.startsWith('🧪'));
  assert.equal(out[0].json.pendingState, null);

  runCode(commitCode, {
    nowMs: tMs,
    staticData,
    nodes: { ...nodes, 'Format Message': out[0].json },
    mode: 'webhook',
    env: { WHATSAPP_GROUP_JID: GROUP_A },
    inputItems: out
  });

  assert.equal(JSON.stringify(staticData), before);
});

test('12. Missing or invalid WHATSAPP_GROUP_JID throws error containing WHATSAPP_GROUP_JID', () => {
  for (const badEnv of [{}, { WHATSAPP_GROUP_JID: '' }, { WHATSAPP_GROUP_JID: 'invalid-jid' }]) {
    assert.throws(
      () =>
        runCode(formatCode, {
          nowMs: Date.parse('2026-12-22T08:00:00+05:30'),
          staticData: {},
          nodes: { 'Fetch Codeforces': { status: 'OK', result: [] }, 'Fetch LeetCode': { data: { topTwoContests: [] } } },
          env: badEnv
        }),
      /WHATSAPP_GROUP_JID/
    );
  }
});

test('13. After 14-day simulation, every value in sent1h and todaySent is > endTime - 3 days', () => {
  const { cf, lc } = baseFixtures();
  const { staticData } = simulate({ startIso: START_ISO, days: 14, cf, lc });
  const simEndSec = isoToEpoch(START_ISO) + 14 * 86400;
  const st = staticData.targets[GROUP_A];

  for (const [k, v] of Object.entries(st.sent1h)) {
    assert.ok(v > simEndSec - 3 * 86400, `sent1h[${k}]=${v} was not pruned`);
  }
  for (const [k, v] of Object.entries(st.todaySent)) {
    assert.ok(v > simEndSec - 3 * 86400, `todaySent[${k}]=${v} was not pruned`);
  }
});

test('14. Rescheduled contest (+10 min after Today alert) triggers no second Today alert and exactly 1 siren', () => {
  const origStart = isoToEpoch('2026-12-22T20:05:00+05:30');
  const shiftAt = isoToEpoch('2026-12-22T12:00:00+05:30');
  const cfFn = t => [
    {
      id: 2099,
      name: 'Codeforces Rescheduled Round',
      start: t >= shiftAt ? origStart + 600 : origStart,
      dur: 7200
    }
  ];

  const { messages } = simulate({
    startIso: '2026-12-22T00:00:00+05:30',
    days: 1,
    cf: cfFn,
    lc: []
  });

  const todays = messages.filter(m => m.text.includes('Contests Happening Today!'));
  const sirens = messages.filter(m => m.text.includes('CONTEST STARTING SOON!'));
  assert.equal(todays.length, 1);
  assert.equal(sirens.length, 1);
});
