import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function htmlToReadableText(value: string): string {
  return value
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:h[1-6]|p|div|section|article|ul|ol|table)>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/(?:th|td)>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(x[\da-f]+|\d+);/gi, (_match, code: string) => {
      const point = code[0].toLowerCase() === 'x'
        ? parseInt(code.slice(1), 16)
        : parseInt(code, 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : ' ';
    })
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').replace(/\s+\|\s+/g, ' | ').trim())
    .filter((line, index, lines) => line || lines[index - 1])
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function main() {
  const { data, error } = await supabase.from('products').select('id,slug,title,description');
  if (error) throw error;

  const candidates = (data || []).filter((product) => /<\/?[a-z][^>]*>/i.test(product.description || ''));
  let updated = 0;
  for (const product of candidates) {
    const description = htmlToReadableText(product.description || '');
    const saved = await supabase.from('products').update({ description }).eq('id', product.id);
    if (saved.error) throw new Error(`${product.slug}: ${saved.error.message}`);
    updated += 1;
  }

  const { data: verify, error: verifyError } = await supabase.from('products').select('slug,description');
  if (verifyError) throw verifyError;
  const remaining = (verify || []).filter((product) => /<\/?[a-z][^>]*>/i.test(product.description || ''));
  if (remaining.length) throw new Error(`HTML remains in ${remaining.length} product descriptions.`);
  console.log(JSON.stringify({ scanned: data?.length || 0, cleaned: updated, remainingHtmlDescriptions: remaining.length }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
