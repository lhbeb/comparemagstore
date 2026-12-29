"use client";

import { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import AdminLayout from '@/components/AdminLayout';

export default function PromoBannerSettingsPage() {
  const [enabled, setEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    fetch('/api/admin/site-settings/clearance-banner', { credentials: 'include' })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (response.status === 503 && data.migrationRequired) {
          setMigrationRequired(true);
          return;
        }
        if (!response.ok) throw new Error(data.error || 'Could not load banner setting.');
        setEnabled(data.enabled !== false);
      })
      .catch(error => setMessage(error instanceof Error ? error.message : 'Could not load banner setting.'))
      .finally(() => setIsLoading(false));
  }, []);

  const saveEnabled = async (nextEnabled: boolean) => {
    setIsSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/site-settings/clearance-banner', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 503 && data.migrationRequired) {
        setMigrationRequired(true);
        return;
      }
      if (!response.ok) throw new Error(data.error || 'Could not update banner setting.');
      setEnabled(data.enabled);
      setMessage(data.enabled ? 'Clearance banner is on.' : 'Clearance banner is off.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update banner setting.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AdminLayout title="Promotional Banner" subtitle="Control the stock-clearance banner shown on the storefront.">
      <section className="max-w-2xl rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex items-start justify-between gap-6">
          <div className="flex gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#1F3A2E] text-white">
              <Megaphone className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-gray-900">50% stock-clearance banner</h2>
              <p className="mt-1 text-sm text-gray-500">Show or hide the animated banner on the homepage and product pages.</p>
              <p className="mt-3 text-sm font-medium text-gray-700" aria-live="polite">
                {isLoading ? 'Loading setting…' : enabled ? 'Currently shown on the storefront' : 'Currently hidden from the storefront'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Show stock-clearance banner"
            disabled={isLoading || isSaving || migrationRequired}
            onClick={() => saveEnabled(!enabled)}
            className={`relative mt-1 inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F3A2E] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${enabled ? 'bg-[#1F3A2E]' : 'bg-gray-300'}`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>

        {migrationRequired && (
          <div role="alert" className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Run <code>database/migrations/20261007_site_settings.sql</code> in the Supabase SQL Editor once to enable this control.
          </div>
        )}
        {message && <p role="status" className="mt-4 text-sm text-gray-600">{message}</p>}
      </section>
    </AdminLayout>
  );
}
