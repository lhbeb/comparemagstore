"use client";

import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import {
  FEATURED_COUNTRIES,
  OTHER_COUNTRIES,
  getAddressConfig,
  getCountryName,
  getLegacyAddressConfig,
  isPaypalEligibleCountry,
  isPaypalCheckoutFlow,
  isPostalCodeValid,
  normalizePostalCode,
  usesCountryFirstAddress,
} from '@/lib/shipping';
import type { Product } from '@/types/product';
import type { ShippingData } from './types';

const AVAILABLE_DELIVERY_COUNTRIES = FEATURED_COUNTRIES.filter(country => country.code === 'US');

const FALLBACK_SHIPPING_DATA: ShippingData = {
  fullName: '',
  countryCode: 'US',
  country: 'United States',
  streetAddress: '',
  addressLine2: '',
  city: '',
  zipCode: '',
  state: '',
  email: '',
};

export function useCheckoutForm(product?: Product | null) {
  const [shippingData, setShippingData] = useState<ShippingData>(FALLBACK_SHIPPING_DATA);
  const [hasInitialized, setHasInitialized] = useState(false);
  const [stateSuggestions, setStateSuggestions] = useState<string[]>([]);
  const [showStateSuggestions, setShowStateSuggestions] = useState(false);
  const [stateSuggestionIndex, setStateSuggestionIndex] = useState(-1);
  const [emailError, setEmailError] = useState('');
  const stateInputRef = useRef<HTMLInputElement>(null);

  const isPaypal = isPaypalCheckoutFlow(product?.checkoutFlow);
  const isKofi = product?.checkoutFlow === 'kofi';
  const checkoutFlow = product?.checkoutFlow || 'buymeacoffee';
  const isBuyMeACoffee = checkoutFlow === 'buymeacoffee';
  const requiresCountry = usesCountryFirstAddress(checkoutFlow) || checkoutFlow === 'stripe' || checkoutFlow === 'stripe-hosted' || checkoutFlow === 'square-checkout' || isBuyMeACoffee;
  // Ko-fi collects buyer name in Phase 2 (payment processor), so skip it in Phase 1
  const requiresFullName = requiresCountry && !isKofi && !isBuyMeACoffee;
  const availableCountries = isBuyMeACoffee ? FEATURED_COUNTRIES : AVAILABLE_DELIVERY_COUNTRIES;
  const availableOtherCountries: typeof OTHER_COUNTRIES = isBuyMeACoffee ? OTHER_COUNTRIES : [];

  useEffect(() => {
    if (hasInitialized || !product) return;
    setShippingData(prev => ({
      ...prev,
      countryCode: 'US',
      country: 'United States',
    }));
    setHasInitialized(true);
  }, [product, hasInitialized]);

  const inferredIsUK = product?.currency === 'GBP' || product?.meta?.targetMarket === 'uk';
  const isUK = requiresCountry ? shippingData.countryCode === 'GB' : inferredIsUK;
  const addressConfig = requiresCountry
    ? getAddressConfig(shippingData.countryCode)
    : getLegacyAddressConfig(inferredIsUK);
  const postalCodeIsValid = requiresCountry
    ? isPostalCodeValid(shippingData.zipCode, shippingData.countryCode)
    : Boolean(shippingData.zipCode && shippingData.zipCode.trim().length >= 3);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = event.target;

    if (name === 'countryCode') {
      if ((!isBuyMeACoffee && value !== 'US') || value === shippingData.countryCode) return;
      if (![...availableCountries, ...availableOtherCountries].some(country => country.code === value)) return;
      setShippingData(previous => ({
        ...previous,
        countryCode: value,
        country: value ? getCountryName(value) : '',
      }));
      setStateSuggestions([]);
      setShowStateSuggestions(false);
      setStateSuggestionIndex(-1);
      return;
    }

    if (name === 'zipCode') {
      const cleanedValue = normalizePostalCode(value, shippingData.countryCode);
      setShippingData(previous => ({ ...previous, [name]: cleanedValue }));
    } else if (name === 'email') {
      setEmailError('');
      setShippingData(previous => ({ ...previous, [name]: value }));
    } else {
      setShippingData(previous => ({ ...previous, [name]: value }));
    }

    if (name !== 'state') return;

    if (value.trim() === '') {
      const defaultSuggestions = requiresCountry
        ? addressConfig.regions.slice(0, 7).map(region => region.name)
        : isUK
          ? addressConfig.regions.slice(0, 4).map(region => region.name)
          : [];
      setStateSuggestions(defaultSuggestions);
      setShowStateSuggestions(defaultSuggestions.length > 0);
      setStateSuggestionIndex(-1);
      return;
    }

    const regions = addressConfig.regions.map(region => region.name);
    const filtered = regions.filter(region =>
      region.toLowerCase().includes(value.toLowerCase())
    );
    setStateSuggestions(filtered.slice(0, 7));
    setShowStateSuggestions(true);
  };

  const handleStreetAddressChange = (streetAddress: string) => {
    setShippingData(previous => ({ ...previous, streetAddress }));
  };

  const applyGoogleAddress = (address: {
    streetAddress: string;
    city: string;
    state: string;
    zipCode: string;
  }) => {
    setShippingData(previous => ({
      ...previous,
      countryCode: 'US',
      country: 'United States',
      ...address,
    }));
    setStateSuggestions([]);
    setShowStateSuggestions(false);
    setStateSuggestionIndex(-1);
  };

  const handleStateSelect = (state: string) => {
    setShippingData(previous => ({ ...previous, state }));
    setShowStateSuggestions(false);
    setStateSuggestions([]);
  };

  const handleStateFocus = () => {
    if (shippingData.state.trim() === '' && (requiresCountry || isUK)) {
      setStateSuggestions(
        addressConfig.regions.slice(0, requiresCountry ? 7 : 4).map(region => region.name)
      );
    }
    setShowStateSuggestions(true);
  };

  const handleStateBlur = () => {
    setTimeout(() => setShowStateSuggestions(false), 200);
  };

  const handleStateKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!showStateSuggestions) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setStateSuggestionIndex(previous =>
        previous < stateSuggestions.length - 1 ? previous + 1 : 0
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setStateSuggestionIndex(previous =>
        previous > 0 ? previous - 1 : stateSuggestions.length - 1
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (stateSuggestionIndex >= 0 && stateSuggestionIndex < stateSuggestions.length) {
        handleStateSelect(stateSuggestions[stateSuggestionIndex]);
      }
    } else if (event.key === 'Escape') {
      setShowStateSuggestions(false);
      setStateSuggestionIndex(-1);
    }
  };

  const isFormValid = Boolean(
    product &&
    product.inStock !== false &&
    shippingData.email &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(shippingData.email) &&
    (!requiresCountry || (
      // Ko-fi: name is collected in Phase 2, skip name check here
      (requiresFullName ? Boolean(shippingData.fullName?.trim()) : true) &&
      (isBuyMeACoffee ? Boolean(shippingData.countryCode) : shippingData.countryCode === 'US') &&
      shippingData.country &&
      (!isPaypal || isPaypalEligibleCountry(shippingData.countryCode))
    )) &&
    postalCodeIsValid &&
    shippingData.streetAddress &&
    shippingData.city &&
    shippingData.state
  );

  const focusInvalidField = (fields: string[]) => {
    if (typeof document === 'undefined') return;
    const first = fields.map(name => document.querySelector<HTMLElement>(`[name="${name}"]`)).find(Boolean);
    first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    first?.focus({ preventScroll: true });
  };

  return {
    shippingData,
    restoreShippingData: setShippingData,
    emailError,
    setEmailError,
    stateSuggestions,
    showStateSuggestions,
    stateSuggestionIndex,
    stateInputRef,
    isKofi,
    isBuyMeACoffee,
    usStates: getAddressConfig('US').regions,
    requiresCountry,
    requiresFullName,
    featuredCountries: availableCountries,
    otherCountries: availableOtherCountries,
    addressConfig,
    isPostalCodeValid: postalCodeIsValid,
    isUK,
    isFormValid,
    stateLabel: addressConfig.stateLabel,
    statePlaceholder: addressConfig.statePlaceholder,
    zipLabel: addressConfig.zipLabel,
    zipPlaceholder: addressConfig.zipPlaceholder,
    cityLabel: addressConfig.cityLabel,
    cityPlaceholder: addressConfig.cityPlaceholder,
    handleInputChange,
    handleStreetAddressChange,
    applyGoogleAddress,
    handleStateSelect,
    handleStateFocus,
    handleStateBlur,
    handleStateKeyDown,
    focusInvalidField,
  };
}

export type CheckoutFormController = ReturnType<typeof useCheckoutForm>;
