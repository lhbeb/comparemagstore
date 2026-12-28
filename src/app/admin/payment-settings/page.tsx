"use client";

import { useState, useEffect } from 'react';
import AdminLayout from '@/components/AdminLayout';
import { CreditCard, Save, ShieldOff, Eye, EyeOff, AlertCircle, RefreshCw, CheckCircle2, XCircle, KeyRound } from 'lucide-react';

interface StripeAccountHistoryEntry {
    id: string;
    stripeAccountId: string;
    label: string;
    mode: 'test' | 'live';
    publishableKey: string;
    secretKeyMasked: string;
    linkedBy: string | null;
    linkedAt: string;
    lastLinkedAt: string;
    linkedCount: number;
    lastRevealedAt: string | null;
    lastRevealedBy: string | null;
    orderCount: number;
    paymentCount: number;
    grossPaymentTotals: Array<{ currency: string; amount: number }>;
    ordersTruncated: boolean;
    orders: Array<{
        id: string;
        orderNumber: number | null;
        product: string;
        amount: number;
        status: string;
        paymentStatus: string | null;
        paidAt: string | null;
        createdAt: string;
    }>;
}

interface StripeBalanceStatus {
    payment: 'unpaid' | 'processing' | 'paid' | 'refunded' | 'unknown';
    balance: 'pending' | 'available' | 'not_applicable' | 'unknown';
    availableOn: string | null;
}

interface SquareCredentialUi {
    applicationId: string;
    accessTokenMasked: string;
    locationId: string;
    webhookConfigured: boolean;
    webhookUrl?: string;
}

interface SquareAccountHistoryEntry {
    id: string;
    merchantId: string;
    label: string;
    mode: 'sandbox' | 'production';
    applicationId: string;
    locationId: string;
    accessTokenMasked: string;
    linkedBy: string | null;
    linkedAt: string;
    lastLinkedAt: string;
    linkedCount: number;
    orderCount: number;
    paymentCount: number;
    pendingCount: number;
    grossPaymentTotals: Array<{ currency: string; amount: number }>;
    ordersTruncated: boolean;
    orders: Array<{
        id: string;
        orderNumber: number | null;
        product: string;
        amount: number;
        status: string;
        paymentStatus: string | null;
        paidAt: string | null;
        createdAt: string;
        currency: string;
    }>;
}

