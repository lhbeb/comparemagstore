"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { X, Search, ArrowRight } from "lucide-react";

interface SearchBarProps {
  open: boolean;
  onClose: () => void;
}

const SearchBar: React.FC<SearchBarProps> = ({ open, onClose }) => {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const desktopContainerRef = useRef<HTMLDivElement>(null);
  const mobileContainerRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  const isInsideSearchUi = (target: EventTarget | null) => {
    if (!(target instanceof Node)) return false;
    return Boolean(
      desktopContainerRef.current?.contains(target) ||
      mobileContainerRef.current?.contains(target)
    );
  };

  const submitSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }
    onClose();
    router.push(`/search?query=${encodeURIComponent(trimmed)}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      onClose();
    }
  };

  // Trap focus inside search overlay containers (allow clicking submit/close buttons)
  useEffect(() => {
    if (!open) return;
    const handleFocus = (e: FocusEvent) => {
      if (!isInsideSearchUi(e.target)) {
        inputRef.current?.focus();
      }
    };
    document.addEventListener("focusin", handleFocus);
    return () => document.removeEventListener("focusin", handleFocus);
  }, [open]);

  // Close on click outside search bar containers
  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (!isInsideSearchUi(e.target)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open, onClose]);

  return open ? (
    <>
      {/* Overlay */}
      <div
        className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm transition-opacity duration-300 animate-fade-in"
        onClick={onClose}
        aria-label="Close search overlay"
      />
      {/* Centered search bar (desktop) */}
      <div className="hidden md:flex fixed left-0 right-0 top-[88px] z-50 justify-center items-start pointer-events-none">
        <div
          ref={desktopContainerRef}
          className="w-full max-w-xl bg-white/80 shadow-2xl rounded-full border border-gray-200 backdrop-blur-lg px-6 py-3 pointer-events-auto animate-scale-fade-in"
          style={{ boxShadow: "0 8px 32px 0 rgba(31, 38, 135, 0.15)" }}
        >
          <form onSubmit={submitSearch} className="flex items-center gap-3 w-full">
            <button
              type="submit"
              className="text-gray-400 hover:text-[#1F3A2E] transition-colors flex-shrink-0"
              aria-label="Search CompareMag products"
            >
              <Search className="h-5 w-5" />
            </button>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search patio furniture, sofas, dining sets..."
              className="bg-transparent outline-none border-0 flex-1 min-w-0 text-[#262626] placeholder-gray-400 text-lg"
              autoFocus={open}
              onKeyDown={handleKeyDown}
              aria-label="Search CompareMag products"
            />
            {query.trim().length > 0 && (
              <button
                type="submit"
                className="text-[#1F3A2E] hover:opacity-80 transition-opacity ml-1 flex-shrink-0"
                aria-label="Submit search"
              >
                <ArrowRight className="h-5 w-5 animate-bounce-x" />
              </button>
            )}
            <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 flex-shrink-0" aria-label="Close search">
              <X className="h-5 w-5" />
            </button>
          </form>
        </div>
      </div>
      {/* Mobile search bar */}
      <div
        ref={mobileContainerRef}
        className="md:hidden fixed left-4 right-4 top-4 z-50 animate-scale-fade-in"
      >
        <div
          className="w-full bg-white shadow-2xl rounded-2xl border border-gray-200 px-4 py-3"
        >
          <form onSubmit={submitSearch} className="flex items-center gap-3 w-full">
            <button
              type="submit"
              className="text-gray-400 hover:text-[#1F3A2E] transition-colors flex-shrink-0"
              aria-label="Search for items"
            >
              <Search className="h-5 w-5" />
            </button>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search patio furniture, sofas, dining sets..."
              className="bg-transparent outline-none border-0 flex-1 min-w-0 text-[#262626] placeholder-gray-400 text-lg"
              autoFocus={open}
              onKeyDown={handleKeyDown}
              aria-label="Search for items"
            />
            {query.trim().length > 0 && (
              <button
                type="submit"
                className="text-[#1F3A2E] hover:opacity-80 transition-opacity ml-1 flex-shrink-0"
                aria-label="Submit search"
              >
                <ArrowRight className="h-5 w-5 animate-bounce-x" />
              </button>
            )}
            <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 flex-shrink-0" aria-label="Close search">
              <X className="h-5 w-5" />
            </button>
          </form>
        </div>
      </div>
    </>
  ) : null;
};

export default SearchBar;
