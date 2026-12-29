import React, { useState, useMemo, useRef } from 'react';
import Image from 'next/image';
import { Plus, Trash2, Star, ImagePlus, X, Upload, ChevronDown, ChevronUp, CalendarDays, ArrowUpDown, UserRound, Download, FileUp } from 'lucide-react';
import type { Review } from '@/types/product';

interface Props {
  reviews: Review[];
  onChange: (reviews: Review[]) => void;
}

// ── Review export / import ────────────────────────────────────────────────
// Portable JSON format shared by every store admin that uses this editor, so a
// file exported on one dashboard imports cleanly on another.
const REVIEW_EXPORT_FORMAT = 'store-reviews';
const REVIEW_EXPORT_VERSION = 1;

const newReviewId = () => Math.random().toString(36).substring(2, 11);

const toIsoDate = (value: unknown): string => {
  if (typeof value !== 'string' || !value.trim()) return new Date().toISOString().split('T')[0];
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString().split('T')[0] : parsed.toISOString().split('T')[0];
};

const str = (value: unknown): string => (typeof value === 'string' ? value : value == null ? '' : String(value));

/** Turn any reasonable review-shaped object into a clean Review with a fresh id. */
function normalizeImportedReview(raw: any): Review | null {
  if (!raw || typeof raw !== 'object') return null;
  const content = str(raw.content ?? raw.text ?? raw.body ?? raw.comment).trim();
  const author = str(raw.author ?? raw.name ?? raw.reviewer).trim();
  if (!content && !author) return null;
  const ratingNum = Number(raw.rating ?? raw.stars ?? 5);
  const rating = Number.isFinite(ratingNum) ? Math.min(5, Math.max(1, Math.round(ratingNum))) : 5;
  const images = Array.isArray(raw.images)
    ? raw.images.map((img: unknown) => str(img).trim()).filter(Boolean)
    : typeof raw.images === 'string' && raw.images.trim()
      ? raw.images.split(',').map((img: string) => img.trim()).filter(Boolean)
      : [];
  const review: Review = {
    id: newReviewId(),
    author,
    rating,
    date: toIsoDate(raw.date ?? raw.createdAt ?? raw.created_at),
    title: str(raw.title).trim(),
    content,
    productTitle: str(raw.productTitle ?? raw.product_title).trim(),
    images,
  };
  if (raw.avatar) review.avatar = str(raw.avatar).trim();
  if (raw.location) review.location = str(raw.location).trim();
  if (raw.purchaseDate) review.purchaseDate = str(raw.purchaseDate).trim();
  if (raw.productSlug ?? raw.product_slug) review.productSlug = str(raw.productSlug ?? raw.product_slug).trim();
  if (typeof raw.verified === 'boolean') review.verified = raw.verified;
  if (Number.isFinite(Number(raw.helpful)) && Number(raw.helpful) > 0) review.helpful = Math.round(Number(raw.helpful));
  return review;
}

/** Accepts our export file, a plain array of reviews, or a single review object. */
function extractReviewList(parsed: any): any[] {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.reviews)) return parsed.reviews;
  if (parsed && Array.isArray(parsed.nativeReviews)) return parsed.nativeReviews;
  if (parsed && typeof parsed === 'object') return [parsed];
  return [];
}

const reviewFingerprint = (r: Pick<Review, 'author' | 'content' | 'date'>) =>
  `${r.author.trim().toLowerCase()}|${r.content.trim().toLowerCase()}|${toIsoDate(r.date)}`;

// ── Image packing ─────────────────────────────────────────────────────────
// Store image URLs are site-specific (each admin rewrites /api/product-images/
// links to its own storage), so exports embed the actual image bytes and
// imports re-upload them into the destination store's storage.
const MAX_EMBED_BYTES = 10 * 1024 * 1024; // matches /api/admin/upload-image limit

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Same-site images are fetched by path so www/non-www hosts don't trip CORS. */
function fetchableUrl(url: string): string {
  try {
    const parsed = new URL(url, window.location.origin);
    const strip = (h: string) => h.replace(/^www\./, '');
    if (strip(parsed.hostname) === strip(window.location.hostname)) return parsed.pathname + parsed.search;
    return parsed.toString();
  } catch {
    return url;
  }
}

