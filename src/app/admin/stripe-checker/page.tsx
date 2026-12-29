"use client";

import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, ArrowRight, Check, ChevronDown, ExternalLink, Loader2, RefreshCw, Settings2, ShieldCheck, Wallet } from 'lucide-react';
import AdminLayout from '@/components/AdminLayout';
import { formatStripeDate, formatStripeMoney } from '@/lib/stripe/checker-format';
import { STRIPE_TRANSACTION_FILTERS, type StripeCheckerFilters, type StripeCheckerSnapshot } from '@/types/stripe-checker';

const emptyFilters: StripeCheckerFilters = { from: '', to: '', type: '', currency: '' };
const inputClass = 'h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 focus:border-[#1F3A2E] focus:outline-none focus:ring-1 focus:ring-[#1F3A2E]';
const iconButton = 'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1F3A2E] disabled:cursor-not-allowed disabled:opacity-40';

function paymentAttemptPresentation(payment: StripeCheckerSnapshot['paymentAttempts']['data'][number]) {
  if (payment.lastPaymentError) {
    return { label: payment.declineCode?.endsWith('_canceled') ? 'Payment canceled' : 'Payment failed', className: 'bg-red-50 text-red-700', detail: [payment.lastPaymentError, payment.paymentMethodType, payment.declineCode || payment.lastPaymentErrorCode].filter(Boolean).join(' · ') };
  }
  if (payment.status === 'requires_payment_method') {
    return { label: 'Incomplete', className: 'bg-amber-50 text-amber-800', detail: 'Awaiting a payment method. This status alone does not establish why payment was not completed.' };
  }
  if (payment.status === 'canceled') {
    return { label: 'Canceled', className: 'bg-red-50 text-red-700', detail: 'Payment intent was canceled before completion.' };
  }
  if (payment.status === 'succeeded') {
    return { label: 'Succeeded', className: 'bg-emerald-50 text-emerald-700', detail: payment.description || 'Payment completed.' };
  }
  return { label: payment.status.replaceAll('_', ' '), className: 'bg-amber-50 text-amber-800', detail: payment.description || 'Payment intent' };
}

