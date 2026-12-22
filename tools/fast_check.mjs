#!/usr/bin/env node
/**
 * Sub-second foreground quality check for rapid UI/gameplay iteration.
 * - Static checks: CSS brace balance, pure src/core/ boundary, forbidden inspector copy.
 * - Fast syntax/parse verification via esbuild on modified TS files (or src/main.ts).
 * - Pass --typecheck for incremental tsc --noEmit (cached on VM local ext4).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { transformSync } from 'esbuild';

const t0 = Date.now();
const ROOT = process.cwd();
const errors = [];

// 1. CSS brace balance check on src/style.css
{
  const cssPath = path.join(ROOT, 'src', 'style.css');
  const raw = fs.readFileSync(cssPath, 'utf8');
  const stripped = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, '""');
  let depth = 0;
  let minDepth = 0;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth < minDepth) minDepth = depth;
    }
  }
  if (depth !== 0 || minDepth < 0) {
    errors.push(`src/style.css has unbalanced braces (final depth=${depth}, min=${minDepth})`);
  }
}

// 2. Pure src/core/ architecture boundary (no three or Capacitor imports)
{
  const coreDir = path.join(ROOT, 'src', 'core');
  const forbiddenImport = /^\s*import\s+[^;]*from\s+['"](?:three(?:\/[^'"]*)?|@capacitor\/[^'"]*)['"]/m;
  for (const entry of fs.readdirSync(coreDir)) {
    if (!entry.endsWith('.ts')) continue;
    const text = fs.readFileSync(path.join(coreDir, entry), 'utf8');
    if (forbiddenImport.test(text)) {
      errors.push(`src/core/${entry} imports forbidden renderer/Capacitor module`);
    }
  }
}

// 3. Forbidden "Ready" label copy in sideInspector.ts
{
  const inspPath = path.join(ROOT, 'src', 'ui', 'sideInspector.ts');
  const text = fs.readFileSync(inspPath, 'utf8');
  if (/>\s*Ready\b/i.test(text) || /['"`]Ready['"`]/.test(text)) {
    errors.push('src/ui/sideInspector.ts contains forbidden user-facing "Ready" label copy');
  }
}

if (errors.length > 0) {
  for (const err of errors) console.error(`[fast-check] FAIL: ${err}`);
  process.exit(1);
}

// 4. Instant TS syntax & transform check via esbuild on modified .ts files (or src/main.ts)
{
  let tsTargets = [];
  try {
    const status = execFileSync('git', ['status', '--porcelain', 'src/', 'worker/'], { cwd: ROOT, encoding: 'utf8' });
    tsTargets = status
      .split('\n')
      .map((line) => line.slice(3).trim())
      .filter((p) => p.endsWith('.ts') && fs.existsSync(path.join(ROOT, p)));
  } catch {
    tsTargets = [];
  }
  if (tsTargets.length === 0) tsTargets = ['src/main.ts'];

  for (const rel of tsTargets) {
    try {
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      transformSync(code, { loader: 'ts', sourcefile: rel });
    } catch (err) {
      console.error(`[fast-check] TS parse FAIL in ${rel}:`, err instanceof Error ? err.message : err);
      process.exit(1);
    }
  }
}

// 5. Optional incremental TypeScript typecheck (--typecheck; heavy checks run in background-qa)
const runTypecheck = process.argv.includes('--typecheck');
if (runTypecheck) {
  const CACHE_DIR = path.join(os.homedir(), '.cache', 'trade-frontier');
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const tscBin = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  const clientBuildInfo = path.join(CACHE_DIR, 'client.tsbuildinfo');
  try {
    execFileSync(
      process.execPath,
      [tscBin, '--noEmit', '--incremental', '--tsBuildInfoFile', clientBuildInfo],
      { cwd: ROOT, stdio: 'inherit' },
    );
  } catch {
    process.exit(1);
  }
}

const ms = Date.now() - t0;
console.log(`[fast-check] OK (${ms}ms)${runTypecheck ? ' [+tsc]' : ''}`);
