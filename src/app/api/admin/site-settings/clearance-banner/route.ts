import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getAdminSession } from '@/lib/supabase/auth-server';
import { supabaseAdmin } from '@/lib/supabase/server';
import { CLEARANCE_BANNER_KEY } from '@/lib/site-settings';

function isMissingSettingsTable(error: { code?: string } | null) {
  return error?.code === 'PGRST205' || error?.code === '42P01';
}

export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data, error } = await supabaseAdmin
    .from('site_settings')
    .select('enabled')
    .eq('key', CLEARANCE_BANNER_KEY)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: 'Could not load banner setting.', migrationRequired: isMissingSettingsTable(error) },
      { status: isMissingSettingsTable(error) ? 503 : 500 },
    );
  }

  return NextResponse.json({ enabled: data?.enabled ?? true });
}

export async function POST(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await request.json();
    if (typeof body.enabled !== 'boolean') {
      return NextResponse.json({ error: 'The enabled value must be a boolean.' }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from('site_settings')
      .upsert({
        key: CLEARANCE_BANNER_KEY,
        enabled: body.enabled,
        updated_at: new Date().toISOString(),
        updated_by: session.email,
      }, { onConflict: 'key' });

    if (error) {
      const migrationRequired = isMissingSettingsTable(error);
      return NextResponse.json(
        { error: migrationRequired ? 'Apply the site-settings migration in Supabase first.' : 'Could not save banner setting.', migrationRequired },
        { status: migrationRequired ? 503 : 500 },
      );
    }

    revalidatePath('/');
    return NextResponse.json({ enabled: body.enabled });
  } catch (error) {
    console.error('Failed to update clearance banner setting:', error);
    return NextResponse.json({ error: 'Could not save banner setting.' }, { status: 500 });
  }
}