export default function StripeCheckerPage() {
  const [draft, setDraft] = useState(emptyFilters);
  const [view, setView] = useState({ filters: emptyFilters, cursor: null as string | null, previous: [] as Array<string | null>, scope: null as string | null });
  const [refresh, setRefresh] = useState(0);
  const [snapshot, setSnapshot] = useState<StripeCheckerSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status: number } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setExpanded(null);
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(view.filters)) if (value) search.set(key, value);
    if (view.cursor) {
      search.set('starting_after', view.cursor);
      if (view.scope) search.set('scope', view.scope);
    }
    fetch(`/api/admin/stripe-checker?${search}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) {
          if (!controller.signal.aborted) setError({ message: data.error || 'Could not load Stripe data.', status: response.status });
          return;
        }
        if (!controller.signal.aborted) setSnapshot(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError({ message: 'Could not connect. Try refreshing again.', status: 0 });
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [view, refresh]);

  const resetPage = () => setView(current => ({ ...current, cursor: null, previous: [], scope: null }));
  const showReserved = snapshot?.balances.some(balance => balance.reserved !== 0);

  return (
    <AdminLayout>
      <div className="mx-auto max-w-7xl space-y-6" style={{ letterSpacing: 0 }}>
        <header className="flex flex-wrap items-start justify-between gap-4 pl-12 lg:pl-0">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-semibold text-gray-900"><Wallet className="h-6 w-6 text-[#1F3A2E]" />Stripe checker</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">
              <span className="flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5" />Read-only</span>
              <span>Database configuration</span>
              {snapshot && <span className={`rounded px-2 py-0.5 text-xs font-semibold ${snapshot.mode === 'live' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{snapshot.mode === 'live' ? 'Live' : 'Test'}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {snapshot && <span className="mr-1 hidden text-xs text-gray-500 sm:block">Checked {new Date(snapshot.fetchedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>}
            <Link href="/admin/payment-settings" className={iconButton} title="Payment settings" aria-label="Payment settings"><Settings2 className="h-4 w-4" /></Link>
            <button type="button" className={iconButton} onClick={() => setRefresh(value => value + 1)} disabled={loading} title="Refresh balances and transactions" aria-label="Refresh balances and transactions"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
          </div>
        </header>

        {error && (
          <div role="alert" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <p>{error.message}</p>
              {snapshot && <p className="text-xs">Showing the last successful snapshot. The latest refresh did not complete.</p>}
              {error.status === 401 && <Link href="/admin/login" className="inline-block font-medium underline">Sign in</Link>}
              {error.status === 409 && <button type="button" onClick={resetPage} className="inline-flex items-center gap-1.5 font-medium underline"><ArrowLeft className="h-3.5 w-3.5" />First page</button>}
            </div>
          </div>
        )}

        {snapshot?.warnings.map(warning => <div key={warning} role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{warning}</div>)}

        {snapshot?.account && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-gray-200 py-4">
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold text-gray-900">{snapshot.account.name}</p>
              <p className="mt-1 break-all font-mono text-xs text-gray-500">{snapshot.account.id}{snapshot.account.country ? ` / ${snapshot.account.country}` : ''}</p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className={`flex items-center gap-1.5 ${snapshot.account.chargesEnabled ? 'text-emerald-700' : 'text-amber-800'}`}>{snapshot.account.chargesEnabled ? <Check className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}Payments {snapshot.account.chargesEnabled ? 'enabled' : 'disabled'}</span>
              <span className={snapshot.account.payoutsEnabled ? 'text-emerald-700' : 'text-amber-800'}>Payouts {snapshot.account.payoutsEnabled ? 'enabled' : 'disabled'}</span>
              <a href={`https://dashboard.stripe.com/${snapshot.mode === 'test' ? 'test/' : ''}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-gray-600 hover:text-[#1F3A2E]">Stripe Dashboard<ExternalLink className="h-3.5 w-3.5" /></a>
            </div>
          </div>
        )}

        <section aria-labelledby="balance-heading">
          <h2 id="balance-heading" className="mb-4 text-base font-semibold text-gray-900">Account balance</h2>
          {!snapshot && loading ? <div className="h-24 animate-pulse rounded-lg bg-gray-100" aria-label="Loading balances" /> : snapshot ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 text-xs text-gray-500"><tr><th className="pb-3 font-medium">Currency</th><th className="pb-3 text-right font-medium">Available</th><th className="pb-3 pl-4 text-right font-medium">Pending</th>{showReserved && <th className="pb-3 pl-4 text-right font-medium">Connect reserve</th>}</tr></thead>
                <tbody>{snapshot.balances.map(balance => <tr key={balance.currency} className="border-b border-gray-100 tabular-nums"><td className="py-4 pr-4 font-medium uppercase text-gray-600">{balance.currency}</td><td className="whitespace-nowrap py-4 text-right text-xl font-semibold text-gray-900">{formatStripeMoney(balance.available, balance.currency)}</td><td className="whitespace-nowrap py-4 pl-4 text-right text-xl font-semibold text-gray-600">{formatStripeMoney(balance.pending, balance.currency)}</td>{showReserved && <td className="whitespace-nowrap py-4 pl-4 text-right text-gray-600">{formatStripeMoney(balance.reserved, balance.currency)}</td>}</tr>)}</tbody>
              </table>
              {snapshot.balances.length === 0 && <p className="py-6 text-sm text-gray-500">No balances reported by Stripe.</p>}
            </div>
          ) : <p className="text-sm text-gray-500">Balance unavailable.</p>}
        </section>

        <section aria-labelledby="checkout-sessions-heading" className="border-t border-gray-200 pt-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><h2 id="checkout-sessions-heading" className="text-base font-semibold text-gray-900">Recent Checkout Sessions</h2><span className="text-xs text-gray-500">Current checkout flow · latest 25</span></div>
          <p className="mb-4 text-sm text-gray-500">A saved delivery address is not a paid order. Stripe reports payment completion separately below.</p>
          <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500"><tr><th className="px-4 py-3 font-medium">Created (UTC)</th><th className="px-4 py-3 font-medium">Session</th><th className="px-4 py-3 font-medium">Checkout</th><th className="px-4 py-3 font-medium">Payment</th><th className="px-4 py-3 font-medium">Delivery address</th><th className="px-4 py-3 text-right font-medium">Total</th></tr></thead>
              <tbody>{loading && !snapshot ? <tr><td colSpan={6} className="h-28 text-center text-gray-500">Loading Checkout Sessions...</td></tr> : snapshot?.checkoutSessions?.data.length ? snapshot.checkoutSessions.data.map(session => (
                <tr key={session.id} className="border-b border-gray-100 last:border-b-0">
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">{formatStripeDate(session.created, true)}</td>
                  <td className="max-w-[260px] px-4 py-3"><p className="truncate font-mono text-xs text-gray-800" title={session.id}>{session.id}</p>{session.orderId && <Link href="/admin/orders" className="mt-1 inline-block text-xs text-[#1F3A2E] underline" title={session.orderId}>Saved order linked</Link>}{session.paymentIntentId && <p className="mt-1 truncate font-mono text-xs text-gray-500" title={session.paymentIntentId}>{session.paymentIntentId}</p>}</td>
                  <td className="px-4 py-3 text-xs capitalize text-gray-600">{session.status}</td>
                  <td className="px-4 py-3"><span className={`inline-block rounded px-2 py-1 text-xs capitalize ${session.paymentStatus === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{session.paymentStatus.replaceAll('_', ' ')}</span></td>
                  <td className="px-4 py-3 text-xs text-gray-600">{session.hasShipping ? 'Saved to Stripe' : 'Not saved'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-gray-900">{session.amountTotal !== null && session.currency ? formatStripeMoney(session.amountTotal, session.currency) : '—'}</td>
                </tr>
              )) : <tr><td colSpan={6} className="h-28 text-center text-gray-500">No Checkout Sessions available.</td></tr>}</tbody>
            </table>
          </div>
          {snapshot?.checkoutSessions?.hasMore && <p className="mt-2 text-xs text-gray-500">Showing the latest 25 sessions. Use date filters below or Stripe Dashboard for older sessions.</p>}
        </section>

        <div className="grid gap-6 xl:grid-cols-2">
          <section aria-labelledby="payouts-heading" className="border-t border-gray-200 pt-6">
            <div className="mb-4 flex items-center justify-between gap-3"><h2 id="payouts-heading" className="text-base font-semibold text-gray-900">Recent payouts</h2><span className="text-xs text-gray-500">Includes failed and canceled</span></div>
            <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500"><tr><th className="px-4 py-3 font-medium">Created (UTC)</th><th className="px-4 py-3 font-medium">Payout</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 text-right font-medium">Amount</th><th className="px-4 py-3 font-medium">Arrival</th></tr></thead>
                <tbody>
                  {loading && !snapshot ? <tr><td colSpan={5} className="h-28 text-center text-sm text-gray-500"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[#1F3A2E]" />Loading payouts...</td></tr> : snapshot?.payouts.data.length ? snapshot.payouts.data.map(payout => {
                    const failed = ['failed', 'canceled'].includes(payout.status);
                    return <tr key={payout.id} className="border-b border-gray-100 last:border-b-0">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">{formatStripeDate(payout.created, true)}</td>
                      <td className="max-w-[190px] px-4 py-3"><p className="font-medium text-gray-800">{payout.id}</p><p className="mt-1 truncate text-xs text-gray-500" title={payout.failureMessage || payout.description || payout.id}>{payout.failureMessage || payout.description || `${payout.type || 'bank'} ${payout.method || ''}`}</p></td>
                      <td className="px-4 py-3"><span className={`inline-block rounded px-2 py-1 text-xs capitalize ${failed ? 'bg-red-50 text-red-700' : payout.status === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{payout.status.replaceAll('_', ' ')}</span></td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-gray-900">{formatStripeMoney(payout.amount, payout.currency)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">{payout.arrivalDate ? formatStripeDate(payout.arrivalDate) : '—'}</td>
                    </tr>;
                  }) : <tr><td colSpan={5} className="h-28 text-center text-sm text-gray-500">{error ? 'Payouts unavailable.' : 'No recent payouts.'}</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="payment-attempts-heading" className="border-t border-gray-200 pt-6">
            <div className="mb-4 flex items-center justify-between gap-3"><h2 id="payment-attempts-heading" className="text-base font-semibold text-gray-900">Recent PaymentIntents</h2><span className="text-xs text-gray-500">Includes the previous checkout flow</span></div>
            <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500"><tr><th className="px-4 py-3 font-medium">Created (UTC)</th><th className="px-4 py-3 font-medium">Payment</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 text-right font-medium">Amount</th></tr></thead>
                <tbody>
                  {loading && !snapshot ? <tr><td colSpan={4} className="h-28 text-center text-sm text-gray-500"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[#1F3A2E]" />Loading payment attempts...</td></tr> : snapshot?.paymentAttempts.data.length ? snapshot.paymentAttempts.data.map(payment => {
                    const presentation = paymentAttemptPresentation(payment);
                    return <tr key={payment.id} className="border-b border-gray-100 last:border-b-0">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">{formatStripeDate(payment.created, true)}</td>
                      <td className="max-w-[220px] px-4 py-3"><p className="font-medium text-gray-800">{payment.id}</p><p className="mt-1 truncate text-xs text-gray-500" title={presentation.detail}>{presentation.detail}</p></td>
                      <td className="px-4 py-3"><span className={`inline-block rounded px-2 py-1 text-xs ${presentation.className}`}>{presentation.label}</span></td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-gray-900">{formatStripeMoney(payment.amount, payment.currency)}</td>
                    </tr>;
                  }) : <tr><td colSpan={4} className="h-28 text-center text-sm text-gray-500">{error ? 'Payment attempts unavailable.' : 'No recent payment attempts.'}</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <section aria-labelledby="transactions-heading" className="border-t border-gray-200 pt-6">
          <div className="mb-4 flex items-center justify-between gap-3"><h2 id="transactions-heading" className="text-base font-semibold text-gray-900">Balance transactions</h2><span className="text-xs text-gray-500">UTC</span></div>
          <form onSubmit={event => { event.preventDefault(); setView({ filters: { ...draft, currency: draft.currency.trim().toLowerCase() }, cursor: null, previous: [], scope: null }); }} className="mb-5 grid grid-cols-2 items-end gap-3 md:grid-cols-[1fr_1fr_1.3fr_0.8fr_auto]">
            <label className="min-w-0 text-xs font-medium text-gray-600">From<input type="date" value={draft.from} max={draft.to || undefined} onChange={event => setDraft(current => ({ ...current, from: event.target.value }))} className={`${inputClass} mt-1.5`} /></label>
            <label className="min-w-0 text-xs font-medium text-gray-600">To<input type="date" value={draft.to} min={draft.from || undefined} onChange={event => setDraft(current => ({ ...current, to: event.target.value }))} className={`${inputClass} mt-1.5`} /></label>
            <label className="min-w-0 text-xs font-medium text-gray-600">Type<select value={draft.type} onChange={event => setDraft(current => ({ ...current, type: event.target.value }))} className={`${inputClass} mt-1.5`}><option value="">All types</option>{STRIPE_TRANSACTION_FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="min-w-0 text-xs font-medium text-gray-600">Currency<input value={draft.currency} onChange={event => setDraft(current => ({ ...current, currency: event.target.value.toUpperCase() }))} placeholder="All" maxLength={3} pattern="[A-Za-z]{3}|" className={`${inputClass} mt-1.5 uppercase`} /></label>
            <button type="submit" disabled={loading} className="h-10 rounded-lg bg-[#1F3A2E] px-4 text-sm font-medium text-white hover:bg-[#16221C] disabled:opacity-50">Apply filters</button>
          </form>

          <div className="relative overflow-hidden rounded-lg border border-gray-200 bg-white" aria-busy={loading}>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Balance transaction table">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500"><tr><th className="px-4 py-3 font-medium">Created (UTC)</th><th className="px-4 py-3 font-medium">Transaction</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 text-right font-medium">Gross</th><th className="px-4 py-3 text-right font-medium">Fee</th><th className="px-4 py-3 text-right font-medium">Net</th><th className="w-12"><span className="sr-only">Details</span></th></tr></thead>
                <tbody>
                  {loading ? <tr><td colSpan={7} className="h-56 text-center text-sm text-gray-500"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[#1F3A2E]" />Loading transactions...</td></tr> : snapshot?.transactions.data.length ? snapshot.transactions.data.map(transaction => (
                    <Fragment key={transaction.id}>
                      <tr className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50/70">
                        <td className="whitespace-nowrap px-4 py-4 text-xs text-gray-500">{formatStripeDate(transaction.created, true)}</td>
                        <td className="max-w-[280px] px-4 py-4"><p className="break-words font-medium capitalize text-gray-800">{transaction.type.replaceAll('_', ' ')}</p><p className="mt-1 truncate text-xs text-gray-500" title={transaction.description || transaction.id}>{transaction.description || transaction.id}</p></td>
                        <td className="px-4 py-4"><span className={`inline-block rounded px-2 py-1 text-xs capitalize ${transaction.status === 'available' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{transaction.status}</span></td>
                        <td className="whitespace-nowrap px-4 py-4 text-right tabular-nums text-gray-800">{formatStripeMoney(transaction.amount, transaction.currency)}</td>
                        <td className="whitespace-nowrap px-4 py-4 text-right tabular-nums text-gray-500">{formatStripeMoney(transaction.fee, transaction.currency)}</td>
                        <td className={`whitespace-nowrap px-4 py-4 text-right font-medium tabular-nums ${transaction.net < 0 ? 'text-red-700' : 'text-gray-900'}`}>{formatStripeMoney(transaction.net, transaction.currency)}</td>
                        <td className="pr-3"><button type="button" onClick={() => setExpanded(current => current === transaction.id ? null : transaction.id)} aria-expanded={expanded === transaction.id} aria-controls={`details-${transaction.id}`} aria-label={`Details for ${transaction.id}`} title="Transaction details" className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"><ChevronDown className={`h-4 w-4 transition-transform ${expanded === transaction.id ? 'rotate-180' : ''}`} /></button></td>
                      </tr>
                      {expanded === transaction.id && <tr id={`details-${transaction.id}`} className="border-b border-gray-200 bg-gray-50"><td colSpan={7} className="px-4 py-4"><dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-xs"><div><dt className="text-gray-500">Transaction ID</dt><dd className="mt-1 break-all font-mono text-gray-800">{transaction.id}</dd></div><div><dt className="text-gray-500">Source ID</dt><dd className="mt-1 break-all font-mono text-gray-800">{transaction.source || 'Not provided'}</dd></div><div><dt className="text-gray-500">Available on (UTC)</dt><dd className="mt-1 text-gray-800">{formatStripeDate(transaction.availableOn)}</dd></div><div><dt className="text-gray-500">Reporting category / currency</dt><dd className="mt-1 text-gray-800">{transaction.reportingCategory.replaceAll('_', ' ')} / {transaction.currency.toUpperCase()}{transaction.exchangeRate ? ` / FX ${transaction.exchangeRate}` : ''}</dd></div></dl></td></tr>}
                    </Fragment>
                  )) : <tr><td colSpan={7} className="h-56 text-center text-gray-500">{error ? 'Transactions unavailable.' : 'No transactions match these filters.'}</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-4 py-3 text-xs text-gray-500">
              <span>{loading ? 'Loading...' : `${snapshot?.transactions.data.length || 0} transactions`}</span>
              <div className="flex items-center gap-3">
                <button type="button" title="Previous page" aria-label="Previous page" className={iconButton} disabled={loading || view.previous.length === 0} onClick={() => setView(current => ({ ...current, cursor: current.previous.at(-1) || null, previous: current.previous.slice(0, -1) }))}><ArrowLeft className="h-4 w-4" /></button>
                <span className="min-w-12 text-center tabular-nums">Page {view.previous.length + 1}</span>
                <button type="button" title="Next page" aria-label="Next page" className={iconButton} disabled={loading || Boolean(error) || !snapshot?.transactions.nextCursor} onClick={() => { if (snapshot?.transactions.nextCursor) setView(current => ({ ...current, cursor: snapshot.transactions.nextCursor, previous: [...current.previous, current.cursor], scope: snapshot.accountScope })); }}><ArrowRight className="h-4 w-4" /></button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </AdminLayout>
  );
}
