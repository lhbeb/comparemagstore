import { redirect } from 'next/navigation';
import { getAdminSession } from '@/lib/supabase/auth-server';
import AdminLoginForm from './AdminLoginForm';
import { adminHome } from '@/lib/admin/access';

export const dynamic = 'force-dynamic';

export default async function AdminLoginPage() {
  const session = await getAdminSession();

  if (session) {
    redirect(adminHome(session.email));
  }

  return (
    <div className="min-h-screen bg-[#163780] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-5"></div>
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-[#163780]/20 rounded-full blur-3xl"></div>
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-[#163780]/20 rounded-full blur-3xl"></div>
      <AdminLoginForm />
    </div>
  );
}
