import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import sharp from 'sharp';
import { parse } from 'dotenv';

// Never stores credentials in the report. Run with an ignored env file and a
// local repair directory to keep an exact downloaded backup of every object.
const config = { ...parse(await readFile(process.env.MIGRATION_ENV_FILE || '.env.local')), ...process.env };
const source = { url: config.SOURCE_SUPABASE_URL || config.NEXT_PUBLIC_SUPABASE_URL, key: config.SOURCE_SUPABASE_SERVICE_ROLE_KEY || config.SUPABASE_SERVICE_ROLE_KEY };
const target = { url: config.TARGET_SUPABASE_URL, key: config.TARGET_SUPABASE_SERVICE_ROLE_KEY };
if (!source.url || !source.key || !target.url || !target.key || source.url === target.url) throw new Error('Distinct source and target Supabase configuration required');
const root = resolve(config.MEDIA_REPAIR_DIR || '.tmp/media-repair');
await mkdir(root, { recursive: true });
const runId = config.MEDIA_REPAIR_RUN || 'binary-repair-20261022';
const results = [];

function transfer(args, input) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('curl.exe', ['--fail-with-body', '--silent', '--show-error', '--location', '--connect-timeout', '15', '--max-time', '90', ...args], { windowsHide: true });
    const chunks = [];
    child.stdout.on('data', chunk => chunks.push(chunk));
    // Do not include the command line or headers in failures (they contain keys).
    child.stderr.resume();
    child.on('error', () => reject(new Error('Could not start curl')));
    child.on('close', code => code === 0 ? resolvePromise(Buffer.concat(chunks)) : reject(new Error(`HTTP transfer failed (curl ${code})`)));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
async function curl(args, input) {
  // A new process for each retry keeps an error JSON body from being appended
  // to a later successful response, and restarts file downloads from byte zero.
  for (let attempt = 0; ; attempt++) {
    try { return await transfer(args, input); }
    catch (error) {
      if (attempt >= 3) throw error;
      await new Promise(resolveDelay => setTimeout(resolveDelay, 1000 * (attempt + 1)));
    }
  }
}
const auth = account => ['-H', `apikey: ${account.key}`, '-H', `Authorization: Bearer ${account.key}`];
async function json(account, path, body) {
  const value = await curl([...auth(account), ...(body === undefined ? [] : ['-X','POST','-H','Content-Type: application/json','--data-binary','@-']), `${account.url}${path}`], body === undefined ? undefined : JSON.stringify(body));
  return JSON.parse(value.toString('utf8'));
}
async function pool(items, concurrency, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(items.length, concurrency) }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i], i); }
  }));
}
async function list(account, bucket, prefix = '') {
  const files = [], folders = [];
  for (let offset = 0; ; offset += 1000) {
    const entries = await json(account, `/storage/v1/object/list/${encodeURIComponent(bucket)}`, { prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (!Array.isArray(entries)) throw new Error(`Invalid storage listing for ${bucket}/${prefix}`);
    for (const entry of entries) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) folders.push(path); else files.push({ bucket, path, metadata: entry.metadata || {} });
    }
    if (entries.length < 1000) break;
  }
  await pool(folders, 8, async folder => files.push(...await list(account, bucket, folder)));
  return files;
}
const encodePath = path => path.split('/').map(encodeURIComponent).join('/');
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
async function repair(file) {
  const key = `${file.bucket}/${file.path}`;
  const encoded = `${encodeURIComponent(file.bucket)}/${encodePath(file.path)}`;
  // Hash filenames avoid path traversal and Windows filename restrictions.
  const filename = hash(Buffer.from(key));
  const originalPath = join(root, `${filename}.source`);
  const verificationPath = join(root, `${filename}.verified`);
  try {
    await curl([...auth(source), '-o', originalPath, `${source.url}/storage/v1/object/${encoded}?repair=${runId}`]);
    const original = await readFile(originalPath);
    if (!original.length) throw new Error('Empty source object');
    const expectedSize = file.metadata.size;
    if (Number.isFinite(expectedSize) && original.length !== expectedSize) throw new Error(`Source size mismatch: expected ${expectedSize}, received ${original.length}`);
    let dimensions = null;
    if (/^image\//i.test(file.metadata.mimetype || '') && !/svg/i.test(file.metadata.mimetype)) {
      const decoded = await sharp(original).raw().toBuffer({ resolveWithObject: true });
      dimensions = { width: decoded.info.width, height: decoded.info.height };
    }
    const uploaded = JSON.parse((await curl([...auth(target), '-X', 'POST', '-H', `Content-Type: ${file.metadata.mimetype || 'application/octet-stream'}`, '-H', 'x-upsert: true', '-H', 'cache-control: max-age=3600', '--data-binary', `@${originalPath}`, `${target.url}/storage/v1/object/${encoded}`])).toString('utf8'));
    if (!uploaded.Key && !uploaded.key && !uploaded.Id && !uploaded.id) throw new Error('Upload response did not confirm an object');
    await curl([...auth(target), '-o', verificationPath, `${target.url}/storage/v1/object/${encoded}?repair=${runId}-${Date.now()}`]);
    const restored = await readFile(verificationPath);
    const digest = hash(original);
    if (hash(restored) !== digest) throw new Error('Destination SHA-256 differs from source');
    return { key, bytes: original.length, sha256: digest, dimensions, verified: true };
  } catch (error) {
    return { key, verified: false, error: error.message };
  }
}

