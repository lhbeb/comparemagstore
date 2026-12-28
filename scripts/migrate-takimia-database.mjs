import dotenv from 'dotenv';

dotenv.config({ path: '.env.local', quiet: true });

const sourceBase = process.env.NEXT_PUBLIC_SUPABASE_URL;
const sourceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const targetBase = process.env.TAKIMIA_TARGET_URL;
const targetKey = process.env.TAKIMIA_TARGET_SERVICE_ROLE;
if (!sourceBase || !sourceKey || !targetBase || !targetKey) throw new Error('Missing source or target Supabase credentials');

const sourceHeaders = { apikey: sourceKey, Authorization: `Bearer ${sourceKey}` };
const targetHeaders = { apikey: targetKey, Authorization: `Bearer ${targetKey}` };

async function requestJson(base, headers, path, options = {}) {
  const response = await fetch(`${base}${path}`, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 500)}`);
  return { data: text ? JSON.parse(text) : null, headers: response.headers };
}

async function fetchAllRows(table) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const { data } = await requestJson(sourceBase, sourceHeaders, `/rest/v1/${encodeURIComponent(table)}?select=*&limit=1000&offset=${offset}`);
    if (!Array.isArray(data) || data.length === 0) break;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

const conflictKeys = {
  admin_permissions: 'permission_key',
  admin_roles: 'email',
  brands: 'slug',
  categories: 'slug',
  checkout_link_rotation_counters: 'product_slug',
  payment_settings: 'provider',
  site_settings: 'key',
  stripe_webhook_events: 'event_id',
};

async function upsertRows(table, rows) {
  const conflict = conflictKeys[table];
  for (let offset = 0; offset < rows.length; offset += 100) {
    const chunk = rows.slice(offset, offset + 100);
    const query = conflict ? `?on_conflict=${encodeURIComponent(conflict)}` : '';
    await requestJson(targetBase, targetHeaders, `/rest/v1/${encodeURIComponent(table)}${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(chunk),
    });
  }
}

async function listObjects(base, headers, bucket) {
  const prefixes = [''];
  const objects = [];
  while (prefixes.length) {
    const prefix = prefixes.shift();
    for (let offset = 0; ; offset += 1000) {
      const { data } = await requestJson(base, headers, `/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
      });
      if (!Array.isArray(data) || data.length === 0) break;
      for (const item of data) {
        if (item.id) objects.push({ name: `${prefix}${item.name}`, metadata: item.metadata || {} });
        else prefixes.push(`${prefix}${item.name}/`);
      }
      if (data.length < 1000) break;
    }
  }
  return objects;
}

function encodeStoragePath(path) {
  return path.split('/').filter(Boolean).map((segment) => encodeURIComponent(segment)).join('/');
}

async function copyObject(bucket, object) {
  const encoded = encodeStoragePath(object.name);
  const source = await fetch(`${sourceBase}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encoded}`);
  if (!source.ok) throw new Error(`download ${source.status} for ${object.name}`);
  const bytes = await source.arrayBuffer();
  const upload = await fetch(`${targetBase}/storage/v1/object/${encodeURIComponent(bucket)}/${encoded}`, {
    method: 'POST',
    headers: {
      ...targetHeaders,
      'Content-Type': object.metadata?.mimetype || 'application/octet-stream',
      'Cache-Control': object.metadata?.cachecontrol || '3600',
      'x-upsert': 'true',
    },
    body: bytes,
  });
  if (!upload.ok) throw new Error(`upload ${upload.status} for ${object.name}: ${(await upload.text()).slice(0, 300)}`);
}

const tableOrder = [
  'brands', 'categories', 'sellers', 'admin_permissions', 'admin_roles', 'payment_settings',
  'site_settings', 'products', 'orders', 'checkout_email_leads', 'checkout_link_rotation_counters',
  'stripe_webhook_events', 'stripe_reconciliation_state', 'api_rate_limits', 'admin_audit_log', 'error_logs',
];

const tableResults = [];
for (const table of tableOrder) {
  const rows = await fetchAllRows(table);
  await upsertRows(table, rows);
  tableResults.push({ table, rows: rows.length });
  console.log(`Copied ${table}: ${rows.length}`);
}

const sourceBuckets = await requestJson(sourceBase, sourceHeaders, '/storage/v1/bucket');
const copiedStorage = [];
for (const bucket of sourceBuckets.data || []) {
  const objects = await listObjects(sourceBase, sourceHeaders, bucket.name);
  let copied = 0;
  const failures = [];
  const queue = [...objects];
  const workers = Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const object = queue.shift();
      if (!object) return;
      try { await copyObject(bucket.name, object); copied += 1; }
      catch (error) { failures.push({ name: object.name, error: error.message }); }
    }
  });
  await Promise.all(workers);
  copiedStorage.push({ bucket: bucket.name, sourceObjects: objects.length, copied, failures });
  console.log(`Copied storage ${bucket.name}: ${copied}/${objects.length}`);
}

console.log(JSON.stringify({ source: sourceBase, target: targetBase, tables: tableResults, storage: copiedStorage }, null, 2));
