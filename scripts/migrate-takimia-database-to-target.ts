import dotenv from 'dotenv';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });
const sourceUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const sourceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const targetUrl = process.env.TARGET_SUPABASE_URL;
const targetKey = process.env.TARGET_SUPABASE_SERVICE_ROLE_KEY;
if (!sourceUrl || !sourceKey || !targetUrl || !targetKey) {
  throw new Error('Set source credentials in .env.local and TARGET_SUPABASE_URL / TARGET_SUPABASE_SERVICE_ROLE_KEY in the process environment.');
}
if (new URL(sourceUrl).hostname === new URL(targetUrl).hostname) throw new Error('Source and target projects must be different.');

const source = createClient(sourceUrl, sourceKey, { auth: { persistSession: false } });
const target = createClient(targetUrl, targetKey, { auth: { persistSession: false } });
const sourceOrigin = new URL(sourceUrl).origin;
const targetOrigin = new URL(targetUrl).origin;
const tables: Array<{ name: string; conflict: string }> = [
  { name: 'brands', conflict: 'id' },
  { name: 'categories', conflict: 'id' },
  { name: 'sellers', conflict: 'id' },
  { name: 'admin_permissions', conflict: 'permission_key' },
  { name: 'admin_roles', conflict: 'id' },
  { name: 'stripe_account_links', conflict: 'id' },
  { name: 'square_account_links', conflict: 'id' },
  { name: 'products', conflict: 'id' },
  { name: 'payment_settings', conflict: 'id' },
  { name: 'site_settings', conflict: 'key' },
  { name: 'square_checkout_settings', conflict: 'id' },
  { name: 'square_credentials', conflict: 'mode' },
  { name: 'orders', conflict: 'id' },
  { name: 'checkout_email_leads', conflict: 'id' },
  { name: 'checkout_link_rotation_counters', conflict: 'product_slug' },
  { name: 'stripe_reconciliation_state', conflict: 'scope' },
  { name: 'stripe_webhook_events', conflict: 'event_id' },
  { name: 'admin_audit_log', conflict: 'id' },
  { name: 'api_rate_limits', conflict: 'key' },
  { name: 'error_logs', conflict: 'id' },
];

function accountKey(master: string, provider: 'stripe' | 'square') {
  return createHash('sha256').update(`takimia:${provider}-account-history:v1:`).update(master).digest();
}
function decrypt(master: string, provider: 'stripe' | 'square', ciphertext: string, iv: string, tag: string) {
  const decipher = createDecipheriv('aes-256-gcm', accountKey(master, provider), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
function encrypt(master: string, provider: 'stripe' | 'square', secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', accountKey(master, provider), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}
function fingerprint(master: string, provider: 'stripe' | 'square', secret: string) {
  return createHmac('sha256', accountKey(master, provider)).update(secret).digest('hex');
}
function rewriteStorageUrls(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(
      new RegExp(`${sourceOrigin.replaceAll('.', '\\.')}(/storage/v1/object/(?:public|sign|authenticated)/product-images/)`, 'g'),
      `${targetOrigin}$1`,
    );
  }
  if (Array.isArray(value)) return value.map(rewriteStorageUrls);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, rewriteStorageUrls(item)]));
  }
  return value;
}
async function getRows(client: SupabaseClient, table: string) {
  const result: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from(table).select('*').range(from, from + 999);
    if (error) throw new Error(`${table} read failed: ${error.message}`);
    result.push(...(data as Record<string, unknown>[]));
    if (!data || data.length < 1000) return result;
  }
}

