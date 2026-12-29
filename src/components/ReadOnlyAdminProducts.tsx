"use client";

import { useMemo, useState } from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, Eye, Search } from 'lucide-react';
import AdminLayout from './AdminLayout';

interface ProductPreview {
  slug: string;
  title: string;
  price: number;
  currency?: string;
  images: string[];
  inStock?: boolean;
  published?: boolean;
}

export default function ReadOnlyAdminProducts({ products, error }: { products: ProductPreview[]; error: string }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => products.filter(product =>
    `${product.title} ${product.slug}`.toLowerCase().includes(search.trim().toLowerCase())), [products, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / 20));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * 20, currentPage * 20);

  return (
    <AdminLayout title="Products" subtitle={`${products.length} products`}>
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
      <div className="relative mb-6 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-gray-400" />
        <input aria-label="Search products" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }}
          placeholder="Search products..." className="w-full rounded-lg border border-gray-200 bg-white py-3 pl-10 pr-3 text-sm focus:border-[#1F3A2E] focus:outline-none" />
      </div>
      <div className="border-y border-gray-200 bg-white">
        {visible.map(product => (
          <div key={product.slug} className="flex items-center gap-3 border-b border-gray-100 px-3 py-4 last:border-b-0 sm:gap-5">
            <div className="relative h-14 w-14 shrink-0">
              {product.images?.[0] && <Image src={product.images[0]} alt="" fill className="object-contain" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium text-gray-900">{product.title}</p>
              <p className="mt-1 break-all text-xs text-gray-500">{product.slug}</p>
              <p className="mt-1 text-xs text-gray-500">{product.published ? 'Published' : 'Draft'} / {product.inStock === false ? 'Sold out' : 'In stock'}</p>
              <p className="mt-1 text-sm font-semibold text-gray-900 sm:hidden">
                {new Intl.NumberFormat('en-US', { style: 'currency', currency: product.currency || 'USD' }).format(product.price)}
              </p>
            </div>
            <p className="hidden shrink-0 text-sm font-semibold text-gray-900 sm:block">
              {new Intl.NumberFormat('en-US', { style: 'currency', currency: product.currency || 'USD' }).format(product.price)}
            </p>
            <a href={`/products/${encodeURIComponent(product.slug)}`} target="_blank" rel="noopener noreferrer"
              aria-label={`View ${product.title}`} title="View product" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-[#1F3A2E]">
              <Eye className="h-5 w-5" />
            </a>
          </div>
        ))}
        {visible.length === 0 && <p className="py-10 text-center text-sm text-gray-500">No products found.</p>}
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{filtered.length} products / Page {currentPage} of {pageCount}</p>
        <div className="flex gap-2">
          <button type="button" aria-label="Previous page" title="Previous page" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}
            className="flex h-11 w-11 items-center justify-center rounded-lg border border-gray-200 bg-white disabled:opacity-40"><ChevronLeft className="h-5 w-5" /></button>
          <button type="button" aria-label="Next page" title="Next page" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}
            className="flex h-11 w-11 items-center justify-center rounded-lg border border-gray-200 bg-white disabled:opacity-40"><ChevronRight className="h-5 w-5" /></button>
        </div>
      </div>
    </AdminLayout>
  );
}
