import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sourceUrl = process.env.SOURCE_SUPABASE_URL;
const sourceKey = process.env.SOURCE_SUPABASE_SERVICE_ROLE_KEY;
const targetUrl = process.env.TARGET_SUPABASE_URL;
const targetKey = process.env.TARGET_SUPABASE_SERVICE_ROLE_KEY;
if (!sourceUrl || !sourceKey || !targetUrl || !targetKey) throw new Error('Missing Supabase migration environment variables.');

const tablePlan = [
  ['categories', 'id'], ['brands', 'id'], ['sellers', 'id'], ['products', 'id'],
  ['orders', 'id'], ['checkout_email_leads', 'id'], ['checkout_link_rotation_counters', 'product_slug'],
  ['admin_roles', 'id'], ['admin_permissions', 'permission_key'], ['admin_audit_log', 'id'],
  ['payment_settings', 'id'], ['site_settings', 'key'], ['error_logs', 'id'],
  ['api_rate_limits', 'key'], ['stripe_webhook_events', 'event_id'],
  ['stripe_reconciliation_state', 'scope'],
];
const pageSize = Number(process.env.MIGRATION_PAGE_SIZE || 500);
const selectedTables = process.env.MIGRATE_TABLES
  ? new Set(process.env.MIGRATE_TABLES.split(',').map((value) => value.trim()).filter(Boolean))
  : null;
const verifyTables = process.env.SKIP_VERIFY !== '1';
const asyncExecFile = promisify(execFile);

function curl(args, input) {
  try {
    return execFileSync('curl.exe', ['--fail-with-body', '-sS', '--tlsv1.2', '--retry', '3', '--retry-all-errors', '--retry-delay', '1', '--connect-timeout', '20', '--max-time', '60', ...args], {
      input, maxBuffer: 256 * 1024 * 1024,
    });
  } catch (error) {
    const detail = error.stdout?.toString() || error.stderr?.toString() || error.message;
    throw new Error(`curl failed: ${detail.slice(-2000)}`);
  }
}

async function curlAsync(args, input) {
  // Image bytes must never pass through UTF-8 decoding: replacement characters
  // irreversibly corrupt JPEG, PNG, WebP and video files.
  for (let attempt = 0; ; attempt++) {
    try {
      const { stdout } = await asyncExecFile('curl.exe', ['--fail-with-body', '-sS', '--tlsv1.2', '--connect-timeout', '20', '--max-time', '60', ...args], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
      return stdout;
    } catch {
      if (attempt === 3) throw new Error('Media transfer failed after four attempts');
    }
  }
}

function jsonRequest(base, key, path, method = 'GET', body) {
  const args = ['-X', method, '-H', `apikey: ${key}`, '-H', `Authorization: Bearer ${key}`, '-H', 'Accept: application/json'];
  if (body !== undefined) args.push('-H', 'Content-Type: application/json', '--data-binary', '@-');
  return JSON.parse(curl([...args, `${base}${path}`], body === undefined ? undefined : JSON.stringify(body)).toString('utf8'));
}

function readPage(base, key, table, offset) {
  return jsonRequest(base, key, `/rest/v1/${table}?select=*&limit=${pageSize}&offset=${offset}`);
}

function readAll(base, key, table) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const data = readPage(base, key, table, offset);
    if (!Array.isArray(data)) {
      if (data?.code === 'PGRST205') return rows;
      throw new Error(`${table} returned an unexpected response: ${JSON.stringify(data)}`);
    }
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

function upsert(base, key, table, rows, conflict) {
  curl(['-X', 'POST', '-H', `apikey: ${key}`, '-H', `Authorization: Bearer ${key}`,
    '-H', 'Content-Type: application/json', '-H', 'Prefer: resolution=merge-duplicates,return=minimal',
    '--data-binary', '@-', `${base}/rest/v1/${table}?on_conflict=${encodeURIComponent(conflict)}`], JSON.stringify(rows));
}

function listStorage(prefix = '') {
  const all = [];
  for (let offset = 0; ; offset += 1000) {
    const entries = jsonRequest(sourceUrl, sourceKey, '/storage/v1/object/list/product-images', 'POST', {
      prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' },
    });
    if (!Array.isArray(entries)) throw new Error(`Storage listing failed for ${prefix || '/'}.`);
    for (const entry of entries) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) all.push(...listStorage(path));
      else all.push({ path, metadata: entry.metadata || {} });
    }
    if (entries.length < 1000) return all;
  }
}

async function copyStorage() {
  const files = listStorage();
  try {
    jsonRequest(targetUrl, targetKey, '/storage/v1/bucket', 'POST', {
      id: 'product-images', name: 'product-images', public: true, file_size_limit: 52428800,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'image/gif', 'image/avif', 'video/mp4'],
    });
  } catch (error) {
    if (!String(error.message).includes('409') && !String(error.message).toLowerCase().includes('already')) throw error;
  }
  const temp = mkdtempSync(join(tmpdir(), 'takimia-media-'));
  try {
    let copied = 0;
    const concurrency = Number(process.env.STORAGE_CONCURRENCY || 8);
    for (let i = 0; i < files.length; i += concurrency) {
      const batch = files.slice(i, i + concurrency);
      await Promise.all(batch.map(async (file, index) => {
        const ordinal = i + index;
        const localPath = join(temp, `${String(ordinal).padStart(8, '0')}.bin`);
        const encodedPath = file.path.split('/').map(encodeURIComponent).join('/');
        const bytes = await curlAsync(['-H', `apikey: ${sourceKey}`, '-H', `Authorization: Bearer ${sourceKey}`, `${sourceUrl}/storage/v1/object/product-images/${encodedPath}`]);
        writeFileSync(localPath, bytes);
        await curlAsync(['-X', 'POST', '-H', `apikey: ${targetKey}`, '-H', `Authorization: Bearer ${targetKey}`, '-H', `Content-Type: ${file.metadata.mimetype || file.metadata.contentType || 'application/octet-stream'}`, '-H', 'x-upsert: true', '--data-binary', `@${localPath}`, `${targetUrl}/storage/v1/object/product-images/${encodedPath}`]);
        const restored = await curlAsync(['-H', `apikey: ${targetKey}`, '-H', `Authorization: Bearer ${targetKey}`, `${targetUrl}/storage/v1/object/product-images/${encodedPath}?verify=${Date.now()}`]);
        const digest = value => createHash('sha256').update(value).digest('hex');
        if (digest(bytes) !== digest(restored)) throw new Error(`Uploaded media differs from source: ${file.path}`);
      }));
      copied += batch.length;
      console.log(`storage ${copied}/${files.length}`);
    }
    return { source: files.length, copied };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const summary = [];
for (const [table, conflict] of tablePlan.filter(([name]) => !selectedTables || selectedTables.has(name))) {
  const rows = readAll(sourceUrl, sourceKey, table);
  for (let i = 0; i < rows.length; i += pageSize) upsert(targetUrl, targetKey, table, rows.slice(i, i + pageSize), conflict);
  const targetRows = verifyTables ? readAll(targetUrl, targetKey, table) : rows;
  summary.push({ table, source: rows.length, target: targetRows.length });
  console.log(`${table}: ${rows.length} rows copied`);
}
const storage = await copyStorage();
console.log(JSON.stringify({ tables: summary, storage }, null, 2));