async function main() {
// Re-wrap the account tokens with the target project's encryption key. The
// encryption key is derived from each project's service-role key in the app.
const transformed = new Map<string, Record<string, unknown>[]>();
for (const table of ['stripe_account_links', 'square_account_links']) {
  const rows = await getRows(source, table);
  transformed.set(table, rows.map((row) => {
    if (table === 'stripe_account_links') {
      const secret = decrypt(sourceKey, 'stripe', String(row.secret_key_ciphertext), String(row.secret_key_iv), String(row.secret_key_tag));
      const sealed = encrypt(targetKey, 'stripe', secret);
      return rewriteStorageUrls({ ...row, secret_key_ciphertext: sealed.ciphertext, secret_key_iv: sealed.iv, secret_key_tag: sealed.tag, key_fingerprint: fingerprint(targetKey, 'stripe', secret) }) as Record<string, unknown>;
    }
    const token = decrypt(sourceKey, 'square', String(row.access_token_ciphertext), String(row.access_token_iv), String(row.access_token_tag));
    const webhook = decrypt(sourceKey, 'square', String(row.webhook_signature_ciphertext), String(row.webhook_signature_iv), String(row.webhook_signature_tag));
    const sealedToken = encrypt(targetKey, 'square', token);
    const sealedWebhook = encrypt(targetKey, 'square', webhook);
    return rewriteStorageUrls({
      ...row,
      access_token_ciphertext: sealedToken.ciphertext,
      access_token_iv: sealedToken.iv,
      access_token_tag: sealedToken.tag,
      webhook_signature_ciphertext: sealedWebhook.ciphertext,
      webhook_signature_iv: sealedWebhook.iv,
      webhook_signature_tag: sealedWebhook.tag,
      key_fingerprint: fingerprint(targetKey, 'square', token),
    }) as Record<string, unknown>;
  }));
}

const authUsers = await source.auth.admin.listUsers({ page: 1, perPage: 1 });
if (authUsers.error) throw new Error(`Could not verify Supabase Auth users: ${authUsers.error.message}`);
if (authUsers.data.users.length) throw new Error('Source has Supabase Auth users. This script will stop rather than omit Auth identities/password credentials.');

async function migrateTable(name: string, conflict: string) {
  if (transformed.has(name)) {
    const rows = transformed.get(name)!;
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await target.from(name).upsert(rows.slice(i, i + 200), { onConflict: conflict });
      if (error) throw new Error(`${name} import failed: ${error.message}`);
    }
    return rows.length;
  }
  let total = 0;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await source.from(name).select('*').range(from, from + 999);
    if (error) throw new Error(`${name} export failed: ${error.message}`);
    const rows = rewriteStorageUrls((data || []) as Record<string, unknown>[]) as Record<string, unknown>[];
    for (let i = 0; i < rows.length; i += 200) {
      const { error: writeError } = await target.from(name).upsert(rows.slice(i, i + 200), { onConflict: conflict });
      if (writeError) throw new Error(`${name} import failed near row ${total + i}: ${writeError.message}`);
    }
    total += rows.length;
    if (rows.length < 1000) return total;
  }
}

for (const table of tables) {
  const count = await migrateTable(table.name, table.conflict);
  console.log(`${table.name}: copied ${count} rows`);
}

type StorageFile = { path: string; id: string; metadata: Record<string, unknown> | null };
async function listObjects(client: SupabaseClient, folder = ''): Promise<StorageFile[]> {
  const files: StorageFile[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage.from('product-images').list(folder, { limit: 1000, offset });
    if (error) throw new Error(`Storage list failed: ${error.message}`);
    for (const item of data || []) {
      const path = folder ? `${folder}/${item.name}` : item.name;
      if (item.id) files.push({ path, id: item.id, metadata: (item.metadata as Record<string, unknown> | null) || null });
      else files.push(...await listObjects(client, path));
    }
    if (!data || data.length < 1000) break;
  }
  return files;
}
const objects = await listObjects(source);
const { error: bucketError } = await target.storage.getBucket('product-images');
if (bucketError) throw new Error(`Target product-images bucket is unavailable: ${bucketError.message}`);
let storageDone = 0;
for (let i = 0; i < objects.length; i += 3) {
  await Promise.all(objects.slice(i, i + 3).map(async (file) => {
    const { data, error } = await source.storage.from('product-images').download(file.path);
    if (error || !data) throw new Error(`Storage download failed for an object: ${error?.message || 'no data'}`);
    const contentType = String(file.metadata?.mimetype || data.type || 'application/octet-stream');
    const { error: uploadError } = await target.storage.from('product-images').upload(file.path, data, { contentType, upsert: true });
    if (uploadError) throw new Error(`Storage upload failed for an object: ${uploadError.message}`);
    storageDone++;
  }));
  if (storageDone % 60 === 0 || storageDone === objects.length) console.log(`product-images: copied ${storageDone}/${objects.length} objects`);
}

const verification = await Promise.all(tables.map(async ({ name }) => {
  const [a, b] = await Promise.all([
    source.from(name).select('*', { count: 'exact', head: true }),
    target.from(name).select('*', { count: 'exact', head: true }),
  ]);
  if (a.error || b.error) throw new Error(`${name} count verification failed: ${a.error?.message || b.error?.message}`);
  return { name, source: a.count || 0, target: b.count || 0 };
}));
const mismatches = verification.filter((x) => x.source !== x.target);
console.log(JSON.stringify({ verifiedTables: verification.length, rows: verification.reduce((n, x) => n + x.source, 0), tableCountMismatches: mismatches, sourceStorageObjects: objects.length }));
if (mismatches.length) process.exitCode = 2;
}

main().catch((error) => {
  console.error(`Migration stopped: ${error instanceof Error ? error.message : 'unknown error'}`);
  process.exitCode = 1;
});
