"use client";

import { useEffect, useRef, useState } from 'react';
import type { FormEventHandler, MouseEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, ChevronDown, Mail, Pencil, Store, Trash, User } from 'lucide-react';
import CheckoutNotifier from '@/components/CheckoutNotifier';
import CountrySelect from '@/components/CountrySelect';
import PaypalApiRedirectButton from '@/components/PaypalApiRedirectButton';
import PaypalRedirectButton from '@/components/PaypalRedirectButton';
import StripeElementsCheckout, { type StripeServerUpdateRunner } from '@/components/StripeElementsCheckout';
import type { CartItem } from '@/utils/cart';
import type { CheckoutFormController } from './useCheckoutForm';
import type { PaypalApiInitializationResult, PaypalPaymentInitializationResult, ShippingData } from './types';
import styles from './CheckoutShippingStep.module.css';

interface CheckoutShippingStepProps {
  preview?: boolean;
  cartItem: CartItem;
  sellerName: string | null;
  form: CheckoutFormController;
  isSendingEmail: boolean;
  isRedirecting: boolean;
  checkoutError: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onPaypalBeforePayment: () => Promise<PaypalPaymentInitializationResult>;
  onPaypalApiBeforePayment: () => Promise<PaypalApiInitializationResult>;
  onClearCart: () => void;
  onDismissCheckoutError: () => void;
  stripeClientSecret?: string | null;
  stripeSessionExpiresAt?: number;
  stripeFormRevision?: number;
  isPreloadingStripePayment?: boolean;
  onStripeServerUpdateReady?: (runner: StripeServerUpdateRunner | null) => void;
  onRetryStripeInitialization?: () => void;
  isStripeAddressVerified?: boolean;
  onEditStripeAddress?: () => void;
  onLockedStripePaymentAttempt?: () => void;
  onStripePaymentError?: (message: string) => void;
  onEmailBlur?: () => void;
  emailCaptureStatus?: 'idle' | 'saving' | 'saved' | 'error';
}

interface GoogleAddressComponent {
  longText?: string;
  types: string[];
}

interface GooglePlaceDetails {
  addressComponents?: GoogleAddressComponent[];
  formattedAddress?: string;
  fetchFields: (options: { fields: string[] }) => Promise<void>;
}

interface GooglePlacePrediction {
  toPlace: () => GooglePlaceDetails;
}

interface GooglePlaceSelectionEvent extends Event {
  placePrediction: GooglePlacePrediction;
}

interface GooglePlacesWidget extends HTMLElement {
  includedRegionCodes: string[];
  requestedRegion: string;
  placeholder: string;
  name: string;
  value: string;
}

interface GooglePlacesLibrary {
  PlaceAutocompleteElement: new (options?: Record<string, unknown>) => GooglePlacesWidget;
}

declare global {
  interface Window {
    google?: {
      maps?: {
        importLibrary?: (library: 'places') => Promise<unknown>;
      };
    };
  }
}

let googlePlacesLibraryPromise: Promise<GooglePlacesLibrary> | null = null;

