const { createClient } = require('@supabase/supabase-js');
const bcrypt = require('bcryptjs');

async function provision() {
  const password = process.env.ADMIN_ACCOUNT_PASSWORD;
  if (!password || password.length < 10) throw new Error('Provide ADMIN_ACCOUNT_PASSWORD with at least 10 characters.');
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.from('admin_roles').upsert({
    email: 'amine@takimia.com', role: 'REGULAR_ADMIN',
    password_hash: await bcrypt.hash(password, 12),
    is_active: process.env.ACTIVATE_ADMIN_ACCOUNT === 'true',
    metadata: { display_name: 'Amine', access_profile: 'stripe_embedded_operator' },
  }, { onConflict: 'email' });
  if (error) throw new Error(error.message);
  console.log(`Restricted account provisioned (${process.env.ACTIVATE_ADMIN_ACCOUNT === 'true' ? 'active' : 'inactive'}).`);
}

provision().catch(error => { console.error(error.message); process.exitCode = 1; });