async function embedImage(url: string): Promise<string> {
  if (!url || url.startsWith('data:')) return url;
  try {
    const res = await fetch(fetchableUrl(url));
    if (!res.ok) return url;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') || blob.size > MAX_EMBED_BYTES) return url;
    return await blobToDataUrl(blob);
  } catch {
    return url; // keep the link if the image can't be read
  }
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

const extForType = (type: string) =>
  ({ 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' } as Record<string, string>)[type] || 'jpg';

/** Upload one image (embedded or remote) into this store; returns the new URL, or null on failure. */
async function uploadImageToStore(source: string, reviewId: string, name: string): Promise<string | null> {
  try {
    let blob: Blob;
    if (source.startsWith('data:')) {
      blob = await dataUrlToBlob(source);
    } else {
      const res = await fetch(fetchableUrl(source));
      if (!res.ok) return null;
      blob = await res.blob();
    }
    if (!blob.type.startsWith('image/') || blob.size > MAX_EMBED_BYTES) return null;
    const formData = new FormData();
    formData.append('file', new File([blob], `${name}.${extForType(blob.type)}`, { type: blob.type }));
    formData.append('path', `review-images/${reviewId}/${name}-${Date.now()}.${extForType(blob.type)}`);
    const res = await fetch('/api/admin/upload-image', { method: 'POST', body: formData });
    const data = await res.json().catch(() => ({}));
    return res.ok && data.url ? String(data.url) : null;
  } catch {
    return null;
  }
}

/** Re-host a review's avatar and photos in this store. Failed embedded images are dropped; failed links are kept. */
async function rehostReviewImages(review: Review): Promise<{ review: Review; uploaded: number; failed: number }> {
  let uploaded = 0;
  let failed = 0;
  const handle = async (src: string, name: string): Promise<string | null> => {
    const url = await uploadImageToStore(src, review.id, name);
    if (url) { uploaded += 1; return url; }
    failed += 1;
    return src.startsWith('data:') ? null : src;
  };
  const images: string[] = [];
  for (let i = 0; i < (review.images || []).length; i += 1) {
    const out = await handle(review.images![i], `photo-${i + 1}`);
    if (out) images.push(out);
  }
  const next: Review = { ...review, images };
  if (review.avatar) {
    const avatar = await handle(review.avatar, 'avatar');
    if (avatar) next.avatar = avatar; else delete next.avatar;
  }
  return { review: next, uploaded, failed };
}

async function downloadReviewsFile(list: Review[], fileLabel: string) {
  const packed = [];
  for (const review of list) {
    const copy: Partial<Review> = { ...review };
    delete copy.id; // ids are regenerated on import
    copy.images = await Promise.all((review.images || []).filter(Boolean).map(embedImage));
    if (review.avatar) copy.avatar = await embedImage(review.avatar);
    packed.push(copy);
  }
  const payload = {
    format: REVIEW_EXPORT_FORMAT,
    version: REVIEW_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    source: typeof window !== 'undefined' ? window.location.hostname : '',
    count: list.length,
    imagesEmbedded: true,
    reviews: packed,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const host = (payload.source || 'store').replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '-');
  a.href = url;
  a.download = `${host}-${fileLabel}-${new Date().toISOString().split('T')[0]}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const slugForFile = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'review';

export default function AdminSellerReviewsEditor({ reviews, onChange }: Props) {
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [dateSort, setDateSort] = useState<'newest' | 'oldest'>('newest');
  const [importNotice, setImportNotice] = useState<{ kind: 'ok' | 'error' | 'busy'; text: string } | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const runExport = async (list: Review[], label: string) => {
    if (!list.length || transferBusy) return;
    setTransferBusy(true);
    setImportNotice({ kind: 'busy', text: 'Packing reviews and images…' });
    try {
      await downloadReviewsFile(list, label);
      setImportNotice({ kind: 'ok', text: `Exported ${list.length} review${list.length !== 1 ? 's' : ''} with images.` });
    } catch {
      setImportNotice({ kind: 'error', text: 'Export failed. Please try again.' });
    } finally {
      setTransferBusy(false);
    }
  };

  const exportAllReviews = () => void runExport(reviews, `reviews-${reviews.length}`);

  const exportSingleReview = (review: Review) =>
    void runExport([review], `review-${slugForFile(review.author || review.title || 'review')}`);

  const handleImportFile = async (file: File) => {
    if (transferBusy) return;
    setTransferBusy(true);
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = extractReviewList(parsed)
        .map(normalizeImportedReview)
        .filter((r): r is Review => Boolean(r));
      if (!incoming.length) {
        setImportNotice({ kind: 'error', text: 'No reviews found in this file.' });
        return;
      }
      const existing = new Set(reviews.map(reviewFingerprint));
      const fresh: Review[] = [];
      let skipped = 0;
      for (const rev of incoming) {
        const key = reviewFingerprint(rev);
        if (existing.has(key)) { skipped += 1; continue; }
        existing.add(key);
        fresh.push(rev);
      }
      // Upload every avatar/photo into this store so nothing points at another site.
      const rehosted: Review[] = [];
      let uploaded = 0;
      let failed = 0;
      for (let i = 0; i < fresh.length; i += 1) {
        const hasImages = (fresh[i].images || []).length > 0 || Boolean(fresh[i].avatar);
        if (!hasImages) { rehosted.push(fresh[i]); continue; }
        setImportNotice({ kind: 'busy', text: `Uploading images… review ${i + 1} of ${fresh.length}` });
        const result = await rehostReviewImages(fresh[i]);
        rehosted.push(result.review);
        uploaded += result.uploaded;
        failed += result.failed;
      }
      if (rehosted.length) onChange([...reviews, ...rehosted]);
      setImportNotice({
        kind: failed ? 'error' : 'ok',
        text: `Imported ${rehosted.length} review${rehosted.length !== 1 ? 's' : ''}` +
          (uploaded ? ` and ${uploaded} image${uploaded !== 1 ? 's' : ''}` : '') +
          (skipped ? `, skipped ${skipped} duplicate${skipped !== 1 ? 's' : ''}` : '') +
          (failed ? `; ${failed} image${failed !== 1 ? 's' : ''} could not be uploaded` : '') +
          (rehosted.length ? '. Click Save to keep them.' : '.'),
      });
    } catch {
      setImportNotice({ kind: 'error', text: 'Could not read this file. Please choose a reviews .json export.' });
    } finally {
      setTransferBusy(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  // collapsed[id] === false means OPEN; undefined/true means CLOSED (default)
  const toggleCollapse = (id: string) =>
    setCollapsed(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));

  const addReview = () => {
    const newReview: Review = {
      id: Math.random().toString(36).substring(2, 11),
      author: '',
      rating: 5,
      date: new Date().toISOString().split('T')[0], // YYYY-MM-DD
      title: '',
      content: '',
      productTitle: '',
      images: [],
    };
    onChange([...reviews, newReview]);
  };

  const removeReview = (id: string) => onChange(reviews.filter(r => r.id !== id));

  const updateReview = (id: string, field: keyof Review, value: any) =>
    onChange(reviews.map(r => (r.id === id ? { ...r, [field]: value } : r)));

  const addImageSlot = (reviewId: string) => {
    const review = reviews.find(r => r.id === reviewId);
    if (!review) return;
    updateReview(reviewId, 'images', [...(review.images || []), '']);
  };

  const updateImageUrl = (reviewId: string, imgIndex: number, url: string) => {
    const review = reviews.find(r => r.id === reviewId);
    if (!review) return;
    const imgs = [...(review.images || [])];
    imgs[imgIndex] = url;
    updateReview(reviewId, 'images', imgs);
  };

  const removeImageSlot = (reviewId: string, imgIndex: number) => {
    const review = reviews.find(r => r.id === reviewId);
    if (!review) return;
    updateReview(reviewId, 'images', (review.images || []).filter((_, i) => i !== imgIndex));
  };

  const handleImageUpload = async (reviewId: string, imgIndex: number, file: File) => {
    setUploadingFor(`${reviewId}-${imgIndex}`);
    try {
      const formData = new FormData();
      const path = `review-images/${reviewId}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      formData.append('file', file);
      formData.append('path', path);
      const res = await fetch('/api/admin/upload-image', { method: 'POST', body: formData });
      const data = await res.json();
      if (data.url) {
        updateImageUrl(reviewId, imgIndex, data.url);
      } else {
        alert('Upload failed: ' + (data.error || 'Unknown error'));
      }
    } catch {
      alert('Upload failed. Please try again.');
    } finally {
      setUploadingFor(null);
    }
  };

  const handleAvatarUpload = async (reviewId: string, file: File) => {
    setUploadingFor(`${reviewId}-avatar`);
    try {
      const formData = new FormData();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      formData.append('file', file);
      formData.append('path', `review-images/${reviewId}/avatar-${Date.now()}-${safeName}`);
      const res = await fetch('/api/admin/upload-image', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || 'Upload failed');
      updateReview(reviewId, 'avatar', data.url);
    } catch (error) {
      alert(`Profile picture upload failed: ${error instanceof Error ? error.message : 'Please try again.'}`);
    } finally {
      setUploadingFor(null);
    }
  };

  // Format date string for display in the date input (expects YYYY-MM-DD)
  const toInputDate = (dateStr: string): string => {
    if (!dateStr) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
    try { return new Date(dateStr).toISOString().split('T')[0]; } catch { return ''; }
  };

  // Sorted view for rendering — does NOT mutate the underlying array
  const sortedReviews = useMemo(() => {
    return [...reviews].sort((a, b) => {
      const da = a.date ? new Date(a.date).getTime() : 0;
      const db = b.date ? new Date(b.date).getTime() : 0;
      return dateSort === 'newest' ? db - da : da - db;
    });
  }, [reviews, dateSort]);

  return (
    <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center">
            <Star className="h-4 w-4 text-amber-500 fill-amber-400" />
          </div>
          <div>
            <h2 className="font-semibold text-[#262626] text-sm">Native Reviews</h2>
            <p className="text-xs text-gray-400">
              {reviews.length === 0
                ? 'No reviews yet'
                : `${reviews.length} review${reviews.length !== 1 ? 's' : ''} — merged with product reviews on the listing page`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* Sort by date toggle */}
          {reviews.length > 1 && (
            <button
              type="button"
              onClick={() => setDateSort(d => d === 'newest' ? 'oldest' : 'newest')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
              title={`Sorted: ${dateSort === 'newest' ? 'Newest first' : 'Oldest first'}`}
            >
              <ArrowUpDown className="h-3 w-3" />
              {dateSort === 'newest' ? 'Newest' : 'Oldest'}
            </button>
          )}
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImportFile(f); }}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            disabled={transferBusy}
            className="disabled:opacity-50 disabled:cursor-wait inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
            title="Import reviews from a .json export"
          >
            <FileUp className="h-3 w-3" />
            Import
          </button>
          {reviews.length > 0 && (
            <button
              type="button"
              onClick={exportAllReviews}
              disabled={transferBusy}
              className="disabled:opacity-50 disabled:cursor-wait inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
              title="Download all reviews as a .json file"
            >
              <Download className="h-3 w-3" />
              Export all
            </button>
          )}
          <button
            type="button"
            onClick={addReview}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1F3A2E] text-white text-xs font-medium rounded-xl hover:bg-[#16221C] transition-all shadow-sm"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Review
          </button>
        </div>
      </div>

      {importNotice && (
        <div className={`flex items-center justify-between gap-3 px-5 py-2.5 text-xs border-b ${importNotice.kind === 'ok' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : importNotice.kind === 'busy' ? 'bg-amber-50 text-amber-700 border-amber-100' : 'bg-red-50 text-red-600 border-red-100'}`}>
          <span>{importNotice.text}</span>
          <button type="button" onClick={() => setImportNotice(null)} className="opacity-60 hover:opacity-100" title="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="divide-y divide-gray-100">
        {reviews.length === 0 ? (
          <div className="py-14 text-center">
            <div className="w-12 h-12 bg-amber-50 rounded-xl flex items-center justify-center mx-auto mb-3">
              <Star className="h-6 w-6 text-amber-300" />
            </div>
            <p className="text-sm text-gray-500 font-medium">No native reviews yet</p>
            <p className="text-xs text-gray-400 mt-1">Click &quot;Add Review&quot; to create one, or &quot;Import&quot; to load a reviews .json export.</p>
          </div>
        ) : (
          sortedReviews.map((review, index) => {
            const isCollapsed = collapsed[review.id] !== false; // default: collapsed
            return (
              <div key={review.id} className="group">
                {/* Review header row — always visible */}
                <div
                  className="flex items-center gap-3 px-5 py-3 cursor-pointer hover:bg-gray-50 transition-colors select-none"
                  onClick={() => toggleCollapse(review.id)}
                >
                  <div className="relative h-9 w-9 flex-shrink-0 overflow-hidden rounded-full border border-gray-200 bg-white">
                    {review.avatar ? (
                      <Image src={review.avatar} alt="" fill unoptimized sizes="36px" className="object-cover" />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center"><UserRound className="h-5 w-5 text-gray-400" /></span>
                    )}
                  </div>
                  {/* Star rating pills */}
                  <div className="flex gap-0.5 flex-shrink-0">
                    {[1, 2, 3, 4, 5].map(s => (
                      <Star
                        key={s}
                        className={`h-3.5 w-3.5 ${s <= review.rating ? 'text-amber-400 fill-amber-400' : 'text-gray-200 fill-gray-200'}`}
                      />
                    ))}
                  </div>

                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium text-[#262626] truncate">
                      {review.author || <span className="text-gray-400 italic">Unnamed reviewer</span>}
                    </span>
                    {review.title && (
                      <span className="ml-2 text-xs text-gray-400 truncate">— {review.title}</span>
                    )}
                  </div>

                  {review.date && (
                    <span className="flex items-center gap-1 text-xs text-gray-400 flex-shrink-0">
                      <CalendarDays className="h-3 w-3" />
                      {toInputDate(review.date)}
                    </span>
                  )}

                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-xs text-gray-400">#{index + 1}</span>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); exportSingleReview(review); }}
                      className="p-1 text-gray-300 hover:text-gray-600 transition-colors rounded"
                      title="Export this review"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); removeReview(review.id); }}
                      className="p-1 text-gray-300 hover:text-red-500 transition-colors rounded"
                      title="Remove review"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    {isCollapsed
                      ? <ChevronDown className="h-4 w-4 text-gray-400" />
                      : <ChevronUp className="h-4 w-4 text-gray-400" />
                    }
                  </div>
                </div>

                {/* Collapsible body */}
                {!isCollapsed && (
                  <div className="px-5 pb-5 pt-1 space-y-4 bg-[#fafafa] border-t border-gray-100">

                    {/* Reviewer profile picture */}
                    <div className="flex items-center gap-4 pt-3">
                      <div className="relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-full border border-gray-200 bg-white">
                        {review.avatar ? (
                          <Image src={review.avatar} alt={`${review.author || 'Reviewer'} profile`} fill unoptimized sizes="64px" className="object-cover" />
                        ) : (
                          <span className="absolute inset-0 flex items-center justify-center"><UserRound className="h-8 w-8 text-gray-400" /></span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="mr-2">
                          <p className="text-sm font-medium text-gray-700">Reviewer profile picture</p>
                          <p className="text-xs text-gray-400">Shown beside this review on the product page.</p>
                        </div>
                        <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${uploadingFor === `${review.id}-avatar` ? 'cursor-wait bg-gray-100 text-gray-400' : 'bg-[#1F3A2E]/8 text-[#1F3A2E] hover:bg-[#1F3A2E]/15'}`}>
                          <Upload className="h-3.5 w-3.5" />
                          {uploadingFor === `${review.id}-avatar` ? 'Uploading…' : 'Upload photo'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            disabled={uploadingFor === `${review.id}-avatar`}
                            className="sr-only"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file) void handleAvatarUpload(review.id, file);
                              event.target.value = '';
                            }}
                          />
                        </label>
                        {review.avatar && (
                          <button type="button" onClick={() => updateReview(review.id, 'avatar', '')} className="rounded-lg px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50">
                            Remove photo
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Row 1: Author + Date */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1.5">
                          Author Name
                        </label>
                        <input
                          type="text"
                          value={review.author || ''}
                          onChange={(e) => updateReview(review.id, 'author', e.target.value)}
                          placeholder="e.g. John Doe"
                          className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-[#1F3A2E] focus:border-[#1F3A2E] outline-none transition-all text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1.5 flex items-center gap-1.5">
                          <CalendarDays className="h-3.5 w-3.5 text-gray-400" />
                          Review Date
                        </label>
                        <input
                          type="date"
                          value={toInputDate(review.date)}
                          onChange={(e) => updateReview(review.id, 'date', e.target.value)}
                          className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-[#1F3A2E] focus:border-[#1F3A2E] outline-none transition-all text-sm"
                        />
                      </div>
                    </div>

                    {/* Row 2: Listing title + Rating */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1.5">
                          Listing Title <span className="font-normal text-gray-400">(optional)</span>
                        </label>
                        <input
                          type="text"
                          value={review.productTitle || ''}
                          onChange={(e) => updateReview(review.id, 'productTitle', e.target.value)}
                          placeholder="e.g. Vintage Camera"
                          className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-[#1F3A2E] focus:border-[#1F3A2E] outline-none transition-all text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1.5">Rating</label>
                        <div className="flex items-center gap-1 h-[38px]">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => updateReview(review.id, 'rating', star)}
                              className="p-1 transition-all hover:scale-110"
                            >
                              <Star
                                className={`h-5 w-5 transition-colors ${
                                  star <= (review.rating || 0)
                                    ? 'text-amber-400 fill-amber-400'
                                    : 'text-gray-200 fill-gray-200 hover:text-amber-300 hover:fill-amber-300'
                                }`}
                              />
                            </button>
                          ))}
                          <span className="ml-2 text-sm font-medium text-gray-600">{review.rating}/5</span>
                        </div>
                      </div>
                    </div>

                    {/* Row 3: Review Title */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1.5">Review Title</label>
                      <input
                        type="text"
                        value={review.title || ''}
                        onChange={(e) => updateReview(review.id, 'title', e.target.value)}
                        placeholder="e.g. Great quality!"
                        className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-[#1F3A2E] focus:border-[#1F3A2E] outline-none transition-all text-sm"
                      />
                    </div>

                    {/* Row 4: Content */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1.5">Review Content</label>
                      <textarea
                        value={review.content || ''}
                        onChange={(e) => updateReview(review.id, 'content', e.target.value)}
                        rows={3}
                        placeholder="The actual review text..."
                        className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-[#1F3A2E] focus:border-[#1F3A2E] outline-none transition-all text-sm resize-y"
                      />
                    </div>

                    {/* Row 5: Images */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-medium text-gray-600 flex items-center gap-1.5">
                          <ImagePlus className="h-3.5 w-3.5 text-gray-400" />
                          Review Images
                          <span className="text-gray-400 font-normal">(optional)</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => addImageSlot(review.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1F3A2E] hover:text-[#16221C] transition-colors"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add Image
                        </button>
                      </div>

                      {(review.images || []).length === 0 ? (
                        <p className="text-xs text-gray-400 italic py-1">
                          No images — click &quot;Add Image&quot; to attach photos.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {(review.images || []).map((imgUrl, imgIndex) => {
                            const slotKey = `${review.id}-${imgIndex}`;
                            const isUploading = uploadingFor === slotKey;
                            return (
                              <div key={imgIndex} className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl overflow-hidden p-1.5">
                                {/* Thumbnail */}
                                <div className="w-10 h-10 flex-shrink-0 rounded-lg border border-gray-100 overflow-hidden bg-gray-50 flex items-center justify-center">
                                  {typeof imgUrl === 'string' && imgUrl.length > 0 ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={imgUrl} alt={`Preview ${imgIndex + 1}`} className="w-full h-full object-cover" />
                                  ) : (
                                    <ImagePlus className="h-4 w-4 text-gray-300" />
                                  )}
                                </div>
                                {/* URL input */}
                                <input
                                  type="url"
                                  value={typeof imgUrl === 'string' ? imgUrl : ''}
                                  onChange={(e) => updateImageUrl(review.id, imgIndex, e.target.value)}
                                  placeholder="https://… or upload →"
                                  className="flex-1 px-2.5 py-1.5 border-0 bg-transparent focus:outline-none text-sm text-gray-700 placeholder:text-gray-300"
                                />
                                {/* Upload button */}
                                <label
                                  className={`relative flex-shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                                    isUploading
                                      ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                      : 'bg-[#1F3A2E]/8 text-[#1F3A2E] hover:bg-[#1F3A2E]/15'
                                  }`}
                                >
                                  <Upload className="h-3.5 w-3.5" />
                                  {isUploading ? 'Uploading…' : 'Upload'}
                                  {!isUploading && (
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="absolute inset-0 opacity-0 cursor-pointer"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) handleImageUpload(review.id, imgIndex, file);
                                        e.target.value = '';
                                      }}
                                    />
                                  )}
                                </label>
                                {/* Remove */}
                                <button
                                  type="button"
                                  onClick={() => removeImageSlot(review.id, imgIndex)}
                                  className="flex-shrink-0 p-1.5 text-gray-300 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
