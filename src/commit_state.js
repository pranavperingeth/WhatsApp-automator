if ($execution.mode === 'manual') return $input.all();

const p = $('Format Message').first().json.pendingState;
if (!p || !p.target) return $input.all();

const root = $getWorkflowStaticData('global');
const now = Math.floor(Date.now() / 1000);
const st = { ...((root.targets || {})[p.target] || {}) };

const keep = (obj, maxAge) =>
  Object.fromEntries(
    Object.entries(obj || {}).filter(([, v]) => typeof v === 'number' && v > now - maxAge)
  );

st.sent1h = keep({ ...st.sent1h, ...p.sent1h }, 2 * 86400);
st.todaySent = keep({ ...st.todaySent, ...p.todaySent }, 3 * 86400);
if (p.lastWeeklyDay) st.lastWeeklyDay = p.lastWeeklyDay;
st.sentLog = [...(st.sentLog || []).filter(t => t > now - 86400), now];

// Reassign top-level key so n8n persists staticData changes
root.targets = { ...(root.targets || {}), [p.target]: st };

// Clean up legacy root-level state keys from older versions
delete root.sent1h;
delete root.todaySent;
delete root.lastWeeklyDay;
delete root.lastOneHourAlert;
delete root.lastContestDay;

return $input.all();
