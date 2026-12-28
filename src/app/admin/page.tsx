import { redirect } from 'next/navigation';
import { getAdminSession } from '@/lib/supabase/auth-server';
import { adminHome } from '@/lib/admin/access';

export default async function AdminPage() {
  const session = await getAdminSession();

  if (!session) {
    redirect('/admin/login');
  }

  redirect(adminHome(session.email));
}