export default function PaymentSettingsPage() {
    const [adminRole, setAdminRole] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    
    // Form state
    const [publishableKey, setPublishableKey] = useState('');
    const [secretKey, setSecretKey] = useState('');
    const [mode, setMode] = useState('live');
    const [stripeAccountLabel, setStripeAccountLabel] = useState('');
    const [showSecret, setShowSecret] = useState(false);
    const [isConfigured, setIsConfigured] = useState(false);
    const [stripeAccounts, setStripeAccounts] = useState<StripeAccountHistoryEntry[]>([]);
    const [stripeHistoryLoading, setStripeHistoryLoading] = useState(false);
    const [stripeHistoryError, setStripeHistoryError] = useState('');
    const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied'>('idle');
    const [stripeHistoryUnassignedCount, setStripeHistoryUnassignedCount] = useState(0);
    const [revealedStripeKeys, setRevealedStripeKeys] = useState<Record<string, string>>({});
    const [revealingStripeKeyId, setRevealingStripeKeyId] = useState<string | null>(null);
    const [expandedStripeAccountId, setExpandedStripeAccountId] = useState<string | null>(null);
    const [stripeBalanceStatuses, setStripeBalanceStatuses] = useState<Record<string, Record<string, StripeBalanceStatus>>>({});
    const [stripeBalanceLoadingId, setStripeBalanceLoadingId] = useState<string | null>(null);
    const [squareEnabled, setSquareEnabled] = useState(false);
    const [squareMode, setSquareMode] = useState<'sandbox' | 'production'>('sandbox');
    const [squareCredentials, setSquareCredentials] = useState<Record<string, SquareCredentialUi>>({});
    const [squareApplicationId, setSquareApplicationId] = useState('');
    const [squareAccessToken, setSquareAccessToken] = useState('');
    const [squareLocationId, setSquareLocationId] = useState('');
    const [squareMakeWebhookUrl, setSquareMakeWebhookUrl] = useState('');
    const [squareSaving, setSquareSaving] = useState(false);
    const [squareAccounts, setSquareAccounts] = useState<SquareAccountHistoryEntry[]>([]);
    const [squareHistoryLoading, setSquareHistoryLoading] = useState(false);
    const [squareHistoryError, setSquareHistoryError] = useState('');
    const [squareHistoryUnassignedCount, setSquareHistoryUnassignedCount] = useState(0);
    const [expandedSquareAccountId, setExpandedSquareAccountId] = useState<string | null>(null);
    const [revealedSquareTokens, setRevealedSquareTokens] = useState<Record<string, string>>({});
    const [revealingSquareTokenId, setRevealingSquareTokenId] = useState<string | null>(null);
    
    // PayPal Direct redirect state
    const [paypalEmail, setPaypalEmail] = useState('');
    const [isPaypalConfigured, setIsPaypalConfigured] = useState(false);
    const [isPaypalSaving, setIsPaypalSaving] = useState(false);

    // PayPal Orders API state
    const [paypalApiMerchantEmail, setPaypalApiMerchantEmail] = useState('');
    const [paypalApiClientId, setPaypalApiClientId] = useState('');
    const [paypalApiClientSecret, setPaypalApiClientSecret] = useState('');
    const [paypalApiMode, setPaypalApiMode] = useState<'sandbox' | 'live'>('sandbox');
    const [showPaypalApiSecret, setShowPaypalApiSecret] = useState(false);
    const [isPaypalApiConfigured, setIsPaypalApiConfigured] = useState(false);
    const [isPaypalApiSaving, setIsPaypalApiSaving] = useState(false);
    
    // Feedback
    const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

    // Initial load
    useEffect(() => {
        const getRole = () => {
            const cookies = document.cookie.split(';');
            const roleCookie = cookies.find(c => c.trim().startsWith('admin_role='));
            const emailCookie = cookies.find(c => c.trim().startsWith('admin_email='));
            const email = emailCookie?.split('=')[1]?.trim().toLowerCase();
            if (email === 'elmahboubimehdi@gmail.com' || email === 'matrix01mehdi@gmail.com') {
                return 'SUPER_ADMIN';
            }
            const rawRole = roleCookie?.split('=')[1]?.trim();
            if (rawRole) {
                const norm = rawRole.toUpperCase().replace(/-/g, '_');
                if (norm === 'SUPER_ADMIN') return 'SUPER_ADMIN';
                return norm;
            }
            const token = localStorage.getItem('admin_token');
            if (token) {
                try {
                    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
                    if (['elmahboubimehdi@gmail.com', 'matrix01mehdi@gmail.com'].includes(payload.email?.toLowerCase())) {
                        return 'SUPER_ADMIN';
                    }
                    if (payload.role) {
                        const norm = payload.role.toUpperCase().replace(/-/g, '_');
                        return norm === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : norm;
                    }
                } catch {}
            }
            return null;
        };
        const role = getRole() || '';
        setAdminRole(role);

        fetchSettings();
        fetchSquareSettings();
        if (role === 'SUPER_ADMIN') {
            fetchStripeAccountHistory();
            fetchSquareAccountHistory();
        }
    }, []);

    const fetchSettings = async () => {
        try {
            const token = localStorage.getItem('admin_token');
            const res = await fetch('/api/admin/payment-settings', {
                headers: {
                    ...(token && { Authorization: `Bearer ${token}` }),
                }
            });
            
            if (res.ok) {
                const data = await res.json();
                
                // Stripe data
                if (data.stripe?.isConfigured) {
                    setIsConfigured(true);
                    setPublishableKey(data.stripe.publishableKey || '');
                    setSecretKey(data.stripe.secretKey || '');
                    setMode(data.stripe.mode || 'live');
                }

                // PayPal data
                if (data.paypal?.isConfigured) {
                    setIsPaypalConfigured(true);
                    setPaypalEmail(data.paypal.payeeEmail || '');
                }

                if (data.paypalApi?.isConfigured) {
                    setIsPaypalApiConfigured(true);
                    setPaypalApiMerchantEmail(data.paypalApi.merchantEmail || '');
                    setPaypalApiClientId(data.paypalApi.clientId || '');
                    setPaypalApiClientSecret(data.paypalApi.clientSecret || '');
                    setPaypalApiMode(data.paypalApi.mode === 'live' ? 'live' : 'sandbox');
                }
            } else if (res.status === 401) {
                console.log("Unauthorized to fetch settings");
            }
        } catch (error) {
            console.error('Failed to fetch payment settings:', error);
        } finally {
            setIsLoading(false);
        }
    };

    const fetchSquareSettings = async () => {
        try {
            const token = localStorage.getItem('admin_token');
            const res = await fetch('/api/admin/square-settings', {
                cache: 'no-store', headers: { ...(token && { Authorization: `Bearer ${token}` }) },
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not load Square settings.');
            const creds = data.credentials || {};
            setSquareEnabled(Boolean(data.enabled));
            setSquareMode(data.mode === 'production' ? 'production' : 'sandbox');
            setSquareCredentials(creds);
            setSquareMakeWebhookUrl(data.makeWebhookUrl || '');
            const current = creds[data.mode] || {};
            setSquareApplicationId(current.applicationId || '');
            setSquareLocationId(current.locationId || '');
        } catch (error) {
            setStatusMessage({ type: 'error', text: error instanceof Error ? error.message : 'Could not load Square settings.' });
        }
    };

    const fetchSquareAccountHistory = async () => {
        setSquareHistoryLoading(true);
        setSquareHistoryError('');
        try {
            const token = localStorage.getItem('admin_token');
            const response = await fetch('/api/admin/square-account-history', {
                cache: 'no-store', headers: { ...(token && { Authorization: `Bearer ${token}` }) },
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Could not load Square account history.');
            setSquareAccounts(data.accounts || []);
            setSquareHistoryUnassignedCount(data.unassignedLegacyOrderCount || 0);
        } catch (error) {
            setSquareHistoryError(error instanceof Error ? error.message : 'Could not load Square account history.');
        } finally {
            setSquareHistoryLoading(false);
        }
    };

    const toggleSquareTokenReveal = async (accountId: string) => {
        if (revealedSquareTokens[accountId]) {
            setRevealedSquareTokens(current => {
                const next = { ...current };
                delete next[accountId];
                return next;
            });
            return;
        }
        setRevealingSquareTokenId(accountId);
        try {
            const token = localStorage.getItem('admin_token');
            const response = await fetch(`/api/admin/square-account-history/${accountId}/reveal`, {
                cache: 'no-store', headers: { ...(token && { Authorization: `Bearer ${token}` }) },
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Could not reveal this Square token.');
            setRevealedSquareTokens(current => ({ ...current, [accountId]: data.accessToken }));
            await fetchSquareAccountHistory();
        } catch (error) {
            setSquareHistoryError(error instanceof Error ? error.message : 'Could not reveal this Square token.');
        } finally {
            setRevealingSquareTokenId(null);
        }
    };

    const changeSquareMode = (nextMode: 'sandbox' | 'production') => {
        setSquareMode(nextMode);
        const current = squareCredentials[nextMode] || {} as SquareCredentialUi;
        setSquareApplicationId(current.applicationId || '');
        setSquareLocationId(current.locationId || '');
        setSquareAccessToken('');
    };

    const saveSquareSettings = async (event: React.FormEvent) => {
        event.preventDefault();
        setSquareSaving(true);
        setStatusMessage(null);
        try {
            const token = localStorage.getItem('admin_token');
            const response = await fetch('/api/admin/square-settings', {
                method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
                body: JSON.stringify({
                    enabled: true, mode: squareMode, applicationId: squareApplicationId,
                    accessToken: squareAccessToken, locationId: squareLocationId,
                    makeWebhookUrl: squareMakeWebhookUrl,
                }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Could not save Square settings.');
            setSquareEnabled(true);
            setStatusMessage({ type: 'success', text: data.message || 'Square settings saved.' });
            setSquareAccessToken('');
            await fetchSquareSettings();
            if (adminRole === 'SUPER_ADMIN') await fetchSquareAccountHistory();
        } catch (error) {
            setStatusMessage({ type: 'error', text: error instanceof Error ? error.message : 'Could not save Square settings.' });
        } finally {
            setSquareSaving(false);
        }
    };

    const copyStripeHistory = async () => {
        setCopyState('copying');
        setStripeHistoryError('');
        try {
            const loadText = async () => {
                const token = localStorage.getItem('admin_token');
                const response = await fetch('/api/admin/stripe-account-history?scope=all', {
                    cache: 'no-store', headers: token ? { Authorization: `Bearer ${token}` } : {},
                });
                if (!response.ok) throw new Error('Could not fetch the full Stripe history.');
                return JSON.stringify(await response.json(), null, 2);
            };
            if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
                await navigator.clipboard.write([new ClipboardItem({
                    'text/plain': loadText().then(text => new Blob([text], { type: 'text/plain' })),
                })]);
            } else {
                await navigator.clipboard.writeText(await loadText());
            }
            setCopyState('copied');
        } catch {
            setCopyState('idle');
            setStripeHistoryError('Could not copy the history. Check your connection and clipboard permission, then try again.');
        }
    };

    const fetchStripeAccountHistory = async () => {
        setStripeHistoryLoading(true);
        setStripeHistoryError('');
        try {
            const token = localStorage.getItem('admin_token');
            const res = await fetch('/api/admin/stripe-account-history', {
                cache: 'no-store',
                headers: { ...(token && { Authorization: `Bearer ${token}` }) },
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not load Stripe account history.');
            setStripeAccounts(data.accounts || []);
            setStripeHistoryUnassignedCount(data.unassignedLegacyOrderCount || 0);
        } catch (error) {
            setStripeHistoryError(error instanceof Error ? error.message : 'Could not load Stripe account history.');
        } finally {
            setStripeHistoryLoading(false);
        }
    };

    const fetchStripeBalanceStatuses = async (accountId: string) => {
        setStripeBalanceLoadingId(accountId);
        setStripeHistoryError('');
        try {
            const token = localStorage.getItem('admin_token');
            const res = await fetch(`/api/admin/stripe-account-history/${accountId}/payments`, {
                cache: 'no-store',
                headers: { ...(token && { Authorization: `Bearer ${token}` }) },
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not check Stripe payment balances.');
            setStripeBalanceStatuses(current => ({ ...current, [accountId]: data.statuses || {} }));
        } catch (error) {
            setStripeHistoryError(error instanceof Error ? error.message : 'Could not check Stripe payment balances.');
        } finally {
            setStripeBalanceLoadingId(null);
        }
    };

    const toggleStripeKeyReveal = async (accountId: string) => {
        if (revealedStripeKeys[accountId]) {
            setRevealedStripeKeys(current => {
                const next = { ...current };
                delete next[accountId];
                return next;
            });
            return;
        }
        setRevealingStripeKeyId(accountId);
        try {
            const token = localStorage.getItem('admin_token');
            const res = await fetch(`/api/admin/stripe-account-history/${accountId}/reveal`, {
                cache: 'no-store',
                headers: { ...(token && { Authorization: `Bearer ${token}` }) },
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not reveal this key.');
            setRevealedStripeKeys(current => ({ ...current, [accountId]: data.secretKey }));
            await fetchStripeAccountHistory();
        } catch (error) {
            setStripeHistoryError(error instanceof Error ? error.message : 'Could not reveal this key.');
        } finally {
            setRevealingStripeKeyId(null);
        }
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSaving(true);
        setStatusMessage(null);

        // Validation
        if (!publishableKey.startsWith('pk_')) {
            setStatusMessage({ type: 'error', text: 'Publishable Key must start with pk_' });
            setIsSaving(false);
            return;
        }
        
        if (secretKey.includes('*')) {
            setStatusMessage({ type: 'error', text: 'Please enter the full secret key replacing the masked value' });
            setIsSaving(false);
            return;
        }

        if (!secretKey.startsWith('sk_') && !secretKey.startsWith('rk_')) {
            setStatusMessage({ type: 'error', text: 'Secret Key must start with sk_ or rk_' });
            setIsSaving(false);
            return;
        }

        try {
            const token = localStorage.getItem('admin_token');
            const res = await fetch('/api/admin/payment-settings', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token && { Authorization: `Bearer ${token}` }),
                },
                body: JSON.stringify({
                    provider: 'stripe',
                    publishableKey,
                    secretKey,
                    mode,
                    accountLabel: stripeAccountLabel,
                })
            });

            const data = await res.json();

            if (res.ok) {
                setStatusMessage({ type: 'success', text: data.stripeAccount?.id
                    ? `Payment settings saved for ${data.stripeAccount.label} (${data.stripeAccount.id}).`
                    : 'Payment settings saved successfully.' });
                // Re-fetch to get masked version back
                await Promise.all([
                    fetchSettings(),
                    adminRole === 'SUPER_ADMIN' ? fetchStripeAccountHistory() : Promise.resolve(),
                ]);
            } else {
                setStatusMessage({ type: 'error', text: data.error || 'Failed to save settings' });
            }
        } catch (error) {
            setStatusMessage({ type: 'error', text: 'An unexpected error occurred.' });
        } finally {
            setIsSaving(false);
        }
    };

    const handleSavePaypal = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsPaypalSaving(true);
        setStatusMessage(null);

        if (!paypalEmail.includes('@')) {
            setStatusMessage({ type: 'error', text: 'Please enter a valid email address' });
            setIsPaypalSaving(false);
            return;
        }

        try {
            const token = localStorage.getItem('admin_token');
            const res = await fetch('/api/admin/payment-settings', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token && { Authorization: `Bearer ${token}` }),
                },
                body: JSON.stringify({
                    provider: 'paypal-direct',
                    payeeEmail: paypalEmail,
                })
            });

            const data = await res.json();

            if (res.ok) {
                setStatusMessage({ type: 'success', text: 'PayPal settings saved successfully.' });
                fetchSettings();
            } else {
                setStatusMessage({ type: 'error', text: data.error || 'Failed to save settings' });
            }
        } catch (error) {
            setStatusMessage({ type: 'error', text: 'An unexpected error occurred.' });
        } finally {
            setIsPaypalSaving(false);
        }
    };

    const handleSavePaypalApi = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsPaypalApiSaving(true);
        setStatusMessage(null);

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalApiMerchantEmail.trim())) {
            setStatusMessage({ type: 'error', text: 'Please enter a valid PayPal merchant email.' });
            setIsPaypalApiSaving(false);
            return;
        }

        if (!paypalApiClientId.trim()) {
            setStatusMessage({ type: 'error', text: 'PayPal Client ID is required.' });
            setIsPaypalApiSaving(false);
            return;
        }

        if (!isPaypalApiConfigured && !paypalApiClientSecret.trim()) {
            setStatusMessage({ type: 'error', text: 'PayPal Client Secret is required.' });
            setIsPaypalApiSaving(false);
            return;
        }

        try {
            const token = localStorage.getItem('admin_token');
            const res = await fetch('/api/admin/payment-settings', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token && { Authorization: `Bearer ${token}` }),
                },
                body: JSON.stringify({
                    provider: 'paypal-api',
                    merchantEmail: paypalApiMerchantEmail,
                    clientId: paypalApiClientId,
                    clientSecret: paypalApiClientSecret,
                    mode: paypalApiMode,
                }),
            });

            const data = await res.json();
            if (res.ok) {
                setStatusMessage({ type: 'success', text: data.message || 'PayPal API settings saved.' });
                await fetchSettings();
            } else {
                setStatusMessage({ type: 'error', text: data.error || 'Failed to save PayPal API settings.' });
            }
        } catch {
            setStatusMessage({ type: 'error', text: 'Could not verify PayPal credentials. Please try again.' });
        } finally {
            setIsPaypalApiSaving(false);
        }
    };

    const isAuthorized =
        adminRole === 'SUPER_ADMIN' ||
        adminRole === 'SUPER-ADMIN' ||
        adminRole === 'REGULAR_ADMIN' ||
        adminRole === 'ADMIN';

    return (
        <AdminLayout
            title="Payment Settings"
            subtitle="Manage Stripe, Square, PayPal Redirect, and PayPal Orders API settings."
        >
            {isLoading ? (
                <div className="flex items-center justify-center py-24">
                    <RefreshCw className="h-8 w-8 text-gray-400 animate-spin" />
                </div>
            ) : !isAuthorized ? (
                <div className="flex flex-col items-center justify-center py-24 text-center">
                    <div className="w-20 h-20 rounded-2xl bg-gray-100 flex items-center justify-center mb-6">
                        <ShieldOff className="h-10 w-10 text-gray-400" />
                    </div>
                    <h2 className="text-xl font-bold text-[#262626] mb-2">Admin Only</h2>
                    <p className="text-gray-500 max-w-sm text-sm leading-relaxed">
                        Payment settings are restricted to <strong>Admin</strong> accounts.
                        Please contact an Administrator if you need access.
                    </p>
                </div>
            ) : (
                <div className="max-w-6xl space-y-6">
                    {statusMessage && (
                        <div className={`p-4 rounded-xl flex items-start gap-3 ${
                            statusMessage.type === 'success' ? 'bg-green-50 border border-green-200 text-green-800' : 'bg-red-50 border border-red-200 text-red-800'
                        }`}>
                            {statusMessage.type === 'success' ? (
                                <CheckCircle2 className="h-5 w-5 flex-shrink-0 mt-0.5 text-green-600" />
                            ) : (
                                <XCircle className="h-5 w-5 flex-shrink-0 mt-0.5 text-red-600" />
                            )}
                            <div className="text-sm font-medium">{statusMessage.text}</div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">

                        {/* Stripe Configuration Card */}
                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                            <div className="flex items-center gap-4">
                                <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center flex-shrink-0">
                                    <CreditCard className="h-5 w-5" />
                                </div>
                                <div>
                                    <h3 className="font-semibold text-[#262626] text-base">Stripe Integration</h3>
                                    <div className="flex items-center gap-2 mt-1">
                                        <div className={`w-2 h-2 rounded-full ${isConfigured ? 'bg-green-500' : 'bg-gray-300'}`}></div>
                                        <p className="text-sm text-gray-500">{isConfigured ? 'Active & Configured' : 'Not Configured'}</p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <form onSubmit={handleSave} className="p-6 space-y-5">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Environment Mode</label>
                                <select
                                    value={mode}
                                    onChange={(e) => setMode(e.target.value)}
                                    className="w-full sm:w-1/2 px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#163780] focus:border-transparent text-sm"
                                >
                                    <option value="test">Test Mode</option>
                                    <option value="live">Live Mode</option>
                                </select>
                                <p className="text-xs text-gray-500 mt-1.5 ml-1">Controls which Stripe environment runs.</p>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Stripe account label <span className="text-gray-400 font-normal">(optional)</span></label>
                                <input
                                    type="text"
                                    value={stripeAccountLabel}
                                    onChange={(e) => setStripeAccountLabel(e.target.value)}
                                    placeholder="e.g. CompareMag US Live"
                                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#163780] focus:border-transparent text-sm"
                                />
                            </div>

                            <div className="pt-2">
                                <label className="block text-sm font-medium text-gray-700 mb-1">Publishable Key</label>
                                <input
                                    type="text"
                                    value={publishableKey}
                                    onChange={(e) => setPublishableKey(e.target.value)}
                                    placeholder="pk_..."
                                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#163780] focus:border-transparent text-sm font-mono"
                                    required
                                />
                                <p className="text-xs text-gray-500 mt-1.5 ml-1">Publicly exposed key used for frontend integrations.</p>
                            </div>

                            <div className="pt-2">
                                <label className="block text-sm font-medium text-gray-700 mb-1">Secret Key</label>
                                <div className="relative">
                                    <input
                                        type={showSecret ? "text" : "password"}
                                        value={secretKey}
                                        onChange={(e) => setSecretKey(e.target.value)}
                                        placeholder="sk_..."
                                        className="w-full px-4 py-2.5 pr-12 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#163780] focus:border-transparent text-sm font-mono"
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowSecret(!showSecret)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 rounded-md focus:outline-none"
                                    >
                                        {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                                <p className="text-xs text-amber-600 mt-1.5 ml-1 flex items-center gap-1">
                                    <AlertCircle className="h-3.5 w-3.5" />
                                    Stored encrypted. Full key reveal is restricted to Super Admins and recorded in the account history.
                                </p>
                            </div>

                            <div className="pt-6 border-t border-gray-100 flex justify-end">
                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#163780] text-white rounded-xl hover:bg-[#0D1321] transition-colors text-sm font-medium shadow-lg shadow-[#163780]/25 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {isSaving ? (
                                        <>
                                            <RefreshCw className="h-4 w-4 animate-spin" />
                                            Saving...
                                        </>
                                    ) : (
                                        <>
                                            <Save className="h-4 w-4" />
                                            Save Settings
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                        {adminRole === 'SUPER_ADMIN' && (
                            <section className="border-t border-gray-100 p-6 space-y-4" aria-label="Stripe account and payment history">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <h4 className="font-semibold text-[#262626]">Stripe Account History</h4>
                                        <p className="mt-1 text-xs text-gray-500">Each linked key is tied to the CompareMag orders created with that Stripe account.</p>
                                    </div>
                                    <button type="button" onClick={copyStripeHistory} disabled={copyState === 'copying'}
                                        className="inline-flex shrink-0 items-center rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                                        <span aria-live="polite">{copyState === 'copying' ? 'Copying…' : copyState === 'copied' ? 'Copied! Copy again' : 'Copy all history'}</span>
                                    </button>
                                    <button type="button" onClick={fetchStripeAccountHistory} disabled={stripeHistoryLoading}
                                        className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                                        <RefreshCw className={`h-3.5 w-3.5 ${stripeHistoryLoading ? 'animate-spin' : ''}`} /> Refresh
                                    </button>
                                </div>
                                {stripeHistoryError && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{stripeHistoryError}</div>}
                                {stripeHistoryUnassignedCount > 0 && (
                                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                                        {stripeHistoryUnassignedCount} older Stripe orders do not yet have an account link record, so they cannot be safely attributed to a specific account.
                                    </div>
                                )}
                                {stripeHistoryLoading && stripeAccounts.length === 0 ? (
                                    <div className="flex items-center gap-2 py-5 text-sm text-gray-500"><RefreshCw className="h-4 w-4 animate-spin" /> Loading account history…</div>
                                ) : stripeAccounts.length === 0 ? (
                                    <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">No Stripe account key history yet. Saving a verified key will create the first record.</div>
                                ) : (
                                    <div className="space-y-3">
                                        {stripeAccounts.map(account => {
                                            const isExpanded = expandedStripeAccountId === account.id;
                                            const revealedKey = revealedStripeKeys[account.id];
                                            return (
                                                <div key={account.id} className="rounded-xl border border-gray-200 bg-white p-4">
                                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                                        <div>
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <span className="font-semibold text-gray-900">{account.label}</span>
                                                                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${account.mode === 'live' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{account.mode.toUpperCase()}</span>
                                                            </div>
                                                            <div className="mt-1 font-mono text-xs text-gray-500">{account.stripeAccountId}</div>
                                                            <div className="mt-2 text-[11px] text-gray-500">Linked {new Date(account.linkedAt).toLocaleString()} · {account.linkedCount} link{account.linkedCount === 1 ? '' : 's'}{account.linkedBy ? ` · by ${account.linkedBy}` : ''}</div>
                                                        </div>
                                                        <div className="text-right text-xs text-gray-600">
                                                            <div><strong>{account.orderCount}</strong> orders</div>
                                                            <div><strong>{account.paymentCount}</strong> successful payments</div>
                                                            <div className="mt-1" title="Original value of successful orders, before refunds, disputes or fees">
                                                                Gross total <strong>{account.grossPaymentTotals.map(({ currency, amount }) =>
                                                                    new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)
                                                                ).join(' + ') || '$0.00'}</strong>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="mt-3 space-y-2 rounded-lg bg-gray-50 p-3">
                                                        <div className="break-all font-mono text-[11px] text-gray-600">{account.publishableKey}</div>
                                                        <div className="flex items-center gap-2">
                                                            <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-gray-800">{revealedKey || account.secretKeyMasked}</code>
                                                            <button type="button" onClick={() => toggleStripeKeyReveal(account.id)} disabled={revealingStripeKeyId === account.id}
                                                                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-xs font-medium text-[#163780] hover:bg-blue-50 disabled:opacity-50"
                                                                aria-label={revealedKey ? 'Hide full Stripe API key' : 'Reveal full Stripe API key'}
                                                                title={revealedKey ? 'Hide full key' : 'Reveal full key (audited)'}>
                                                                {revealingStripeKeyId === account.id ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : revealedKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5 animate-pulse" />}
                                                                {revealingStripeKeyId === account.id ? 'Loading' : revealedKey ? 'Hide' : 'Reveal'}
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className="mt-3 flex items-center justify-between gap-3">
                                                        <span className="text-xs text-gray-600">{account.orderCount} orders · {account.paymentCount} successful payments</span>
                                                        <button type="button" onClick={() => setExpandedStripeAccountId(isExpanded ? null : account.id)}
                                                            className="text-xs font-semibold text-[#163780] hover:underline">
                                                            {isExpanded ? 'Hide orders' : 'View orders'}
                                                        </button>
                                                    </div>
                                                    {isExpanded && (
                                                        <div className="mt-3 rounded-lg border border-gray-100">
                                                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50 p-2">
                                                                <p className="text-[11px] text-gray-600">Pending means CompareMag has not confirmed payment yet. Check live with Stripe to confirm; available means funds are in the Stripe balance, not necessarily paid out to your bank.</p>
                                                                <button type="button" onClick={() => fetchStripeBalanceStatuses(account.id)} disabled={stripeBalanceLoadingId === account.id}
                                                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] font-medium text-[#163780] hover:bg-blue-50 disabled:opacity-50">
                                                                    <RefreshCw className={`h-3 w-3 ${stripeBalanceLoadingId === account.id ? 'animate-spin' : ''}`} />
                                                                    {stripeBalanceLoadingId === account.id ? 'Checking Stripe…' : 'Check live payment status'}
                                                                </button>
                                                            </div>
                                                            <div className="max-h-72 overflow-auto">
                                                            {account.orders.length === 0 ? <p className="p-3 text-xs text-gray-500">No orders are assigned to this key yet.</p> : (
                                                                <table className="w-full text-left text-xs">
                                                                    <thead className="sticky top-0 bg-gray-50 text-gray-500"><tr><th className="p-2">Order</th><th className="p-2">Product</th><th className="p-2">Amount</th><th className="p-2">Payment / balance</th><th className="p-2">Date</th></tr></thead>
                                                                    <tbody>{account.orders.map(order => {
                                                                        const live = stripeBalanceStatuses[account.id]?.[order.id];
                                                                        const paid = live?.payment === 'paid' || live?.payment === 'refunded' || (!live && (Boolean(order.paidAt) || ['succeeded', 'partially_refunded', 'refunded', 'disputed', 'dispute_lost', 'dispute_won'].includes((order.paymentStatus || '').toLowerCase())));
                                                                        const isPending = live?.payment === 'processing';
                                                                        const label = live?.payment === 'refunded' ? 'Refunded / disputed'
                                                                            : paid && live?.balance === 'available' ? 'Paid · available in Stripe balance'
                                                                            : paid && live?.balance === 'pending' ? `Paid · balance pending${live.availableOn ? ` until ${new Date(live.availableOn).toLocaleDateString()}` : ''}`
                                                                            : paid ? 'Paid · balance status unknown'
                                                                            : isPending ? 'Payment processing'
                                                                            : live?.payment === 'unknown' ? 'Could not verify with Stripe'
                                                                            : 'Pending · payment not confirmed';
                                                                        return <tr key={order.id} className="border-t border-gray-100">
                                                                        <td className="whitespace-nowrap p-2">#{order.orderNumber || order.id.slice(0, 8)}</td>
                                                                        <td className="min-w-40 p-2">{order.product}</td>
                                                                        <td className="whitespace-nowrap p-2">${order.amount.toFixed(2)}</td>
                                                                        <td className="min-w-56 p-2"><span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-medium ${paid ? 'bg-green-50 text-green-700' : isPending ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-700'}`}>{label}</span></td>
                                                                        <td className="whitespace-nowrap p-2">{new Date(order.paidAt || order.createdAt).toLocaleDateString()}</td>
                                                                    </tr>})}</tbody>
                                                                </table>
                                                            )}
                                                            {account.ordersTruncated && <p className="border-t border-gray-100 p-2 text-[11px] text-gray-500">Showing the latest 250 of {account.orderCount} assigned orders.</p>}
                                                            {account.orders.length > 50 && <p className="border-t border-gray-100 p-2 text-[11px] text-gray-500">Live Stripe status is checked for the latest 50 orders in this account.</p>}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </section>
                        )}
                        </div>
                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden xl:col-span-2">
                            <div className="p-6 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-4">
                                    <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center"><CreditCard className="h-5 w-5" /></div>
                                    <div>
                                        <h3 className="font-semibold text-[#262626] text-base">Square Checkout Flow</h3>
                                        <p className="text-sm text-gray-500">Separate Square-hosted checkout through its own Make scenario.</p>
                                    </div>
                                </div>
                                <span className={`text-sm font-medium ${squareEnabled ? 'text-emerald-600' : 'text-gray-500'}`}>
                                    {squareEnabled ? 'Ready' : 'Not configured'}
                                </span>
                            </div>
                            <form onSubmit={saveSquareSettings} className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Square environment</label>
                                    <select value={squareMode} onChange={event => changeSquareMode(event.target.value as 'sandbox' | 'production')} className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm">
                                        <option value="sandbox">Sandbox</option><option value="production">Production</option>
                                    </select>
                                    <p className="mt-1 text-xs text-gray-500">Credentials for both environments are stored separately.</p>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Square Application ID</label>
                                    <input value={squareApplicationId} onChange={event => setSquareApplicationId(event.target.value)} required={squareEnabled} className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono" />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Access Token</label>
                                    <input type="password" value={squareAccessToken} onChange={event => setSquareAccessToken(event.target.value)} placeholder={squareCredentials[squareMode]?.accessTokenMasked || 'Enter Square access token'} autoComplete="new-password" required={squareEnabled && !squareCredentials[squareMode]?.accessTokenMasked} className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono" />
                                    <p className="mt-1 text-xs text-gray-500">{squareCredentials[squareMode]?.accessTokenMasked ? 'Saved token is masked. Leave blank to keep it.' : 'Stored server-side in Supabase; not exposed to the browser. The private Make worker retrieves it through the restricted database function.'}</p>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Square Location ID</label>
                                    <input value={squareLocationId} onChange={event => setSquareLocationId(event.target.value)} required={squareEnabled} className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono" />
                                </div>
                                <div className="md:col-span-2">
                                    <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-sm text-gray-600">
                                        Square redirects customers through the existing Make return flow. The order confirmation page verifies the payment directly with Square, so no Square webhook URL or signature key is needed.
                                    </div>
                                </div>
                                <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
                                    <p className="max-w-3xl text-xs text-gray-500">Saving valid credentials enables Square. Assign a product to “Square Checkout” to use it. Stripe settings remain unchanged.</p>
                                    <button type="submit" disabled={squareSaving} className="inline-flex items-center gap-2 rounded-xl bg-[#163780] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50">
                                        {squareSaving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                        {squareSaving ? 'Saving…' : 'Save & Enable Square'}
                                    </button>
                                </div>
                            </form>
                            {adminRole === 'SUPER_ADMIN' && (
                                <section className="border-t border-gray-100 p-6 space-y-4" aria-label="Square account and payment history">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div>
                                            <h4 className="font-semibold text-[#262626]">Square Account History</h4>
                                            <p className="mt-1 text-xs text-gray-500">Payments are attributed to the Square credentials that created each checkout.</p>
                                        </div>
                                        <button type="button" onClick={fetchSquareAccountHistory} disabled={squareHistoryLoading}
                                            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                                            <RefreshCw className={`h-3.5 w-3.5 ${squareHistoryLoading ? 'animate-spin' : ''}`} /> Refresh
                                        </button>
                                    </div>
                                    {squareHistoryError && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{squareHistoryError}</div>}
                                    {squareHistoryUnassignedCount > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                                        {squareHistoryUnassignedCount} older Square orders have no account link saved, so they cannot be safely attributed to a specific Square account.
                                    </div>}
                                    {squareHistoryLoading && squareAccounts.length === 0 ? (
                                        <div className="flex items-center gap-2 py-5 text-sm text-gray-500"><RefreshCw className="h-4 w-4 animate-spin" /> Loading account history…</div>
                                    ) : squareAccounts.length === 0 ? (
                                        <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">No Square account history yet. Save the Square credentials to create the first account record.</div>
                                    ) : <div className="space-y-3">{squareAccounts.map(account => {
                                        const expanded = expandedSquareAccountId === account.id;
                                        const revealed = revealedSquareTokens[account.id];
                                        return <div key={account.id} className="rounded-xl border border-gray-200 bg-white p-4">
                                            <div className="flex flex-wrap items-start justify-between gap-3">
                                                <div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="font-semibold text-gray-900">{account.label}</span>
                                                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${account.mode === 'production' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{account.mode.toUpperCase()}</span>
                                                    </div>
                                                    <div className="mt-1 font-mono text-xs text-gray-500">Merchant {account.merchantId} · Location {account.locationId}</div>
                                                    <div className="mt-2 text-[11px] text-gray-500">Linked {new Date(account.linkedAt).toLocaleString()} · {account.linkedCount} link{account.linkedCount === 1 ? '' : 's'}{account.linkedBy ? ` · by ${account.linkedBy}` : ''}</div>
                                                </div>
                                                <div className="text-right text-xs text-gray-600">
                                                    <div><strong>{account.orderCount}</strong> orders · <strong>{account.pendingCount}</strong> pending</div>
                                                    <div><strong>{account.paymentCount}</strong> successful payments</div>
                                                    <div className="mt-1" title="Total value of confirmed completed Square payments">
                                                        Total paid <strong>{account.grossPaymentTotals.map(({ currency, amount }) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)).join(' + ') || '$0.00'}</strong>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="mt-3 space-y-2 rounded-lg bg-gray-50 p-3">
                                                <div className="font-mono text-[11px] text-gray-600">Application {account.applicationId}</div>
                                                <div className="flex items-center gap-2">
                                                    <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-gray-800">{revealed || account.accessTokenMasked}</code>
                                                    <button type="button" onClick={() => toggleSquareTokenReveal(account.id)} disabled={revealingSquareTokenId === account.id}
                                                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-xs font-medium text-[#163780] hover:bg-blue-50 disabled:opacity-50"
                                                        aria-label={revealed ? 'Hide full Square access token' : 'Reveal full Square access token'}
                                                        title={revealed ? 'Hide full token' : 'Reveal full token (audited)'}>
                                                        {revealingSquareTokenId === account.id ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5 animate-pulse" />}
                                                        {revealingSquareTokenId === account.id ? 'Loading' : revealed ? 'Hide' : 'Reveal'}
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="mt-3 flex items-center justify-between gap-3">
                                                <span className="text-xs text-gray-600">{account.orderCount} orders · {account.paymentCount} successful payments</span>
                                                <button type="button" onClick={() => setExpandedSquareAccountId(expanded ? null : account.id)} className="text-xs font-semibold text-[#163780] hover:underline">{expanded ? 'Hide orders' : 'View orders'}</button>
                                            </div>
                                            {expanded && <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-gray-100">
                                                {account.orders.length === 0 ? <p className="p-3 text-xs text-gray-500">No orders are assigned to this Square account yet.</p> : <table className="w-full text-left text-xs">
                                                    <thead className="sticky top-0 bg-gray-50 text-gray-500"><tr><th className="p-2">Order</th><th className="p-2">Product</th><th className="p-2">Amount</th><th className="p-2">Payment status</th><th className="p-2">Date</th></tr></thead>
                                                    <tbody>{account.orders.map(order => {
                                                        const paid = Boolean(order.paidAt) && order.paymentStatus === 'COMPLETED';
                                                        return <tr key={order.id} className="border-t border-gray-100">
                                                            <td className="whitespace-nowrap p-2">#{order.orderNumber || order.id.slice(0, 8)}</td>
                                                            <td className="min-w-40 p-2">{order.product}</td>
                                                            <td className="whitespace-nowrap p-2">{new Intl.NumberFormat('en-US', { style: 'currency', currency: order.currency }).format(order.amount)}</td>
                                                            <td className="p-2"><span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-medium ${paid ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>{paid ? 'Paid · completed' : order.paymentStatus || 'Pending · not confirmed'}</span></td>
                                                            <td className="whitespace-nowrap p-2">{new Date(order.paidAt || order.createdAt).toLocaleDateString()}</td>
                                                        </tr>;
                                                    })}</tbody>
                                                </table>}
                                                {account.ordersTruncated && <p className="border-t border-gray-100 p-2 text-[11px] text-gray-500">Showing the latest 250 of {account.orderCount} assigned orders.</p>}
                                            </div>}
                                        </div>;
                                    })}</div>}
                                </section>
                            )}
                        </div>
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                            <div className="flex items-center gap-4">
                                <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-500 flex items-center justify-center flex-shrink-0">
                                    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                        <path d="M7.076 21.337H2.47a.641.641 0 0 1-.633-.74L4.944.901C5.026.382 5.474 0 5.998 0h7.46c2.57 0 4.578.543 5.69 1.81 1.01 1.15 1.304 2.42 1.012 4.287-.023.143-.047.288-.077.437-.983 5.05-4.349 6.797-8.647 6.797h-2.19c-.524 0-.968.382-1.05.9l-1.12 7.106zm14.146-14.42a3.35 3.35 0 0 0-.607-.541c-.013.076-.026.175-.041.254-.93 4.778-4.005 7.201-9.138 7.201h-2.19a.563.563 0 0 0-.556.479l-1.187 7.527h-.506l-.24 1.516a.56.56 0 0 0 .554.647h3.882c.46 0 .85-.334.922-.788.06-.26.76-4.852.816-5.09a.932.932 0 0 1 .92-.706h.58c3.76 0 6.705-1.528 7.565-5.946.36-1.847.174-3.388-.774-4.553z" fill="#003087"/>
                                    </svg>
                                </div>
                                <div>
                                    <h3 className="font-semibold text-[#262626] text-base">PayPal Redirect Checkout</h3>
                                    <div className="flex items-center gap-2 mt-1">
                                        <div className={`w-2 h-2 rounded-full ${isPaypalConfigured ? 'bg-green-500' : 'bg-gray-300'}`}></div>
                                        <p className="text-sm text-gray-500">{isPaypalConfigured ? 'Active — Receiving Payments' : 'Not Configured'}</p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <form onSubmit={handleSavePaypal} className="p-6 space-y-6">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Your PayPal Email <span className="text-gray-400 font-normal">(receives all buyer payments)</span></label>
                                <input
                                    type="email"
                                    value={paypalEmail}
                                    onChange={(e) => setPaypalEmail(e.target.value)}
                                    placeholder="e.g. me@paypal.com"
                                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#163780] focus:border-transparent text-sm"
                                    required
                                />
                                <p className="text-xs text-gray-500 mt-1.5 ml-1">Enter the PayPal email that should receive buyer payments through the PayPal Standard redirect flow.</p>
                            </div>

                            <div className="pt-6 border-t border-gray-100 flex justify-end">
                                <button
                                    type="submit"
                                    disabled={isPaypalSaving}
                                    className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#003087] text-white rounded-xl hover:bg-[#001f5f] transition-colors text-sm font-medium shadow-lg shadow-blue-900/25 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {isPaypalSaving ? (
                                        <>
                                            <RefreshCw className="h-4 w-4 animate-spin" />
                                            Saving...
                                        </>
                                    ) : (
                                        <>
                                            <Save className="h-4 w-4" />
                                            Save PayPal Redirect Email
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>

                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden xl:col-span-2">
                        <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                            <div className="flex items-center gap-4">
                                <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#003087] flex items-center justify-center flex-shrink-0">
                                    <KeyRound className="h-5 w-5" />
                                </div>
                                <div>
                                    <h3 className="font-semibold text-[#262626] text-base">PayPal Orders API Checkout</h3>
                                    <div className="flex items-center gap-2 mt-1">
                                        <div className={`w-2 h-2 rounded-full ${isPaypalApiConfigured ? 'bg-green-500' : 'bg-gray-300'}`}></div>
                                        <p className="text-sm text-gray-500">
                                            {isPaypalApiConfigured ? `Active in ${paypalApiMode === 'live' ? 'Live' : 'Sandbox'} mode` : 'Not Configured'}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <form onSubmit={handleSavePaypalApi} className="p-6 space-y-6">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">Environment</label>
                                <div className="inline-flex p-1 bg-gray-100 rounded-xl" role="group" aria-label="PayPal environment">
                                    {(['sandbox', 'live'] as const).map((environment) => (
                                        <button
                                            key={environment}
                                            type="button"
                                            onClick={() => setPaypalApiMode(environment)}
                                            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                                                paypalApiMode === environment
                                                    ? 'bg-white text-[#003087] shadow-sm'
                                                    : 'text-gray-500 hover:text-gray-700'
                                            }`}
                                        >
                                            {environment === 'sandbox' ? 'Sandbox' : 'Live'}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">PayPal Merchant Email</label>
                                    <input
                                        type="email"
                                        value={paypalApiMerchantEmail}
                                        onChange={(e) => setPaypalApiMerchantEmail(e.target.value)}
                                        placeholder="merchant@example.com"
                                        className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#003087] focus:border-transparent text-sm"
                                        autoComplete="email"
                                        required
                                    />
                                    <p className="text-xs text-gray-500 mt-1.5 ml-1">Used to identify the PayPal business account receiving payments.</p>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Client ID</label>
                                    <input
                                        type="text"
                                        value={paypalApiClientId}
                                        onChange={(e) => setPaypalApiClientId(e.target.value)}
                                        placeholder="PayPal app Client ID"
                                        className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#003087] focus:border-transparent text-sm font-mono"
                                        autoComplete="off"
                                        required
                                    />
                                </div>

                                <div className="lg:col-span-2">
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Client Secret</label>
                                    <div className="relative">
                                        <input
                                            type={showPaypalApiSecret ? 'text' : 'password'}
                                            value={paypalApiClientSecret}
                                            onChange={(e) => setPaypalApiClientSecret(e.target.value)}
                                            placeholder="PayPal app Client Secret"
                                            className="w-full px-4 py-2.5 pr-12 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#003087] focus:border-transparent text-sm font-mono"
                                            autoComplete="new-password"
                                            required={!isPaypalApiConfigured}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPaypalApiSecret(!showPaypalApiSecret)}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 rounded-md focus:outline-none"
                                            aria-label={showPaypalApiSecret ? 'Hide Client Secret' : 'Show Client Secret'}
                                        >
                                            {showPaypalApiSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                        </button>
                                    </div>
                                    <p className="text-xs text-amber-600 mt-1.5 ml-1 flex items-center gap-1">
                                        <AlertCircle className="h-3.5 w-3.5" />
                                        Use the Client Secret from your PayPal Developer app, never your PayPal account password.
                                    </p>
                                </div>
                            </div>

                            <div className="pt-6 border-t border-gray-100 flex justify-end">
                                <button
                                    type="submit"
                                    disabled={isPaypalApiSaving}
                                    className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#003087] text-white rounded-xl hover:bg-[#001f5f] transition-colors text-sm font-medium shadow-lg shadow-blue-900/25 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {isPaypalApiSaving ? (
                                        <>
                                            <RefreshCw className="h-4 w-4 animate-spin" />
                                            Verifying...
                                        </>
                                    ) : (
                                        <>
                                            <Save className="h-4 w-4" />
                                            Verify &amp; Save API Credentials
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>

                    </div>

                </div>
            )}
        </AdminLayout>
    );
}
