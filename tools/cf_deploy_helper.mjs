#!/usr/bin/env node
/**
 * Trade Frontier - Live Production Smoke Helper (v1.0.0)
 *
 * Usage (from repository root after 'npm run build'):
 *   node tools/cf_deploy_helper.mjs smoke [--base https://tf.senkrov.com]
 *
 * Verifies live HTML/JS/CSS bundle hashes, /api/health + D1 readiness,
 * static .glb/.webp asset byte sizes, and a throwaway register -> delete lifecycle.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BASE_URL = 'https://tf.senkrov.com';

async function cmdSmoke(args) {
  let baseUrl = DEFAULT_BASE_URL;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--base' && args[i + 1]) baseUrl = args[++i].replace(/\/+$/, '');
  }

  const distIndex = fs.readFileSync(path.resolve('dist/index.html'), 'utf8');
  const expectedRefs = [...distIndex.matchAll(/assets\/index-[A-Za-z0-9_-]+\.(?:js|css)/g)].map((m) => m[0]);
  if (expectedRefs.length < 2) {
    console.error('ERROR: Could not extract JS/CSS bundle names from dist/index.html');
    process.exit(1);
  }

  const htmlResp = await fetch(baseUrl + '/');
  const html = await htmlResp.text();
  const missingRefs = expectedRefs.filter((ref) => !html.includes(ref));
  console.log('ROOT:', htmlResp.status, { expectedRefs, missingRefs });
  if (htmlResp.status !== 200 || missingRefs.length > 0) process.exit(1);

  const healthResp = await fetch(baseUrl + '/api/health');
  const health = await healthResp.json();
  console.log('HEALTH:', healthResp.status, health);
  if (healthResp.status !== 200 || !health.ok || !health.dbReady) process.exit(1);

  const spotChecks = [
    '/assets/models/town_hall_lv1.glb',
    '/assets/models/farm_plot_lv1.glb',
    '/assets/models/town_hall_t1.glb',
    '/assets/models/farm_plot_t1.glb',
    '/assets/models/granary_barn_t1.glb',
    '/assets/models/windmill_t1.glb',
    '/assets/models/stone_quarry_t1.glb',
    '/assets/thumbs/farm_plot_t1.webp',
    '/assets/thumbs/stone_quarry_t1.webp',
  ].filter((rel) => fs.existsSync(path.join('dist', rel)));

  for (const rel of spotChecks) {
    const resp = await fetch(baseUrl + rel);
    const remoteBytes = (await resp.arrayBuffer()).byteLength;
    const localBytes = fs.statSync(path.join('dist', rel)).size;
    const match = resp.status === 200 && remoteBytes === localBytes;
    console.log('ASSET: ' + rel + ' status=' + resp.status + ' remote=' + remoteBytes + ' local=' + localBytes + ' match=' + match);
    if (!match) process.exit(1);
  }

  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += letters[crypto.randomInt(0, letters.length)];
  const mayorName = 'Smoke' + suffix + 'Tmp';

  const pre = await (
    await fetch(baseUrl + '/api/auth/check-mayor-name?mayorName=' + encodeURIComponent(mayorName))
  ).json();
  if (!pre.valid || !pre.available) {
    console.error('CHECK_PRE failed:', pre);
    process.exit(1);
  }

  const regResp = await fetch(baseUrl + '/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mayorName, password: 'SmokeCheckPassword!' }),
  });
  const reg = await regResp.json();
  const token = reg.sessionToken || reg.token;
  if (regResp.status !== 201 || !token) {
    console.error('REGISTER failed:', regResp.status, reg);
    process.exit(1);
  }

  try {
    const badDel = await fetch(baseUrl + '/api/account/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ confirmName: 'WrongName' }),
    });
    if (badDel.status !== 400) {
      console.error('Expected 400 on wrong confirmName, got:', badDel.status);
      process.exit(1);
    }

    const okDel = await fetch(baseUrl + '/api/account/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ confirmName: mayorName }),
    });
    const okDelJson = await okDel.json();
    if (okDel.status !== 200 || !okDelJson.ok) {
      console.error('DELETE failed:', okDel.status, okDelJson);
      process.exit(1);
    }

    const revoked = await fetch(baseUrl + '/api/town', {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (revoked.status !== 401) {
      console.error('Expected 401 after delete, got:', revoked.status);
      process.exit(1);
    }

    const post = await (
      await fetch(baseUrl + '/api/auth/check-mayor-name?mayorName=' + encodeURIComponent(mayorName))
    ).json();
    if (!post.valid || !post.available) {
      console.error('CHECK_POST failed (name still occupied):', post);
      process.exit(1);
    }
    console.log('AUTH_LIFECYCLE: PASS (' + mayorName + ' created, guard verified, deleted cleanly)');
  } catch (err) {
    await fetch(baseUrl + '/api/account/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ confirmName: mayorName }),
    }).catch(() => {});
    throw err;
  }

  console.log('ALL_LIVE_SMOKE_CHECKS_PASSED');
}

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === 'smoke') {
  await cmdSmoke(rest);
} else {
  console.error('Usage: node tools/cf_deploy_helper.mjs smoke [--base https://tf.senkrov.com]');
  process.exit(1);
}
