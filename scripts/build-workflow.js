#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const workflowPath = path.join(rootDir, 'workflow.json');
const formatPath = path.join(rootDir, 'src', 'format_message.js');
const commitPath = path.join(rootDir, 'src', 'commit_state.js');

const checkOnly = process.argv.includes('--check');

const wf = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
const formatCode = fs.readFileSync(formatPath, 'utf8');
const commitCode = fs.readFileSync(commitPath, 'utf8');

const formatNode = wf.nodes.find(n => n.name === 'Format Message');
const commitNode = wf.nodes.find(n => n.name === 'Commit State');

if (!formatNode || !commitNode) {
  console.error('Could not find "Format Message" or "Commit State" node in workflow.json');
  process.exit(1);
}

if (checkOnly) {
  const diffs = [];
  if (formatNode.parameters.jsCode !== formatCode) {
    diffs.push('Format Message jsCode differs from src/format_message.js');
  }
  if (commitNode.parameters.jsCode !== commitCode) {
    diffs.push('Commit State jsCode differs from src/commit_state.js');
  }
  if (diffs.length > 0) {
    console.error('Workflow sync check failed:\n - ' + diffs.join('\n - '));
    console.error('Run: npm run build');
    process.exit(1);
  }
  console.log('workflow.json is in sync with src/*.js');
  process.exit(0);
}

formatNode.parameters.jsCode = formatCode;
commitNode.parameters.jsCode = commitCode;
fs.writeFileSync(workflowPath, JSON.stringify(wf, null, 2) + '\n', 'utf8');
console.log('Updated workflow.json from src/format_message.js and src/commit_state.js');
