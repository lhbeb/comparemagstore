import React from 'react';
import './admin.css';
import { getAdminSession } from '@/lib/supabase/auth-server';
import { isStripeOperator } from '@/lib/admin/access';
import { AdminAccessProvider } from '@/components/AdminAccessProvider';

export const dynamic = 'force-dynamic';

// Access flags come from the verified session, not editable browser role cookies.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAdminSession();
  return (
    <AdminAccessProvider email={session?.email || ''} restricted={isStripeOperator(session?.email)}>
      <div className="min-h-screen bg-gray-50">
        {children}
      </div>
    </AdminAccessProvider>
  );
}
