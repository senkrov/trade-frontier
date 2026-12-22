#!/usr/bin/env node
/**
 * Trade Frontier - Playtester Feedback Inbox Helper (v1.0.0)
 *
 * Usage:
 *   node tools/feedback_inbox.mjs queries
 *     Prints Wrangler D1 CLI commands for listing unread feedback,
 *     fetching screenshot attachments, and updating feedback status.
 *
 *   node tools/feedback_inbox.mjs decode <json-file>
 *     Decodes player_feedback_images base64 row(s) from Wrangler JSON output
 *     into .tmp/feedback/<feedback_id>.<ext>.
 */

import fs from 'node:fs';
import path from 'node:path';

const DB_NAME = 'trade-frontier-db';
const OUT_DIR = path.resolve('.tmp/feedback');

const MIME_EXT = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

function printQueries() {
  console.log('=== Trade Frontier D1 Feedback Inbox (' + DB_NAME + ') ===\n');
  console.log('1) List unread playtester feedback (status = new):');
  console.log(
    'npx wrangler d1 execute ' + DB_NAME + ' --remote --command "' +
    "SELECT id, mayor_name, category, message, status, app_version, has_screenshot, client_info_json, town_snapshot_json, created_at_ms FROM player_feedback WHERE status = 'new' ORDER BY created_at_ms DESC LIMIT 50" +
    '"\n'
  );
  console.log('2) Fetch & decode screenshot for a feedback_id (replace FEEDBACK_ID):');
  console.log(
    'mkdir -p .tmp/feedback && npx wrangler d1 execute ' + DB_NAME + ' --remote --json --command "' +
    "SELECT id, feedback_id, mime_type, width, height, size_bytes, data_base64 FROM player_feedback_images WHERE feedback_id = 'FEEDBACK_ID'" +
    '" > .tmp/feedback/raw.json && node tools/feedback_inbox.mjs decode .tmp/feedback/raw.json\n'
  );
  console.log('3) Update feedback status (reviewed | in_progress | resolved | dismissed):');
  console.log(
    'npx wrangler d1 execute ' + DB_NAME + ' --remote --command "' +
    "UPDATE player_feedback SET status = 'resolved', dev_note = 'Fixed in update', resolved_in_version = '1.0.0', updated_at_ms = " + Date.now() + " WHERE id = 'FEEDBACK_ID'" +
    '"'
  );
}

function extractRows(parsed) {
  if (Array.isArray(parsed)) {
    const out = [];
    for (const item of parsed) {
      if (Array.isArray(item?.results)) out.push(...item.results);
      else if (item && typeof item === 'object' && item.data_base64) out.push(item);
    }
    return out;
  }
  if (Array.isArray(parsed?.result)) {
    const out = [];
    for (const block of parsed.result) {
      if (Array.isArray(block?.results)) out.push(...block.results);
      else if (block && typeof block === 'object' && block.data_base64) out.push(block);
    }
    return out;
  }
  if (Array.isArray(parsed?.results)) return parsed.results;
  if (parsed && typeof parsed === 'object' && parsed.data_base64) return [parsed];
  return [];
}

function decodeFromFile(jsonPath) {
  if (!jsonPath) {
    console.error('Usage: node tools/feedback_inbox.mjs decode <json-file>');
    process.exit(1);
  }
  const raw = fs.readFileSync(path.resolve(jsonPath), 'utf8');
  const parsed = JSON.parse(raw);
  const rows = extractRows(parsed);
  if (rows.length === 0) {
    console.error('No player_feedback_images rows with data_base64 found in input.');
    process.exit(1);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const row of rows) {
    const ext = MIME_EXT[row.mime_type] ?? 'bin';
    const safeId = String(row.feedback_id || row.id || 'screenshot').replace(/[^A-Za-z0-9_-]/g, '_');
    const outPath = path.join(OUT_DIR, safeId + '.' + ext);
    const buf = Buffer.from(String(row.data_base64 || ''), 'base64');
    fs.writeFileSync(outPath, buf);
    console.log('Decoded ' + outPath + ' (' + (row.width ?? '?') + 'x' + (row.height ?? '?') + ', ' + buf.length + ' bytes, ' + row.mime_type + ')');
  }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'decode') {
  decodeFromFile(arg);
} else {
  printQueries();
}
