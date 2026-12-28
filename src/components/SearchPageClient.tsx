"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import ProductCard from "@/components/ProductCard";
import type { Product } from "@/types/product";
import { Loader2 } from "lucide-react";

import { filterProductsByCategory, isCompareMagCoffeeProduct, CATALOG_NAVIGATION } from "@/config/categories";

interface SearchPageClientProps {
  initialQuery?: string;
  initialCategory?: string;
}

const CATALOG_CATEGORIES = CATALOG_NAVIGATION.map((item) => item.label);

function getExactCatalogCategory(value: string): string {
  const normalizedValue = value.trim().toLowerCase();

  return (
    CATALOG_CATEGORIES.find(
      (category) => category.toLowerCase() === normalizedValue,
    ) || CATALOG_NAVIGATION.find((item) => item.categoryKey === normalizedValue)?.label || ""
  );
}

const SEARCH_STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "are", "was", "but", "not", "all", "can", "has", "have",
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWholeWord(text: string, token: string): boolean {
  if (!text || !token) return false;
  return new RegExp(`\\b${escapeRegExp(token)}\\b`, "i").test(text);
}

/**
 * Relevance search restricted to published coffee catalog products.
 * Uses whole-word matching, ignores standalone single-character tokens,
 * and requires meaningful lexical match coverage so unrelated queries
 * (e.g. "Playstation 5 slim") return zero results instead of matching
 * coffee machines that happen to contain "5".
 */
function advancedSearch(products: Product[], query: string): Product[] {
  const catalog = products.filter(
    (product) => product.published !== false && isCompareMagCoffeeProduct(product),
  );
  if (!query.trim()) {
    return catalog;
  }

  const normalizedQuery = query.toLowerCase().trim().replace(/\s+/g, " ");
  const rawTokens = normalizedQuery
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const meaningfulTokens = Array.from(
    new Set(
      rawTokens.filter(
        (token) => token.length >= 2 && !SEARCH_STOP_WORDS.has(token),
      ),
    ),
  );
  const alphaTokens = meaningfulTokens.filter((token) => /[a-z]/.test(token));

  const scoredProducts = catalog.map((product) => {
    let score = 0;
    const title = String(product.title || "").toLowerCase().trim();
    const description = String(product.description || "").toLowerCase().trim();
    const brand = String(product.brand || "").toLowerCase().trim();
    const category = String(product.category || "").toLowerCase().trim();
    const slug = String(product.slug || "").toLowerCase().replace(/[-_]+/g, " ").trim();

    if (title === normalizedQuery) score += 1000;
    if (slug === normalizedQuery) score += 900;
    if (brand === normalizedQuery) score += 800;

    if (normalizedQuery.length >= 3 && title.includes(normalizedQuery)) {
      score += 500;
      if (title.startsWith(normalizedQuery)) score += 200;
    }
    if (normalizedQuery.length >= 3 && slug.includes(normalizedQuery)) {
      score += 400;
      if (slug.startsWith(normalizedQuery)) score += 150;
    }
    if (normalizedQuery.length >= 3 && brand.includes(normalizedQuery)) {
      score += 500;
    }
    if (normalizedQuery.length >= 3 && description.includes(normalizedQuery)) {
      score += 200;
    }
    if (normalizedQuery.length >= 3 && category.includes(normalizedQuery)) {
      score += 150;
    }

    let matchedMeaningful = 0;
    let matchedAlpha = 0;

    for (const token of meaningfulTokens) {
      let tokenMatched = false;

      if (hasWholeWord(title, token)) {
        score += 100;
        if (title.startsWith(token) || title.includes(` ${token}`)) {
          score += 50;
        }
        tokenMatched = true;
      }
      if (hasWholeWord(brand, token)) {
        score += 120;
        tokenMatched = true;
      }
      if (hasWholeWord(slug, token)) {
        score += 80;
        tokenMatched = true;
      }
      if (hasWholeWord(category, token)) {
        score += 40;
        tokenMatched = true;
      }
      if (token.length >= 3 && hasWholeWord(description, token)) {
        score += 25;
        tokenMatched = true;
      }

      if (tokenMatched) {
        matchedMeaningful += 1;
        if (/[a-z]/.test(token)) matchedAlpha += 1;
      }
    }

    // For multi-word queries containing letter words, require strong coverage
    // so partial coincidences never return unrelated products.
    if (alphaTokens.length >= 2 && matchedAlpha < Math.ceil(alphaTokens.length * 0.6)) {
      return { product, score: 0 };
    }
    if (alphaTokens.length === 1 && matchedAlpha === 0) {
      return { product, score: 0 };
    }
    if (meaningfulTokens.length > 0 && matchedMeaningful === 0 && score < 400) {
      return { product, score: 0 };
    }

    return { product, score };
  });

  return scoredProducts
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.product);
}

