-- Keep product image uploads and specification videos aligned with the app's accepted formats.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/jpg',
  'image/gif',
  'image/avif',
  'video/mp4'
]
WHERE id = 'product-images';
