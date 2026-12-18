const SIREN_WINDOW_MIN = 65;
const TODAY_ALERT_HOUR = 8;
const WEEKLY_DAYS = [1, 4]; // Monday=1, Thursday=4
const WEEKLY_HOUR = 18;
const WEEKLY_DEGRADED_HOUR = 21;
const WEEKLY_LOOKAHEAD_DAYS = 7;
const MAX_MESSAGES_PER_24H = 8;
const DEBOUNCE_SEC = 60;
const TWO_HOURS = 7200;

const root = $getWorkflowStaticData('global');
const isManual = $execution.mode === 'manual';
const target = String($env.WHATSAPP_GROUP_JID || '').trim();

if (!/^[0-9-]+@g\.us$/.test(target)) {
  throw new Error(
    'WHATSAPP_GROUP_JID env var is missing or invalid (expected 1203630...@g.us). Set it in .env and run: docker compose up -d n8n'
  );
}

const now = Math.floor(Date.now() / 1000);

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
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const rawHour = parseInt(get('hour'), 10);
  return {
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    hour: rawHour === 24 ? 0 : rawHour,
    day: dayNames.indexOf(get('weekday'))
  };
}

function istTime(epoch) {
  return (
    Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    }).format(new Date(epoch * 1000)) + ' IST'
  );
}

function istDayTime(epoch) {
  return (
    Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    }).format(new Date(epoch * 1000)) + ' IST'
  );
}

function timeRemaining(startTime) {
  const diff = startTime - now;
  if (diff <= 0) return 'ongoing';
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  if (days > 0) {
    return hours > 0 ? `in ${days}d ${hours}h` : `in ${days} day${days > 1 ? 's' : ''}`;
  }
  if (hours === 0) return `in ${mins} minute${mins !== 1 ? 's' : ''}`;
  if (mins === 0) return `in ${hours} hour${hours > 1 ? 's' : ''}`;
  return `in ${hours}h ${mins}m`;
}

function duration(seconds) {
  const days = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (days > 0) return h > 0 ? `${days}d ${h}h` : `${days} day${days > 1 ? 's' : ''}`;
  if (m === 0) return `${h} hour${h > 1 ? 's' : ''}`;
  return `${h}h ${m}m`;
}

const cfRaw = $('Fetch Codeforces').first()?.json;
const lcRaw = $('Fetch LeetCode').first()?.json;

const cfOk = !cfRaw?.error && cfRaw?.status === 'OK' && Array.isArray(cfRaw?.result);
const lcOk = !lcRaw?.error && !lcRaw?.errors && Array.isArray(lcRaw?.data?.topTwoContests);

const cfData = cfOk ? cfRaw.result : [];
const lcData = lcOk ? lcRaw.data.topTwoContests : [];

const all = [];
for (const c of cfData) {
  if (typeof c?.startTimeSeconds === 'number' && c.startTimeSeconds > 1e9) {
    all.push({
      platform: 'Codeforces',
      id: `cf:${c.id}`,
      name: c.name,
      start: c.startTimeSeconds,
      dur: Number(c.durationSeconds) || 0,
      phase: c.phase ?? null
    });
  }
}
for (const c of lcData) {
  if (typeof c?.startTime === 'number' && c.startTime > 1e9) {
    all.push({
      platform: 'LeetCode',
      id: `lc:${c.titleSlug || `${c.title}|${c.startTime}`}`,
      name: c.title,
      start: c.startTime,
      dur: Number(c.duration) || 0,
      phase: null
    });
  }
}

const upcoming = all
  .filter(c => c.start > now && (c.phase === null || c.phase === 'BEFORE'))
  .sort((a, b) => a.start - b.start);

// Self-test bypasses debounce, cap, and state
let selftest = false;
try {
  selftest = $('Wake Listener Webhook').first()?.json?.body?.selftest === true;
} catch (e) {}

if (selftest) {
  const nextCf = upcoming.find(c => c.platform === 'Codeforces');
  const nextLc = upcoming.find(c => c.platform === 'LeetCode');
  const cfLine = cfOk
    ? `Codeforces API: OK — next: ${nextCf ? `${nextCf.name} (${istDayTime(nextCf.start)})` : 'none'}`
    : 'Codeforces API: FAILED';
  const lcLine = lcOk
    ? `LeetCode API: OK — next: ${nextLc ? `${nextLc.name} (${istDayTime(nextLc.start)})` : 'none'}`
    : 'LeetCode API: FAILED';
  const message = [
    '🧪 *Contest Bot self-test* — delivery OK',
    `🕒 ${istDayTime(now)}`,
    cfLine,
    lcLine
  ].join('\n');
  return [{ json: { message, target, pendingState: null } }];
}