function loadGooglePlacesLibrary(): Promise<GooglePlacesLibrary> {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!key) return Promise.reject(new Error('Google Maps API key is not configured.'));

  if (window.google?.maps?.importLibrary) {
    return window.google.maps.importLibrary('places') as Promise<GooglePlacesLibrary>;
  }

  if (!googlePlacesLibraryPromise) {
    googlePlacesLibraryPromise = new Promise<void>((resolve, reject) => {
      const existingScript = document.querySelector<HTMLScriptElement>('script[data-comparemag-google-maps]');
      if (existingScript) {
        if (existingScript.dataset.loaded === 'true') {
          resolve();
          return;
        }
        existingScript.addEventListener('load', () => resolve(), { once: true });
        existingScript.addEventListener('error', () => reject(new Error('Google Maps could not be loaded.')), { once: true });
        return;
      }

      const script = document.createElement('script');
      script.dataset.comparemagGoogleMaps = 'true';
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&v=weekly`;
      script.async = true;
      script.onload = () => {
        script.dataset.loaded = 'true';
        resolve();
      };
      script.onerror = () => reject(new Error('Google Maps could not be loaded.'));
      document.head.appendChild(script);
    }).then(async () => {
      const importLibrary = window.google?.maps?.importLibrary;
      if (!importLibrary) throw new Error('Google Places is unavailable.');
      return importLibrary('places') as Promise<GooglePlacesLibrary>;
    }).catch(error => {
      googlePlacesLibraryPromise = null;
      throw error;
    });
  }

  return googlePlacesLibraryPromise;
}

function GooglePlacesAddressField({
  form,
  fieldId,
  inputClassName,
  mobile,
}: {
  form: CheckoutFormController;
  fieldId: string;
  inputClassName: string;
  mobile: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const hasGoogleMapsKey = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY);
  const [placesUnavailable, setPlacesUnavailable] = useState(!hasGoogleMapsKey);
  const applyAddressRef = useRef(form.applyGoogleAddress);
  const updateStreetRef = useRef(form.handleStreetAddressChange);
  const streetPlaceholder = form.addressConfig.streetPlaceholder;
  const initialStreetAddress = useRef(form.shippingData.streetAddress);
  applyAddressRef.current = form.applyGoogleAddress;
  updateStreetRef.current = form.handleStreetAddressChange;

  useEffect(() => {
    let active = true;
    let widget: GooglePlacesWidget | null = null;
    const container = containerRef.current;
    let handleInput: (() => void) | null = null;
    let handleSelection: ((event: Event) => void) | null = null;
    let handleGoogleError: (() => void) | null = null;

    loadGooglePlacesLibrary().then(({ PlaceAutocompleteElement }) => {
      if (!active || !container) return;
      widget = new PlaceAutocompleteElement({
        includedRegionCodes: ['us'],
        requestedRegion: 'us',
        placeholder: streetPlaceholder,
        name: 'streetAddress',
        description: 'Search and select your street address to fill in the rest of your delivery address.',
      });
      widget.value = initialStreetAddress.current;
      widget.style.width = '100%';
      widget.style.minHeight = '56px';
      widget.style.border = '2px solid #e5e7eb';
      widget.style.borderRadius = mobile ? '12px' : '8px';
      widget.style.backgroundColor = '#ffffff';
      widget.style.color = '#262626';
      widget.style.fontSize = '16px';

      handleInput = () => {
        if (widget) updateStreetRef.current(widget.value);
      };
      handleSelection = async (event: Event) => {
        try {
          const place = (event as GooglePlaceSelectionEvent).placePrediction.toPlace();
          await place.fetchFields({ fields: ['addressComponents', 'formattedAddress'] });
          const components = place.addressComponents || [];
          const findComponent = (type: string) => components.find(component => component.types.includes(type))?.longText || '';
          const streetNumber = findComponent('street_number');
          const route = findComponent('route');
          const streetAddress = [streetNumber, route].filter(Boolean).join(' ')
            || (place.formattedAddress || '').split(',')[0].trim();
          applyAddressRef.current({
            streetAddress,
            city: findComponent('locality') || findComponent('postal_town') || findComponent('sublocality_level_1'),
            state: findComponent('administrative_area_level_1'),
            zipCode: findComponent('postal_code'),
          });
        } catch {
          setPlacesUnavailable(true);
        }
      };
      handleGoogleError = () => setPlacesUnavailable(true);

      widget.addEventListener('input', handleInput);
      widget.addEventListener('gmp-select', handleSelection);
      widget.addEventListener('gmp-error', handleGoogleError);
      widget.className = 'checkout-google-places';
      container.replaceChildren(widget);
    }).catch(() => {
      if (active) setPlacesUnavailable(true);
    });

    return () => {
      active = false;
      if (widget && handleInput) widget.removeEventListener('input', handleInput);
      if (widget && handleSelection) widget.removeEventListener('gmp-select', handleSelection);
      if (widget && handleGoogleError) widget.removeEventListener('gmp-error', handleGoogleError);
      container?.replaceChildren();
    };
  }, [streetPlaceholder, mobile]);

  if (placesUnavailable) {
    return (
      <>
        <input
          type="text"
          id={fieldId}
          name="streetAddress"
          value={form.shippingData.streetAddress}
          onChange={form.handleInputChange}
          required
          className={inputClassName}
          placeholder={streetPlaceholder}
          autoComplete="address-line1"
        />
        {hasGoogleMapsKey && (
          <p className="mt-1.5 text-xs text-gray-500">Address search is unavailable right now. Enter your address manually.</p>
        )}
      </>
    );
  }

  return <div id={fieldId} ref={containerRef} className="w-full" />;
}

interface MobileCheckoutCTAProps {
  onClick?: (event: MouseEvent) => void;
  disabled?: boolean;
  isLoading?: boolean;
  loadingLabel?: string;
  label: string;
}

function MobileCheckoutCTA({
  onClick,
  disabled,
  isLoading,
  loadingLabel,
  label,
}: MobileCheckoutCTAProps) {
  return (
    <button
      type={onClick ? 'button' : 'submit'}
      onClick={onClick}
      disabled={disabled}
      className={`w-full font-bold py-4 px-6 rounded-xl transition-all duration-200 flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-4 focus:ring-[#163780] focus:ring-offset-2 text-lg sm:text-xl ${
        disabled
          ? 'bg-gray-400 cursor-not-allowed text-white'
          : 'bg-[#163780] hover:bg-[#0D1321] text-white active:scale-[0.98]'
      }`}
    >
      {isLoading ? (
        <>
          <div className="animate-spin rounded-full h-6 w-6 border-b-3 border-white mr-3" />
          <span className="text-white text-lg font-bold">{loadingLabel}</span>
        </>
      ) : (
        <span className="text-white text-lg sm:text-xl font-bold">{label}</span>
      )}
    </button>
  );
}

function StateSuggestions({
  form,
  mobile = false,
}: {
  form: CheckoutFormController;
  mobile?: boolean;
}) {
  if (!form.showStateSuggestions || form.stateSuggestions.length === 0) return null;

  return (
    <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
      {form.stateSuggestions.map((suggestion, index) => {
        const isSelected = form.stateSuggestionIndex === index;

        if (mobile) {
          return (
            <div
              key={suggestion}
              className={`px-4 py-3 cursor-pointer hover:bg-blue-50 transition-colors ${isSelected ? 'bg-blue-50' : ''}`}
              onMouseDown={() => form.handleStateSelect(suggestion)}
            >
              {suggestion}
            </div>
          );
        }

        return (
          <button
            key={suggestion}
            type="button"
            role="option"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            className={`w-full text-left p-3 hover:bg-blue-50 border-b border-gray-100 last:border-b-0 transition-colors duration-200 ${
              isSelected ? 'bg-blue-50 text-[#163780]' : 'text-[#262626]'
            }`}
            onClick={() => form.handleStateSelect(suggestion)}
          >
            {suggestion}
          </button>
        );
      })}
    </div>
  );
}

function AddressFields({
  form,
  mobile = false,
  onEmailBlur,
  emailCaptureStatus = 'idle',
}: {
  form: CheckoutFormController;
  mobile?: boolean;
  onEmailBlur?: () => void;
  emailCaptureStatus?: 'idle' | 'saving' | 'saved' | 'error';
}) {
  const inputRadius = mobile ? 'rounded-xl' : 'rounded-lg';
  const inputClassName = `w-full px-4 py-4 border-2 border-gray-200 ${inputRadius} focus:outline-none focus:ring-2 focus:ring-[#163780] focus:border-[#163780] transition-all duration-300`;
  const idSuffix = mobile ? '-mobile' : '-desktop';
  const fieldId = (name: string) => `${name}${idSuffix}`;
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const validated = (name: keyof ShippingData, content: React.ReactNode) => {
    if (!content) return null;
    const value = String(form.shippingData[name] || '').trim();
    const error = !value ? 'This field is required.'
      : name === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? 'Enter a valid email address.'
      : name === 'zipCode' && !form.isPostalCodeValid ? form.addressConfig.zipTitle : '';
    return <div onBlurCapture={() => setTouched(previous => ({ ...previous, [name]: true }))}
      onInvalidCapture={() => setTouched(previous => ({ ...previous, [name]: true }))}>
      {content}
      {touched[name] && error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>;
  };

  const countryField = form.requiresCountry ? (
    <div>
      <label htmlFor={fieldId('countryCode')} className="block text-sm font-semibold text-gray-700 mb-3">
        Country / Region *
      </label>
      <CountrySelect
        id={fieldId('countryCode')}
        name="countryCode"
        value={form.shippingData.countryCode}
        onChange={form.handleInputChange as any}
        countries={[...form.featuredCountries, ...form.otherCountries]}
        placeholder="Select delivery country"
        required
      />
    </div>
  ) : null;

  const fullNameField = form.requiresFullName ? (
    <div>
      <label htmlFor={fieldId('fullName')} className="block text-sm font-semibold text-gray-700 mb-3">
        {!mobile && <User className="inline h-4 w-4 mr-1 text-gray-500" />}
        Full Name *
      </label>
      <input
        type="text"
        id={fieldId('fullName')}
        name="fullName"
        value={form.shippingData.fullName || ''}
        onChange={form.handleInputChange}
        required
        className={inputClassName}
        placeholder="Enter your full name"
        autoComplete="name"
      />
    </div>
  ) : null;

  const streetField = (
    <div>
      <label htmlFor={fieldId('streetAddress')} className="block text-sm font-semibold text-gray-700 mb-3">
        {form.addressConfig.streetLabel}
      </label>
      {form.isBuyMeACoffee && form.shippingData.countryCode === 'US' ? (
        <GooglePlacesAddressField form={form} fieldId={fieldId('streetAddress')} inputClassName={inputClassName} mobile={mobile} />
      ) : (
        <input
          type="text"
          id={fieldId('streetAddress')}
          name="streetAddress"
          value={form.shippingData.streetAddress}
          onChange={form.handleInputChange}
          required
          className={inputClassName}
          placeholder={form.addressConfig.streetPlaceholder}
          autoComplete="address-line1"
        />
      )}
    </div>
  );

  const addressLine2Field = form.requiresCountry ? (
    <div>
      <label htmlFor={fieldId('addressLine2')} className="block text-sm font-semibold text-gray-700 mb-3">
        {form.addressConfig.line2Label} <span className="font-normal text-gray-400">(optional)</span>
      </label>
      <input
        type="text"
        id={fieldId('addressLine2')}
        name="addressLine2"
        value={form.shippingData.addressLine2}
        onChange={form.handleInputChange}
        className={inputClassName}
        placeholder={form.addressConfig.line2Placeholder}
        autoComplete="address-line2"
      />
    </div>
  ) : null;

  const cityField = (
    <div>
      <label htmlFor={fieldId('city')} className="block text-sm font-semibold text-gray-700 mb-3">
        {form.cityLabel}
      </label>
      <input
        type="text"
        id={fieldId('city')}
        name="city"
        value={form.shippingData.city}
        onChange={form.handleInputChange}
        required
        className={inputClassName}
        placeholder={form.cityPlaceholder}
        autoComplete="address-level2"
      />
    </div>
  );

  const stateField = (
    <div className="relative">
      <label htmlFor={fieldId('state')} className="block text-sm font-semibold text-gray-700 mb-3">
        {form.stateLabel}
      </label>
      {form.isBuyMeACoffee && form.shippingData.countryCode === 'US' ? (
        <select
          id={fieldId('state')}
          name="state"
          value={form.shippingData.state}
          onChange={form.handleInputChange}
          required
          className={`${inputClassName} bg-white`}
          autoComplete="address-level1"
        >
          <option value="">Select state</option>
          {form.usStates.map(state => <option key={state.code} value={state.name}>{state.name}</option>)}
        </select>
      ) : (
        <div className="relative">
          <input
            ref={mobile ? undefined : form.stateInputRef}
            type="text"
            id={fieldId('state')}
            name="state"
            value={form.shippingData.state}
            onChange={form.handleInputChange}
            onFocus={form.handleStateFocus}
            onBlur={form.handleStateBlur}
            onKeyDown={form.handleStateKeyDown}
            required
            className={inputClassName}
            placeholder={form.statePlaceholder}
            autoComplete="address-level1"
          />
          <StateSuggestions form={form} mobile={mobile} />
        </div>
      )}
    </div>
  );

  const zipField = (
    <div>
      <label htmlFor={fieldId('zipCode')} className="block text-sm font-semibold text-gray-700 mb-3">
        {form.zipLabel}
      </label>
      <input
        type="text"
        id={fieldId('zipCode')}
        name="zipCode"
        value={form.shippingData.zipCode}
        onChange={form.handleInputChange}
        required
        minLength={form.requiresCountry ? 3 : (mobile ? undefined : 3)}
        maxLength={form.requiresCountry ? form.addressConfig.zipMaxLength : (mobile ? undefined : 10)}
        pattern={form.requiresCountry ? form.addressConfig.zipPattern : (mobile ? undefined : '[a-zA-Z0-9\\s-]+')}
        title={
          form.requiresCountry
            ? form.addressConfig.zipTitle
            : mobile
              ? undefined
              : form.isUK
                ? 'Postcode must be 3-10 characters (letters, numbers, and spaces only)'
                : 'Zip/postal code must be 3-10 characters (letters, numbers, spaces, and hyphens only)'
        }
        inputMode={form.requiresCountry ? form.addressConfig.zipInputMode : undefined}
        className={inputClassName}
        placeholder={
          form.requiresCountry
            ? form.zipPlaceholder
            : mobile
              ? (form.isUK ? 'e.g., SW1A 1AA' : '10001')
              : form.zipPlaceholder
        }
        autoComplete="postal-code"
      />
    </div>
  );

  const emailField = (
    <div>
      <label htmlFor={fieldId('email')} className="block text-sm font-semibold text-gray-700 mb-3">
        {!mobile && <Mail className="inline h-4 w-4 mr-1" />}
        Email Address *
      </label>
      <input
        type="email"
        id={fieldId('email')}
        name="email"
        value={form.shippingData.email}
        onChange={form.handleInputChange}
        required
        pattern={mobile ? undefined : '[^\\s@]+@[^\\s@]+\\.[^\\s@]+'}
        title={mobile ? undefined : 'Please enter a valid email address (e.g., example@email.com)'}
        className={
          mobile
            ? `${inputClassName} transition-colors duration-200`
            : `w-full px-4 py-4 border-2 rounded-lg focus:outline-none focus:ring-2 transition-all duration-300 ${
                form.emailError
                  ? 'border-red-500 focus:ring-red-500 focus:border-red-500'
                  : 'border-gray-200 focus:ring-[#163780] focus:border-[#163780]'
              }`
        }
        placeholder="Enter your email address"
        autoComplete="email"
        onBlur={onEmailBlur}
      />
      {mobile && form.emailError && (
        <p className="mt-2 text-sm text-red-600">{form.emailError}</p>
      )}
      {form.isBuyMeACoffee && emailCaptureStatus !== 'idle' && (
        <p className={`mt-2 text-xs ${emailCaptureStatus === 'error' ? 'text-amber-700' : 'text-gray-500'}`} role="status" aria-live="polite">
          {emailCaptureStatus === 'saving' && 'Saving your email…'}
          {emailCaptureStatus === 'saved' && 'Email saved for checkout updates.'}
          {emailCaptureStatus === 'error' && 'Email could not be saved yet. You can still continue checkout.'}
        </p>
      )}
    </div>
  );

  if (mobile) {
    return (
      <>
        {validated('email', emailField)}
        {countryField}
        {validated('fullName', fullNameField)}
        {validated('streetAddress', streetField)}
        {addressLine2Field}
        {validated('city', cityField)}
        {validated('state', stateField)}
        {validated('zipCode', zipField)}
      </>
    );
  }

  return (
    <>
      {validated('email', emailField)}
      {countryField}
      {validated('fullName', fullNameField)}
      {validated('streetAddress', streetField)}
      {addressLine2Field}
      <div className="grid grid-cols-3 gap-4">
        {validated('city', cityField)}
        {validated('state', stateField)}
        {validated('zipCode', zipField)}
      </div>
    </>
  );
}

function ContinueButton({
  isSendingEmail,
  isRedirecting,
  label = 'Continue to Payment',
  loadingLabel,
  compact = false,
  disabled = false,
}: {
  isSendingEmail: boolean;
  isRedirecting: boolean;
  label?: string;
  loadingLabel?: string;
  compact?: boolean;
  disabled?: boolean;
}) {
  const isBusy = isSendingEmail || isRedirecting;
  const isDisabled = isBusy || disabled;

  return (
    <button
      type="submit"
      onClick={() => console.log('🔘 [Checkout] Submit button clicked (desktop)')}
      disabled={isDisabled}
      className={`w-full font-bold rounded-xl transition-colors duration-200 flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed text-white focus:outline-none focus:ring-4 focus:ring-[#163780] focus:ring-offset-2 ${compact ? 'relative h-14 px-10 py-4 text-base' : 'py-5 px-8 text-xl'} ${
        isDisabled ? 'bg-gray-400 cursor-not-allowed' : 'bg-[#163780] hover:bg-[#0D1321]'
      }`}
    >
      {isBusy ? (
        <>
          {compact ? (
            <span aria-hidden="true" className="absolute inset-y-0 left-3 flex items-center">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            </span>
          ) : (
            <div className="animate-spin rounded-full h-6 w-6 border-b-3 border-white mr-3" />
          )}
          <span className={`${compact ? 'whitespace-nowrap text-center text-base leading-6' : 'text-xl'} font-bold`}>
            {isSendingEmail ? (loadingLabel || 'Confirming Address...') : 'Redirecting...'}
          </span>
        </>
      ) : (
        <span className={`${compact ? 'whitespace-nowrap text-center text-base leading-6' : 'text-xl'} font-bold`}>{label}</span>
      )}
    </button>
  );
}

function AddressVerifiedNotice({ shippingData, onEdit, disabled }: {
  shippingData: ShippingData;
  onEdit: () => void;
  disabled: boolean;
}) {
  const address = [shippingData.streetAddress, shippingData.addressLine2, shippingData.city,
    shippingData.state, shippingData.zipCode, shippingData.country]
    .map(value => value?.trim()).filter(Boolean).join(', ');

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 rounded-xl border border-[#163780]/15 bg-[#f0f2f9] p-3 text-[#163780]"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0" />
          <p className="text-sm font-semibold leading-5">Address confirmed</p>
        </div>
        <p className="mt-1 truncate pl-7 text-sm font-medium leading-5" title={address} aria-label={`Saved delivery address: ${address}`}>
          {address}
        </p>
      </div>
      <button
        type="button"
        onClick={onEdit}
        disabled={disabled}
        title="Edit delivery address"
        aria-label="Edit delivery address"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-[#163780]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#163780] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Pencil aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}

function SecureCheckoutInfo({ mobile = false }: { mobile?: boolean }) {
  const paymentLogos = [
    { src: '/payment-logos/visa.svg',             alt: 'Visa' },
    { src: '/payment-logos/mastercard.svg',       alt: 'Mastercard' },
    { src: '/payment-logos/american-express.svg', alt: 'American Express' },
    { src: '/payment-logos/discover.svg',         alt: 'Discover' },
    { src: '/payment-logos/apple-pay.svg',        alt: 'Apple Pay' },
    { src: '/payment-logos/google-pay.svg',       alt: 'Google Pay' },
  ];

  return (
    <div className={`${mobile ? 'lg:hidden mt-4 mb-4 space-y-2' : 'hidden lg:block mt-8 space-y-4'} flex flex-col items-center justify-center text-center w-full`}>
      <div className="text-sm text-gray-600">
        <span className="font-medium text-[#163780]">Secure Checkout</span> - SSL Encrypted
      </div>
      <p className="text-xs text-gray-500 max-w-sm text-center mx-auto">
        Shop with confidence - Your payment information is protected by industry-leading encryption
      </p>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {paymentLogos.map((logo) => (
          <span
            key={logo.src}
            className="flex h-8 min-w-[3rem] items-center justify-center rounded-md border border-gray-200 bg-white px-1.5 shadow-sm"
          >
            <Image
              src={logo.src}
              alt={logo.alt}
              width={46}
              height={28}
              className="max-h-5 w-auto object-contain"
            />
          </span>
        ))}
      </div>
      <div className={`flex flex-wrap items-center justify-center text-xs text-gray-500 mt-2 ${mobile ? 'gap-2 px-4' : 'gap-3'}`}>
        <Link href="/terms" className="hover:text-[#163780] hover:underline transition-colors">
          Terms of Service
        </Link>
        <span className="text-gray-300">•</span>
        <Link href="/return-policy" className="hover:text-[#163780] hover:underline transition-colors">
          Refund and Return Policy
        </Link>
        <span className="text-gray-300">•</span>
        <Link href="/shipping-policy" className="hover:text-[#163780] hover:underline transition-colors">
          Shipping Policy
        </Link>
      </div>
    </div>
  );
}

function formatPrice(cartItem: CartItem, amount: number) {
  const { product } = cartItem;
  const currency = product.currency || 'USD';
  const targetMarket = product.meta?.targetMarket || '';

  let symbol = '$';
  if (currency === 'GBP') symbol = '£';
  else if (currency === 'EUR') symbol = '€';
  else if (currency === 'CAD') symbol = 'CA$';
  else if (currency === 'AUD') symbol = 'A$';
  else if (targetMarket === 'uk') symbol = '£';
  else if (targetMarket === 'eu') symbol = '€';
  else if (targetMarket === 'ca') symbol = 'CA$';
  else if (targetMarket === 'au') symbol = 'A$';

  return `${symbol}${amount.toFixed(2)}`;
}

export default function CheckoutShippingStep({
  cartItem,
  sellerName,
  form,
  isSendingEmail,
  isRedirecting,
  checkoutError,
  onSubmit,
  preview = false,
  onPaypalBeforePayment,
  onPaypalApiBeforePayment,
  onClearCart,
  onDismissCheckoutError,
  stripeClientSecret,
  stripeSessionExpiresAt = 0,
  stripeFormRevision = 0,
  isPreloadingStripePayment = false,
  onStripeServerUpdateReady,
  isStripeAddressVerified = false,
  onRetryStripeInitialization,
  onEditStripeAddress = () => {},
  onLockedStripePaymentAttempt = () => {},
  onStripePaymentError,
  onEmailBlur,
  emailCaptureStatus = 'idle',
}: CheckoutShippingStepProps) {
  const [showMobileOrderSummary, setShowMobileOrderSummary] = useState(true);
  // CSS-hidden layouts still mount their children. Only initialize Stripe in
  // the active layout so one Checkout Session has one Payment Element.
  const [isDesktopPaymentViewport, setIsDesktopPaymentViewport] = useState<boolean | null>(null);

  useEffect(() => {
    const viewport = window.matchMedia('(min-width: 1024px)');
    const updateViewport = () => setIsDesktopPaymentViewport(viewport.matches);
    updateViewport();
    viewport.addEventListener('change', updateViewport);
    return () => viewport.removeEventListener('change', updateViewport);
  }, []);

  const { product } = cartItem;
  const price = formatPrice(cartItem, product.price);
  const isStripeFlow = product.checkoutFlow === 'stripe';
  const usesStripeAddressForm = isStripeFlow || product.checkoutFlow === 'stripe-hosted';
  const stripeContinueDisabled = usesStripeAddressForm && (isStripeAddressVerified || !form.isFormValid);

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 pb-4">
      {!preview && <CheckoutNotifier />}
      <main className="flex-grow py-4">
        <div className="container mx-auto px-4">
          <Link href={`/products/${product.slug}`} className="inline-flex items-center text-[#163780] hover:text-[#0D1321] mb-4 text-sm">
            <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />
            <span className="hidden sm:inline">Back To Product</span>
            <span className="sm:hidden">Back</span>
          </Link>

          {/* Mobile order summary accordion */}
          <div className="lg:hidden mb-4">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
              <button
                type="button"
                onClick={() => setShowMobileOrderSummary(previous => !previous)}
                className="w-full p-4 flex items-center justify-between text-left focus:outline-none focus:ring-2 focus:ring-gray-300 rounded-2xl"
              >
                <div className="flex items-center space-x-4">
                  <div className="relative w-16 h-16 flex-shrink-0">
                    <div className="w-full h-full bg-gray-50 rounded-2xl flex items-center justify-center overflow-hidden">
                      <Image
                        src={product.images[0]}
                        alt={product.title}
                        width={56}
                        height={56}
                        className="w-14 h-14 object-cover rounded-lg transition-transform duration-200 hover:scale-105"
                      />
                    </div>
                    <div className="absolute -top-1 -right-1 w-5 h-5 bg-gray-600 rounded-full flex items-center justify-center shadow-sm">
                      <span className="text-white text-xs font-bold">1</span>
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-[#262626] text-base line-clamp-1 mb-1">{product.title}</h3>
                    <p className="text-[#163780] font-bold text-xl mb-1">{price}</p>
                    {sellerName && (
                      <p className="mb-1 flex min-w-0 items-center gap-1.5 text-sm text-gray-600" aria-label={`Seller: ${sellerName}`}>
                        <Store className="h-4 w-4 shrink-0 text-[#262626]" aria-hidden="true" />
                        <span className="truncate font-medium text-[#262626]">{sellerName}</span>
                      </p>
                    )}
                    <p className="text-gray-400 text-xs leading-tight">Tap To View/Hide Summary</p>
                  </div>
                </div>
                <ChevronDown className={`h-6 w-6 ml-3 flex-shrink-0 text-gray-600 transition-transform duration-200 ${showMobileOrderSummary ? 'rotate-180' : ''}`} />
              </button>

              {showMobileOrderSummary && (
                <div className="px-4 pb-4 border-t border-gray-100 mt-4 pt-4 space-y-4">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-gray-600">Quantity</span>
                    <span className="font-medium">{cartItem.quantity}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-gray-600">Subtotal</span>
                    <span className="font-medium">{price}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-gray-600">Shipping</span>
                    <span className="font-medium text-[#163780]">Free</span>
                  </div>
                  <div className="border-t border-gray-200 pt-3 flex justify-between items-center">
                    <span className="text-base font-semibold text-[#262626]">Total</span>
                    <span className="text-lg font-bold text-[#163780]">{price}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Desktop two-column layout */}
          <div className="hidden lg:block">
            <div className="max-w-7xl mx-auto flex gap-4 lg:gap-8 items-start">
              {/* Left: address form */}
              <div className="flex-1 bg-white rounded-2xl shadow-sm p-6 lg:p-8 border border-gray-100 flex justify-center">
                <div className="w-full max-w-[750px]">
                  <h2 className="text-xl lg:text-2xl font-bold text-[#262626] mb-6 lg:mb-8 text-left">Delivery Address</h2>
                  {usesStripeAddressForm && <p role="status" className="mb-5 text-sm text-[#163780]">{isSendingEmail ? 'Saving delivery address...' : isStripeAddressVerified ? 'Step 2 of 2: Complete secure payment.' : 'Step 1 of 2: Save your delivery address to enable payment.'}</p>}
                  {isStripeFlow && isStripeAddressVerified && (
                    <div className="mb-6">
                      <AddressVerifiedNotice shippingData={form.shippingData} onEdit={onEditStripeAddress} disabled={isSendingEmail} />
                    </div>
                  )}
                  <form onSubmit={onSubmit} className="space-y-6">
                    {usesStripeAddressForm ? (
                      <fieldset disabled={isStripeAddressVerified || isSendingEmail} className={`${styles.addressFields} min-w-0 space-y-6`}>
                        <AddressFields form={form} onEmailBlur={onEmailBlur} emailCaptureStatus={emailCaptureStatus} />
                      </fieldset>
                    ) : <AddressFields form={form} onEmailBlur={onEmailBlur} emailCaptureStatus={emailCaptureStatus} />}
                    {checkoutError && (
                      <div role="alert" data-checkout-error className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                        <p>{checkoutError}</p>
                        <button type="button" onClick={onDismissCheckoutError} className="mt-1 text-xs underline">
                          Dismiss
                        </button>
                      </div>
                    )}
                    <div className="hidden lg:block mt-8">
                      {product.checkoutFlow === 'paypal-direct' ? (
                        <PaypalRedirectButton
                          onBeforePayment={onPaypalBeforePayment}
                          shippingData={form.shippingData}
                          disabled={isSendingEmail || !form.isFormValid}
                        />
                      ) : product.checkoutFlow === 'paypal-api' ? (
                        <PaypalApiRedirectButton
                          onBeforePayment={onPaypalApiBeforePayment}
                          disabled={isSendingEmail || !form.isFormValid}
                        />
                      ) : (
                        <ContinueButton
                          isSendingEmail={isSendingEmail}
                          isRedirecting={isRedirecting}
                          label="Continue to Payment"
                          loadingLabel={usesStripeAddressForm ? 'Saving delivery address...' : undefined}
                          disabled={stripeContinueDisabled}
                        />
                      )}
                    </div>
                  </form>
                  <SecureCheckoutInfo />
                </div>
              </div>

              {/* Right: order summary + inline Stripe payment form */}
              <div className="w-96 flex-shrink-0">
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">

                  {/* Header */}
                  <div className="px-6 pt-6 pb-5 border-b border-gray-100">
                    <h2 className="text-base font-semibold text-gray-400 uppercase tracking-widest">Order Summary</h2>
                  </div>

                  {/* Product row */}
                  <div className="px-6 py-5 flex items-start gap-4">
                    <div className="w-20 h-20 flex-shrink-0 rounded-xl overflow-hidden bg-gray-50 border border-gray-100">
                      <Image
                        src={product.images[0]}
                        alt={product.title}
                        width={80}
                        height={80}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-2">
                      <h3 className="font-semibold text-[#262626] text-sm leading-snug line-clamp-2">{product.title}</h3>
                      {sellerName && (
                        <div className="flex items-center gap-1.5" aria-label={`Seller: ${sellerName}`}>
                          <Store className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
                          <span className="truncate text-xs text-gray-500 font-medium">{sellerName}</span>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="bg-gray-100 text-gray-600 text-xs font-medium px-2.5 py-1 rounded-full">
                          {product.condition}
                        </span>
                        {(product as ProductWithSelectedSize).selectedSize && (
                          <span className="bg-[#163780]/8 text-[#163780] text-xs font-semibold px-2.5 py-1 rounded-full">
                            Size: {(product as ProductWithSelectedSize).selectedSize}
                          </span>
                        )}
                        <span className="bg-gray-100 text-gray-600 text-xs font-medium px-2.5 py-1 rounded-full">
                          Qty {cartItem.quantity}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Price + remove */}
                  <div className="px-6 pb-5 flex items-center justify-between">
                    <span className="text-xl font-bold text-[#163780]">{price}</span>
                    <button
                      type="button"
                      onClick={onClearCart}
                      className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-red-500 transition-colors px-3 py-1.5 rounded-full hover:bg-red-50"
                      aria-label="Remove item"
                    >
                      <Trash className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>

                  {/* Totals */}
                  <div className="border-t border-gray-100 px-6 py-5 space-y-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500">Subtotal</span>
                      <span className="font-medium text-[#262626]">{price}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500">Shipping</span>
                      <span className="font-semibold text-[#163780]">Free</span>
                    </div>
                    <div className="border-t border-gray-100 pt-3 flex justify-between items-center">
                      <span className="text-sm font-semibold text-[#262626]">Total</span>
                      <span className="text-lg font-bold text-[#163780]">{price}</span>
                    </div>
                  </div>

                  {/* Inline Stripe Elements payment form */}
                  {isStripeFlow && !stripeClientSecret && (isSendingEmail || isPreloadingStripePayment) && <StripeLoadingNotice hasError={false} />}
                  {isStripeFlow && stripeClientSecret && isDesktopPaymentViewport === true && (
                    <div className="border-t border-gray-100 px-6 py-5">
                      <StripeElementsCheckout
                        clientSecret={stripeClientSecret}
                        expiresAt={stripeSessionExpiresAt}
                        formRevision={stripeFormRevision}
                        onServerUpdateReady={onStripeServerUpdateReady}
                        onRetry={onRetryStripeInitialization}
                        isAddressVerified={isStripeAddressVerified}
                        shippingData={form.shippingData}
                        onLockedPaymentAttempt={onLockedStripePaymentAttempt}
                        onPaymentError={onStripePaymentError}
                      />
                    </div>
                  )}

                </div>
              </div>
            </div>
          </div>

          {/* Mobile form */}
          <div className="lg:hidden">
            <div className="bg-white rounded-2xl shadow-sm px-4 py-6 border border-gray-100">
              <h2 className="text-xl font-bold text-[#262626] mb-6">Delivery Address</h2>
              {usesStripeAddressForm && <p role="status" className="mb-5 text-sm text-[#163780]">{isSendingEmail ? 'Saving delivery address...' : isStripeAddressVerified ? 'Step 2 of 2: Complete secure payment.' : 'Step 1 of 2: Save your delivery address to enable payment.'}</p>}
              <form onSubmit={onSubmit} className="space-y-6">
                {usesStripeAddressForm ? (
                  <fieldset disabled={isStripeAddressVerified || isSendingEmail} className={`${styles.addressFields} min-w-0 space-y-6`}>
                    <AddressFields form={form} mobile onEmailBlur={onEmailBlur} emailCaptureStatus={emailCaptureStatus} />
                  </fieldset>
                ) : <AddressFields form={form} mobile onEmailBlur={onEmailBlur} emailCaptureStatus={emailCaptureStatus} />}

                {checkoutError && (
                  <div role="alert" data-checkout-error className="mt-4 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
                    <svg className="h-5 w-5 text-red-500 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <div>
                      <p className="text-sm font-medium text-red-800">{checkoutError}</p>
                      <button type="button" onClick={onDismissCheckoutError} className="text-xs text-red-600 underline mt-1">
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}

                {isStripeFlow && isStripeAddressVerified && <AddressVerifiedNotice shippingData={form.shippingData} onEdit={onEditStripeAddress} disabled={isSendingEmail} />}

                {usesStripeAddressForm && (
                  <div className="-mx-4 space-y-4 sm:mx-0">
                    <ContinueButton
                      isSendingEmail={isSendingEmail}
                      isRedirecting={isRedirecting}
                      label="Continue to Payment"
                      loadingLabel="Saving delivery address..."
                      compact
                      disabled={stripeContinueDisabled}
                    />
                  </div>
                )}

                {!usesStripeAddressForm && product.checkoutFlow !== 'paypal-direct' && product.checkoutFlow !== 'paypal-api' && (
                  <MobileCheckoutCTA
                    disabled={isSendingEmail || isRedirecting}
                    isLoading={isSendingEmail || isRedirecting}
                    loadingLabel={isSendingEmail ? 'Confirming Address...' : 'Redirecting...'}
                    label="Continue to Payment"
                  />
                )}

                {product.checkoutFlow === 'paypal-direct' && (
                  <PaypalRedirectButton
                    onBeforePayment={onPaypalBeforePayment}
                    shippingData={form.shippingData}
                    disabled={isSendingEmail || !form.isFormValid}
                  />
                )}

                {product.checkoutFlow === 'paypal-api' && (
                  <PaypalApiRedirectButton
                    onBeforePayment={onPaypalApiBeforePayment}
                    disabled={isSendingEmail || !form.isFormValid}
                  />
                )}

                {!isStripeFlow && <SecureCheckoutInfo mobile />}
              </form>
              {isStripeFlow && stripeClientSecret && isDesktopPaymentViewport === false && (
                <div className="-mx-4 mt-4 sm:mx-0">
                  <StripeElementsCheckout
                    clientSecret={stripeClientSecret}
                    expiresAt={stripeSessionExpiresAt}
                    formRevision={stripeFormRevision}
                    onServerUpdateReady={onStripeServerUpdateReady}
                    onRetry={onRetryStripeInitialization}
                    isAddressVerified={isStripeAddressVerified}
                    shippingData={form.shippingData}
                    onLockedPaymentAttempt={onLockedStripePaymentAttempt}
                    onPaymentError={onStripePaymentError}
                    compact
                  />
                </div>
              )}
              {isStripeFlow && !stripeClientSecret && (isSendingEmail || isPreloadingStripePayment) && <StripeLoadingNotice hasError={false} />}
              {isStripeFlow && <SecureCheckoutInfo mobile />}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

interface ProductWithSelectedSize {
  selectedSize?: string;
}

function StripeLoadingNotice({ hasError, onRetry }: { hasError: boolean; onRetry?: () => void }) {
  return <div role={hasError ? 'alert' : 'status'} className="border-t border-gray-100 p-4 text-sm text-[#163780]">
    <p>{hasError ? 'Secure payment could not load. Your address has not been cleared.' : 'Loading secure payment...'}</p>
    {hasError && <button type="button" onClick={onRetry} className="mt-2 font-semibold underline">Retry secure payment</button>}
  </div>;
}
