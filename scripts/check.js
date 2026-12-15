#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'archive', 'outputs', 'data', 'backups', '.scratch', 'dist', 'build']);

function collectFiles(dir, predicate, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, predicate, results);
    } else if (entry.isFile() && predicate(full, entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function runSyntaxChecks() {
  const jsFiles = [path.join(ROOT, 'server.js')].filter(f => fs.existsSync(f));
  for (const dir of ['src', 'public', 'scripts', 'test']) {
    collectFiles(path.join(ROOT, dir), (_, name) => /\.(?:js|cjs)$/.test(name), jsFiles);
  }

  let checked = 0;
  for (const file of jsFiles) {
    const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf-8' });
    if (res.status !== 0) {
      console.error(`Syntax error in ${path.relative(ROOT, file)}:\n${res.stderr || res.stdout}`);
      process.exit(1);
    }
    checked++;
  }
  console.log(`[check] Syntax verified for ${checked} JS/CJS files.`);
}

function runHygieneScan() {
  const scanFiles = [];
  for (const top of ['server.js', '.env.example', 'package.json', 'README.md', 'README.zh-CN.md', 'ARCHITECTURE.md', 'SECURITY_CONFIG_NOTE.md', 'Apple-Health-快捷指令接入指南.md', '付款模块接入说明-2026-10-16.md', '通知优先记账接入-2026-10-16.md']) {
    const full = path.join(ROOT, top);
    if (fs.existsSync(full)) scanFiles.push(full);
  }
  for (const dir of ['src', 'public', 'scripts', 'ios_app', '.github']) {
    collectFiles(
      path.join(ROOT, dir),
      (_, name) => /\.(?:js|cjs|html|css|swift|yml|yaml|ps1|sh|md|json|plist)$/i.test(name),
      scanFiles
    );
  }

  const forbidden = [
    { name: 'hardcoded API key', regex: /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/ },
    { name: 'private key block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { name: 'hardcoded non-local IP URL', regex: /https?:\/\/(?!127\.0\.0\.1\b|0\.0\.0\.0\b|192\.0\.2\.\d+\b)\d{1,3}(?:\.\d{1,3}){3}/ },
    { name: 'hardcoded personal Gmail address', regex: /\b(?!(?:your|example|test|demo|user)[._-]?)[A-Za-z0-9._%+-]+@gmail\.com\b/i }
  ];

  const violations = [];
  for (const file of scanFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (rel === 'scripts/check.js') continue;
    const text = fs.readFileSync(file, 'utf-8');
    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const rule of forbidden) {
        if (rule.regex.test(line)) {
          violations.push(`${rel}:${idx + 1} (${rule.name})`);
        }
      }
    });
  }

  if (violations.length > 0) {
    console.error('[check] OSS hygiene check failed with violations:');
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }
  console.log(`[check] OSS hygiene scan passed across ${scanFiles.length} source & config files.`);
}

runSyntaxChecks();
runHygieneScan();