// Debounce
if (root.lastRunStartedAt && now - root.lastRunStartedAt >= 0 && now - root.lastRunStartedAt < DEBOUNCE_SEC) {
  return [];
}
if (!isManual) {
  root.lastRunStartedAt = now;
}

// Per-target state (read-only here; Commit State persists after Send WhatsApp succeeds)
const st = (root.targets && root.targets[target]) || {};
const sent1h = st.sent1h || {};
const todaySent = st.todaySent || {};
const sentLog = Array.isArray(st.sentLog) ? st.sentLog : [];

// Daily cap
if (sentLog.filter(t => now - t < 86400).length >= MAX_MESSAGES_PER_24H) {
  return [];
}

const { dateStr: todayStr, hour: currentHour, day: currentDay } = istParts(now);

const siren = upcoming.filter(c => (c.start - now) <= SIREN_WINDOW_MIN * 60 && !sent1h[c.id]);
const sirenIds = new Set(siren.map(c => c.id));

const today = currentHour >= TODAY_ALERT_HOUR
  ? all
      .filter(
        c =>
          (c.phase === null || c.phase === 'BEFORE' || c.phase === 'CODING') &&
          c.start - now > -TWO_HOURS &&
          istParts(c.start).dateStr === todayStr &&
          !todaySent[c.id] &&
          !sirenIds.has(c.id)
      )
      .sort((a, b) => a.start - b.start)
  : [];

let message = '';
let pending = null;

if (siren.length > 0) {
  const blocks = siren.map(
    c =>
      `🔹 *${c.platform}:* ${c.name}\n⏱️ Starts ${timeRemaining(c.start)} (${istTime(c.start)}) · ⏳ ${duration(c.dur)}`
  );
  message = `🔥 *CONTEST STARTING SOON!* 🔥\n\n${blocks.join('\n\n')}`;
  const new1h = {};
  const newToday = {};
  for (const c of siren) {
    new1h[c.id] = c.start;
    if (istParts(c.start).dateStr === todayStr) {
      newToday[c.id] = c.start;
    }
  }
  pending = { sent1h: new1h, todaySent: newToday };
} else if (today.length > 0) {
  const blocks = today.map(
    c =>
      `🔹 *Platform:* ${c.platform}\n🏆 *Contest:* ${c.name}\n⏱️ *Starts:* ${timeRemaining(c.start)} (${istTime(c.start)})\n⏳ *Duration:* ${duration(c.dur)}`
  );
  message = `🌅 *Contests Happening Today!* Good luck:\n\n${blocks.join('\n\n')}`;
  const newToday = {};
  for (const c of today) {
    newToday[c.id] = c.start;
  }
  pending = { sent1h: {}, todaySent: newToday };
} else if (WEEKLY_DAYS.includes(currentDay) && currentHour >= WEEKLY_HOUR && st.lastWeeklyDay !== todayStr) {
  const bothOk = cfOk && lcOk;
  const anyOk = cfOk || lcOk;
  if (!bothOk && !(anyOk && currentHour >= WEEKLY_DEGRADED_HOUR)) {
    return [];
  }
  const horizon = now + WEEKLY_LOOKAHEAD_DAYS * 86400;
  const list = upcoming.filter(c => c.start <= horizon).slice(0, 8);
  if (list.length === 0) {
    return [];
  }
  const blocks = list.map(
    c =>
      `🔹 *${c.platform}:* ${c.name}\n🗓️ ${istDayTime(c.start)} (${timeRemaining(c.start)}) · ⏳ ${duration(c.dur)}`
  );
  const warnings = [];
  if (!cfOk) warnings.push('⚠️ _Codeforces data unavailable right now._');
  if (!lcOk) warnings.push('⚠️ _LeetCode data unavailable right now._');
  const suffix = warnings.length > 0 ? '\n\n' + warnings.join('\n') : '';
  message = `📅 *Weekly Contest Overview*\n\n${blocks.join('\n\n')}${suffix}`;
  pending = { sent1h: {}, todaySent: {}, lastWeeklyDay: todayStr };
} else {
  return [];
}

return [
  {
    json: {
      message,
      target,
      pendingState: isManual ? null : { target, ...pending }
    }
  }
];
