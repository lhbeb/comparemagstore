import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'

function loadEnv(path) {
  const values = {}
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (match) values[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
  }
  return values
}

const env = loadEnv('.env.local')
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
const markdown = fs.readFileSync('data/paul-bmc-checkout-links-2026-10-12.md', 'utf8')
const records = []

for (const block of markdown.split(/^### /m).slice(1)) {
  const slug = block.match(/^- Slug: (.+)$/m)?.[1]?.trim()
  const rotation = [...block.matchAll(/^\s+\d+\. (https?:\/\/\S+)$/gm)].map(match => match[1])
  const explicitPrimary = block.match(/^- Primary: (https?:\/\/\S+)$/m)?.[1]?.trim()
  const primary = explicitPrimary || rotation[0]
  if (!slug || !primary) continue

  records.push({ slug, links: [...new Set([primary, ...rotation])] })
}

let updated = 0
let missing = 0
let failed = 0

for (const record of records) {
  const { data: product, error: fetchError } = await supabase
    .from('products')
    .select('slug, meta')
    .eq('slug', record.slug)
    .maybeSingle()

  if (fetchError) throw fetchError
  if (!product) {
    missing += 1
    console.warn(`Missing product slug: ${record.slug}`)
    continue
  }

  const meta = product.meta && typeof product.meta === 'object' ? product.meta : {}
  const { error: updateError } = await supabase
    .from('products')
    .update({
      checkout_link: record.links[0],
      meta: { ...meta, checkout_links: record.links, rotate_links: record.links.length > 1 },
    })
    .eq('slug', record.slug)

  if (updateError) {
    failed += 1
    console.error(`Failed ${record.slug}: ${updateError.message}`)
    continue
  }
  updated += 1
}

console.log(JSON.stringify({ snapshotRecords: records.length, updated, missing, failed }, null, 2))
if (missing || failed) process.exitCode = 1