const buckets = await json(source, '/storage/v1/bucket');
const targetBuckets = await json(target, '/storage/v1/bucket');
console.log(`Source buckets: ${buckets.map(bucket => bucket.id).join(', ')}`);
const files = [];
for (const bucket of buckets) {
  if (!targetBuckets.some(existing => existing.id === bucket.id)) {
    await json(target, '/storage/v1/bucket', { id: bucket.id, name: bucket.name, public: bucket.public, file_size_limit: bucket.file_size_limit, allowed_mime_types: bucket.allowed_mime_types });
  }
  files.push(...await list(source, bucket.id));
}
files.sort((a,b) => Number(!/coffee-machine-jura-e8|breville-barista-express-6291169|champion-100425|toro-18-power|duramax-sidepro|4-ft-x-391/.test(a.path)) - Number(!/coffee-machine-jura-e8|breville-barista-express-6291169|champion-100425|toro-18-power|duramax-sidepro|4-ft-x-391/.test(b.path)));
await writeFile(join(root, 'source-manifest.json'), JSON.stringify(files, null, 2));
console.log(`Source inventory: ${files.length} objects, ${files.reduce((total, file) => total + (file.metadata.size || 0), 0)} bytes`);
let pending = files;
if (config.REPAIR_RETRY_FAILED === '1') {
  const previous = JSON.parse(await readFile(join(root, 'verification-report.json'), 'utf8'));
  const completed = previous.results.filter(result => result.verified);
  results.push(...completed);
  const completedKeys = new Set(completed.map(result => result.key));
  pending = files.filter(file => !completedKeys.has(`${file.bucket}/${file.path}`));
  console.log(`Resuming ${pending.length} unverified objects`);
}
await pool(pending, Number(config.STORAGE_CONCURRENCY || 8), async file => {
  const result = await repair(file);
  results.push(result);
  if (!result.verified) console.log(`FAILED ${result.key}: ${result.error}`);
  if (results.length % 25 === 0 || results.length === files.length) console.log(`Verified ${results.filter(r=>r.verified).length}/${files.length}; processed ${results.length}`);
});
const summary = { runId, objects: files.length, verified: results.filter(r=>r.verified).length, bytes: results.reduce((sum,r)=>sum+(r.verified?r.bytes:0),0), failures: results.filter(r=>!r.verified), results };
await writeFile(join(root, 'verification-report.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, results: undefined }, null, 2));
if (summary.failures.length) process.exitCode = 1;