export default function SearchPageClient({ initialQuery, initialCategory }: SearchPageClientProps) {
  const searchParams = useSearchParams();
  const queryParam = searchParams.get("query") || initialQuery || "";
  const categoryParam = searchParams.get("category") || initialCategory || "";
  const exactCategory = getExactCatalogCategory(categoryParam) || getExactCatalogCategory(queryParam) || categoryParam.trim();
  const activeTerm = exactCategory || queryParam;
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  // Pagination constants
  const ITEMS_PER_PAGE = 12;
  const totalPages = Math.max(1, Math.ceil(products.length / ITEMS_PER_PAGE));
  
  // Reset to page 1 when the search or category changes
  useEffect(() => {
    setCurrentPage(1);
  }, [queryParam, exactCategory]);

  // Fetch and search products
  useEffect(() => {
    const fetchAndSearch = async () => {
      setLoading(true);
      setError(null);
      setCurrentPage(1); // Reset page when new search starts

      try {
        // Fetch all products from the API
        const response = await fetch("/api/products");
        if (!response.ok) {
          throw new Error("Failed to fetch products");
        }

        const allProducts: Product[] = await response.json();

        let filteredProducts: Product[] = [];
        if (exactCategory) {
          filteredProducts = filterProductsByCategory(allProducts, exactCategory);
        } else if (queryParam.trim()) {
          filteredProducts = advancedSearch(allProducts, queryParam);
        } else {
          // If neither category nor query is provided, show all products
          filteredProducts = filterProductsByCategory(allProducts, "all");
        }

        setProducts(filteredProducts);
      } catch (err) {
        console.error("Search error:", err);
        setError(err instanceof Error ? err.message : "Failed to search products");
        setProducts([]);
      } finally {
        setLoading(false);
      }
    };

    fetchAndSearch();
  }, [queryParam, exactCategory, activeTerm]);

  // Paginated products
  const paginatedProducts = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    const endIndex = startIndex + ITEMS_PER_PAGE;
    return products.slice(startIndex, endIndex);
  }, [products, currentPage]);

  if (loading) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="h-12 w-12 text-[#163780] animate-spin mx-auto mb-4" />
          <p className="text-gray-600 text-lg">Loading products...</p>
          <p className="text-gray-500 text-sm mt-2">Finding products in our database</p>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center max-w-md mx-auto px-4">
          <p className="text-red-600 text-lg mb-2">Search Error</p>
          <p className="text-gray-600">{error}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50">
      {products.length === 0 ? (
        <div className="container mx-auto px-4 py-16 text-center">
          <p className="text-gray-600 text-lg mb-2">
            No products found for &quot;{activeTerm}&quot;
          </p>
          <p className="text-gray-500 text-sm">
            Try searching with different keywords or check your spelling
          </p>
        </div>
      ) : (
        <>
          <div className="container mx-auto px-4 py-8">
            <h1 className="text-2xl font-bold text-[#262626] mb-2">
              {exactCategory ? (
                exactCategory
              ) : queryParam ? (
                <>Search Results for &quot;{queryParam}&quot;</>
              ) : (
                <>All CompareMag Products</>
              )}
            </h1>
            <p className="text-gray-600">
              Found {products.length} {products.length === 1 ? "product" : "products"}
            </p>
          </div>
          
          <div className="container mx-auto px-4 pb-16">
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {paginatedProducts.map((product) => (
                <ProductCard key={product.id} product={product} showFullImage />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="mt-8 flex justify-center gap-2">
                <button
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                  className={`px-4 py-2 rounded-lg ${
                    currentPage === 1
                      ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                      : "bg-white text-gray-700 border border-gray-300 hover:bg-[#163780]/10"
                  }`}
                >
                  Previous
                </button>
                <span className="px-4 py-2 text-gray-700">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                  className={`px-4 py-2 rounded-lg ${
                    currentPage === totalPages
                      ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                      : "bg-white text-gray-700 border border-gray-300 hover:bg-[#163780]/10"
                  }`}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}
