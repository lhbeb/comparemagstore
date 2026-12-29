import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/server';

const CLEARANCE_BANNER_KEY = 'clearance_banner_enabled';

export async function getClearanceBannerEnabled(): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('site_settings')
    .select('enabled')
    .eq('key', CLEARANCE_BANNER_KEY)
    .maybeSingle();

  if (error) {
    const missingSettingsTable =
      error.code === 'PGRST205' ||
      error.code === '42P01' ||
      error.message.includes("Could not find the table 'public.site_settings' in the schema cache");

    if (missingSettingsTable) {
      return false;
    }

    console.warn('Unable to read clearance banner setting; defaulting to disabled:', error.message);
    return false;
  }

  return data?.enabled ?? false;
}

export { CLEARANCE_BANNER_KEY };
