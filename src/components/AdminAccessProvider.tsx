"use client";

import { createContext, useContext } from 'react';

const AdminAccessContext = createContext({ email: '', restricted: true });

export function AdminAccessProvider({ children, email, restricted }: {
  children: React.ReactNode;
  email: string;
  restricted: boolean;
}) {
  return <AdminAccessContext.Provider value={{ email, restricted }}>{children}</AdminAccessContext.Provider>;
}

export function useAdminAccess() {
  return useContext(AdminAccessContext);
}
