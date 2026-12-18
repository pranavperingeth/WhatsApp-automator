const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const formatCode = fs.readFileSync(path.join(rootDir, 'src', 'format_message.js'), 'utf8');
const commitCode = fs.readFileSync(path.join(rootDir, 'src', 'commit_state.js'), 'utf8');

function runCode(code, { nowMs, staticData, nodes = {}, mode = 'trigger', env = {}, inputItems = [] }) {
  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length > 0) {
        super(...args);
      } else {
        super(nowMs);
      }
    }
    static now() {
      return nowMs;
    }
  };

  const $getWorkflowStaticData = () => staticData;
  const $ = name => ({
    first: () => {
      if (!(name in nodes)) {
        throw new Error(`Node "${name}" has not been executed`);
      }
      return { json: nodes[name] };
    }
  });
  const $execution = { mode };
  const $env = env;
  const $input = { all: () => inputItems };

  const fn = new Function('$getWorkflowStaticData', '$', '$execution', '$env', '$input', 'Date', code);
  return fn($getWorkflowStaticData, $, $execution, $env, $input, FakeDate);
}

function isoToEpoch(iso) {
  return Math.floor(Date.parse(iso) / 1000);
}

function simulate({
  startIso,
  days,
  stepMin = 15,
  offsetMin = 0,
  cf = [],
  lc = [],
  sendFails = () => false,
  cfDown = () => false,
  lcDown = () => false,
  env = { WHATSAPP_GROUP_JID: '120363000000000001@g.us' },
  initialStaticData
}) {
  const staticData = initialStaticData || {};
  const messages = [];
  const startMs = Date.parse(startIso);
  const endMs = startMs + days * 86400 * 1000;
  const stepMs = stepMin * 60 * 1000;

  for (let tMs = startMs + offsetMin * 60 * 1000; tMs < endMs; tMs += stepMs) {
    const t = Math.floor(tMs / 1000);
    const cfList = typeof cf === 'function' ? cf(t) : cf;
    const lcList = typeof lc === 'function' ? lc(t) : lc;

    const cfJson = cfDown(t)
      ? { error: { message: 'Codeforces down' } }
      : {
          status: 'OK',
          result: cfList.map(c => ({
            id: c.id,
            name: c.name,
            startTimeSeconds: c.start,
            durationSeconds: c.dur,
            phase: t < c.start ? 'BEFORE' : t < c.start + c.dur ? 'CODING' : 'FINISHED'
          }))
        };

    const lcJson = lcDown(t)
      ? { error: { message: 'LeetCode down' } }
      : {
          data: {
            topTwoContests: lcList
              .filter(c => c.start + c.dur > t)
              .sort((a, b) => a.start - b.start)
              .slice(0, 2)
              .map(c => ({
                title: c.name,
                titleSlug: c.slug,
                startTime: c.start,
                duration: c.dur
              }))
          }
        };

    const nodes = {
      'Fetch Codeforces': cfJson,
      'Fetch LeetCode': lcJson
    };

    const out = runCode(formatCode, {
      nowMs: tMs,
      staticData,
      nodes,
      mode: 'trigger',
      env
    });

    if (Array.isArray(out) && out.length > 0) {
      const msg = out[0].json.message;
      const target = out[0].json.target;
      if (!sendFails(t, out[0].json)) {
        messages.push({ t, text: msg, target });
        runCode(commitCode, {
          nowMs: tMs,
          staticData,
          nodes: { ...nodes, 'Format Message': out[0].json },
          mode: 'trigger',
          env,
          inputItems: out
        });
      }
    }
  }

  return { messages, staticData };
}

module.exports = {
  formatCode,
  commitCode,
  runCode,
  isoToEpoch,
  simulate
};
