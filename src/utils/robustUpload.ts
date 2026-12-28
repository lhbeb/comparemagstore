/**
 * Robust Image Upload Utility
 * Handles retries, exponential backoff, sequential uploads, and better error handling
 */

export interface UploadOptions {
  file: File;
  path: string;
  folder: string;
  onProgress?: (progress: number) => void;
  maxRetries?: number;
  retryDelay?: number;
  timeout?: number;
  onRetry?: (attempt: number, maxRetries: number, delayMs: number, error: string) => void;
}

export interface UploadResult {
  success: boolean;
  url?: string;
  path?: string;
  error?: string;
  retries?: number;
}

/**
 * Sleep utility for delays
 */
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

export function getSupportedImageContentType(file: File): string | null {
  const browserType = file.type.toLowerCase();
  if (browserType === 'image/jpg') return 'image/jpeg';
  if (IMAGE_TYPES.has(browserType)) return browserType;
  if (browserType && browserType !== 'application/octet-stream') return null;
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  return MIME_BY_EXTENSION[extension] || null;
}

/**
 * Parse response as JSON with fallback for HTML/plain text errors
 */
async function readResponse(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : { message: String(value) };
  } catch {
    return { message: text.slice(0, 500) };
  }
}

function responseMessage(body: Record<string, unknown>, response: Response): string {
  const message = [body.message, body.error, body.msg]
    .find((value): value is string => typeof value === 'string' && value.trim().length > 0);
  return message || `Request failed (${response.status}${response.statusText ? ` ${response.statusText}` : ''}).`;
}

async function refreshAdminSession(): Promise<string | null> {
  try {
    const response = await fetch('/api/admin/refresh', { method: 'POST', credentials: 'include' });
    if (!response.ok) return null;
    const data = await response.json();
    if (typeof data.token !== 'string' || !data.token) return null;
    localStorage.setItem('admin_token', data.token);
    return data.token;
  } catch {
    return null;
  }
}

/**
 * Upload a single image with retry mechanism
 */
export async function uploadImageWithRetry(
  options: UploadOptions
): Promise<UploadResult> {
  const {
    file,
    path,
    folder,
    onProgress,
    maxRetries = 3,
    retryDelay = 1000,
    timeout = 120000, // 2 minutes default timeout
    onRetry,
  } = options;

  let lastError: string | undefined;
  let attempt = 0;
  let refreshedSession = false;
  const contentType = getSupportedImageContentType(file) || '';

  // Validate file before attempting upload
  if (file.size > MAX_FILE_SIZE) {
    return {
      success: false,
      error: `File size (${(file.size / 1024 / 1024).toFixed(2)}MB) exceeds maximum allowed size of ${MAX_FILE_SIZE / 1024 / 1024}MB.`,
    };
  }
  if (!contentType || !IMAGE_TYPES.has(contentType)) {
    return { success: false, error: `Unsupported image format for ${file.name} (${file.type || 'unknown type'}). Use JPEG, PNG, WebP, GIF, or AVIF.` };
  }

  while (attempt <= maxRetries) {
    try {
      // Keep the image bytes off the app server, and apply a timeout to both stages.
      const adminToken = typeof window !== 'undefined' ? localStorage.getItem('admin_token') : null;
      const signingController = new AbortController();
      const signingTimeout = setTimeout(() => signingController.abort(), timeout);
      let signResponse: Response;
      try {
        signResponse = await fetch('/api/admin/signed-image-upload', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
          },
          body: JSON.stringify({ path, contentType, size: file.size }),
          signal: signingController.signal,
        });
      } catch (error) {
        if (signingController.signal.aborted) throw new Error('Timed out preparing the upload. Check your connection and retry.');
        throw new Error(`Could not reach the upload service: ${error instanceof Error ? error.message : 'network error'}`);
      } finally {
        clearTimeout(signingTimeout);
      }

      const signData = await readResponse(signResponse);
      if (signResponse.status === 401 && !refreshedSession) {
        refreshedSession = true;
        const refreshedToken = await refreshAdminSession();
        if (refreshedToken) {
          continue;
        }
      }
      if (!signResponse.ok) {
        const message = responseMessage(signData, signResponse);
        if (signResponse.status >= 400 && signResponse.status < 500 && ![408, 425, 429].includes(signResponse.status)) {
          return { success: false, error: `Could not authorize ${file.name}: ${message}`, retries: attempt };
        }
        throw new Error(`Could not prepare ${file.name}: ${message}`);
      }

      const signedUrl = typeof signData.signedUrl === 'string' ? signData.signedUrl : '';
      const imageUrl = typeof signData.url === 'string' ? signData.url : '';
      const storagePath = typeof signData.path === 'string' ? signData.path : '';
      if (!signedUrl || !imageUrl || !storagePath) {
        throw new Error(`Upload service returned incomplete upload details for ${file.name}.`);
      }

      const uploadController = new AbortController();
      const uploadTimeout = setTimeout(() => uploadController.abort(), timeout);
      let uploadResponse: Response;
      try {
        uploadResponse = await fetch(signedUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
            'Cache-Control': 'max-age=3600',
            'x-upsert': 'true',
          },
          body: file,
          signal: uploadController.signal,
        });
      } catch (error) {
        if (uploadController.signal.aborted) throw new Error(`Uploading ${file.name} timed out. The file is still queued; retry Save.`);
        throw new Error(`Network error uploading ${file.name}: ${error instanceof Error ? error.message : 'check your connection or browser extensions'}`);
      } finally {
        clearTimeout(uploadTimeout);
      }

      const uploadData = await readResponse(uploadResponse);
      if (!uploadResponse.ok) {
        const message = responseMessage(uploadData, uploadResponse);
        if (uploadResponse.status >= 400 && uploadResponse.status < 500 && ![408, 425, 429].includes(uploadResponse.status)) {
          return { success: false, error: `Storage rejected ${file.name}: ${message}`, retries: attempt };
        }
        throw new Error(`Storage upload failed for ${file.name}: ${message}`);
      }

      onProgress?.(100);
      return { success: true, url: imageUrl, path: storagePath, retries: attempt };
    } catch (error: any) {
      attempt++;
      lastError = error instanceof Error ? error.message : 'Unknown upload error';

      // If we've exhausted retries, return error
      if (attempt > maxRetries) {
        return {
          success: false,
          error: lastError,
          retries: attempt - 1,
        };
      }

      // Calculate exponential backoff delay
      const delay = Math.min(retryDelay * Math.pow(2, attempt - 1), 8000) + Math.floor(Math.random() * 250);
      onProgress?.(0); // Reset progress on retry
      onRetry?.(attempt, maxRetries, delay, lastError);
      
      // Wait before retrying
      await sleep(delay);
    }
  }

  return {
    success: false,
    error: lastError || 'Upload failed after all retry attempts',
    retries: attempt - 1,
  };
}

/**
 * Upload multiple images sequentially with progress tracking
 */
export interface BatchUploadOptions {
  uploads: Array<{
    file: File;
    path: string;
    folder: string;
  }>;
  onProgress?: (current: number, total: number, fileName: string) => void;
  onImageComplete?: (index: number, result: UploadResult) => void;
  maxRetries?: number;
  retryDelay?: number;
  timeout?: number;
  onRetry?: (index: number, fileName: string, attempt: number, maxRetries: number, delayMs: number, error: string) => void;
}

export interface BatchUploadResult {
  success: boolean;
  results: UploadResult[];
  successful: number;
  failed: number;
  errors: string[];
}

export async function uploadImagesSequentially(
  options: BatchUploadOptions
): Promise<BatchUploadResult> {
  const {
    uploads,
    onProgress,
    onImageComplete,
    maxRetries = 3,
    retryDelay = 1000,
    timeout = 120000,
    onRetry,
  } = options;

  const results: UploadResult[] = [];
  const errors: string[] = [];
  let successful = 0;
  let failed = 0;

  // Upload images one at a time to avoid overwhelming the server
  for (let i = 0; i < uploads.length; i++) {
    const upload = uploads[i];
    
    onProgress?.(i + 1, uploads.length, upload.file.name);

    const result = await uploadImageWithRetry({
      file: upload.file,
      path: upload.path,
      folder: upload.folder,
      onProgress: () => {
        onProgress?.(i + 1, uploads.length, upload.file.name);
      },
      maxRetries,
      retryDelay,
      timeout,
      onRetry: (attempt, attempts, delayMs, error) => onRetry?.(i, upload.file.name, attempt, attempts, delayMs, error),
    });

    results.push(result);
    onImageComplete?.(i, result);

    if (result.success) {
      successful++;
    } else {
      failed++;
      errors.push(`${upload.file.name}: ${result.error}`);
    }

    // Small delay between uploads to avoid rate limiting
    if (i < uploads.length - 1) {
      await sleep(200); // 200ms delay between uploads
    }
  }

  onProgress?.(uploads.length, uploads.length, '');

  return {
    success: failed === 0,
    results,
    successful,
    failed,
    errors,
  };
}



