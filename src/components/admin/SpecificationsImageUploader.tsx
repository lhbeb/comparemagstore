"use client";

import { useImperativeHandle, useRef, useState, forwardRef } from 'react';
import Image from 'next/image';
import { ArrowDown, ArrowUp, ImagePlus, Trash2, Upload, Video } from 'lucide-react';
import { uploadImageWithRetry } from '@/utils/robustUpload';
import { getSpecificationVideoSource } from '@/lib/specificationVideo';
import { supabase } from '@/lib/supabase/client';

interface PendingImage {
  id: string;
  file: File;
  preview: string;
}

const SPECIFICATION_IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
const MAX_SPECIFICATION_VIDEO_SIZE = 25 * 1024 * 1024;

export interface SpecificationsImageUploaderRef {
  uploadPendingImages: () => Promise<string[]>;
}

interface SpecificationsImageUploaderProps {
  productSlug: string;
  images: string[];
  onChange: (images: string[]) => void;
  videoUrl: string;
  onVideoUrlChange: (videoUrl: string) => void;
}

const SpecificationsImageUploader = forwardRef<SpecificationsImageUploaderRef, SpecificationsImageUploaderProps>(
  function SpecificationsImageUploader({ productSlug, images, onChange, videoUrl, onVideoUrlChange }, ref) {
    const inputRef = useRef<HTMLInputElement>(null);
    const videoInputRef = useRef<HTMLInputElement>(null);
    const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
    const [uploading, setUploading] = useState(false);
    const [uploadingVideo, setUploadingVideo] = useState(false);
    const [videoUploadError, setVideoUploadError] = useState('');

    const uploadVideo = async (file?: File) => {
      if (!file) return;
      if (file.type !== 'video/mp4') {
        setVideoUploadError('Choose an MP4 video.');
        return;
      }
      if (file.size > MAX_SPECIFICATION_VIDEO_SIZE) {
        setVideoUploadError('MP4 must be 25 MB or smaller.');
        return;
      }
      if (!productSlug) {
        setVideoUploadError('Enter a product URL before uploading the video.');
        return;
      }

      setUploadingVideo(true);
      setVideoUploadError('');
      try {
        const response = await fetch('/api/admin/specification-video-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productSlug }),
        });
        const upload = await response.json();
        if (!response.ok) throw new Error(upload.error || 'Could not prepare the video upload.');

        const { error } = await supabase.storage
          .from('product-images')
          .uploadToSignedUrl(upload.path, upload.token, file, { contentType: 'video/mp4' });
        if (error) throw error;

        onVideoUrlChange(upload.url);
      } catch (error) {
        setVideoUploadError(error instanceof Error ? error.message : 'Video upload failed. Please try again.');
      } finally {
        setUploadingVideo(false);
        if (videoInputRef.current) videoInputRef.current.value = '';
      }
    };

    useImperativeHandle(ref, () => ({
      uploadPendingImages: async () => {
        if (!pendingImages.length) return images;
        if (!productSlug) throw new Error('Save a product URL before uploading specification images.');

        setUploading(true);
        try {
          const uploaded: string[] = [];
          for (const image of pendingImages) {
            const extension = SPECIFICATION_IMAGE_EXTENSIONS[image.file.type]
              || image.file.name.split('.').pop()?.toLowerCase()
              || 'jpg';
            const path = `${productSlug}/specifications/${image.id}.${extension}`;
            const result = await uploadImageWithRetry({ file: image.file, path, folder: `${productSlug}/specifications` });
            if (!result.success || !result.url) {
              throw new Error(result.error || `Could not upload ${image.file.name}.`);
            }
            uploaded.push(result.url);
          }

          pendingImages.forEach((image) => URL.revokeObjectURL(image.preview));
          setPendingImages([]);
          const allImages = [...images, ...uploaded];
          onChange(allImages);
          return allImages;
        } finally {
          setUploading(false);
        }
      },
    }), [images, onChange, pendingImages, productSlug]);

    const addFiles = (files: FileList | null) => {
      if (!files) return;
      const accepted = Array.from(files).filter((file) => file.type in SPECIFICATION_IMAGE_EXTENSIONS);
      setPendingImages((current) => [
        ...current,
        ...accepted.map((file) => ({
          id: crypto.randomUUID(),
          file,
          preview: URL.createObjectURL(file),
        })),
      ]);
      if (inputRef.current) inputRef.current.value = '';
    };

    const moveImage = (index: number, offset: -1 | 1) => {
      const destination = index + offset;
      if (destination < 0 || destination >= images.length) return;
      const next = [...images];
      [next[index], next[destination]] = [next[destination], next[index]];
      onChange(next);
    };

    const removeImage = (index: number) => onChange(images.filter((_, imageIndex) => imageIndex !== index));
    const removePending = (id: string) => setPendingImages((current) => {
      const removed = current.find((image) => image.id === id);
      if (removed) URL.revokeObjectURL(removed.preview);
      return current.filter((image) => image.id !== id);
    });

    return (
      <div className="space-y-4">
        <div>
          <label htmlFor="specification-video-url" className="mb-1.5 flex items-center gap-2 text-sm font-medium text-gray-700">
            <Video className="h-4 w-4" /> Video (optional)
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="specification-video-url"
              type="url"
              inputMode="url"
              value={videoUrl}
              onChange={(event) => onVideoUrlChange(event.target.value)}
              placeholder="Paste a YouTube or Vimeo URL"
              className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-[#163780] focus:outline-none focus:ring-2 focus:ring-[#163780]/15"
            />
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              disabled={uploadingVideo}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#163780]/20 px-3 py-2 text-sm font-medium text-[#163780] hover:bg-[#163780]/5 disabled:cursor-wait disabled:opacity-60"
            >
              <Upload className="h-4 w-4" /> {uploadingVideo ? 'Uploading…' : 'Upload MP4'}
            </button>
            <input
              ref={videoInputRef}
              type="file"
              accept="video/mp4,.mp4"
              className="hidden"
              onChange={(event) => void uploadVideo(event.target.files?.[0])}
            />
          </div>
          <p className="mt-1 text-xs text-gray-500">Upload a short MP4 (up to 25 MB), or paste a YouTube/Vimeo link. The video appears before the specification images.</p>
          {videoUrl.trim() && (
            <p className={`mt-1.5 text-xs ${getSpecificationVideoSource(videoUrl) ? 'text-green-700' : 'text-red-600'}`}>
              {getSpecificationVideoSource(videoUrl) ? 'Video is ready to display before the images.' : 'Enter a valid YouTube/Vimeo URL or upload an MP4.'}
            </p>
          )}
          {videoUploadError && <p role="alert" className="mt-1.5 text-xs text-red-600">{videoUploadError}</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-600">Add factory feature images, including animated GIFs. They appear stacked beneath the product description.</p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded-lg border border-[#163780]/20 px-3 py-2 text-sm font-medium text-[#163780] hover:bg-[#163780]/5 disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" /> Add images
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            className="hidden"
            onChange={(event) => addFiles(event.target.files)}
          />
        </div>

        {(images.length > 0 || pendingImages.length > 0) && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {images.map((image, index) => (
              <div key={`${image}-${index}`} className="relative overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                <div className="relative aspect-square">
                  <Image src={image} alt={`Specification image ${index + 1}`} fill sizes="200px" className="object-contain" />
                </div>
                <div className="flex items-center justify-between border-t border-gray-200 bg-white px-2 py-1.5">
                  <span className="text-xs text-gray-500">{index + 1}</span>
                  <div className="flex items-center gap-1">
                    <button type="button" title="Move up" aria-label={`Move image ${index + 1} up`} disabled={index === 0} onClick={() => moveImage(index, -1)} className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button type="button" title="Move down" aria-label={`Move image ${index + 1} down`} disabled={index === images.length - 1} onClick={() => moveImage(index, 1)} className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button type="button" title="Remove image" aria-label={`Remove image ${index + 1}`} onClick={() => removeImage(index)} className="rounded p-1 text-red-600 hover:bg-red-50">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {pendingImages.map((image, index) => (
              <div key={image.id} className="relative overflow-hidden rounded-lg border border-dashed border-[#163780]/40 bg-gray-50">
                <div className="relative aspect-square">
                  <Image src={image.preview} alt={`New specification image ${index + 1}`} fill unoptimized sizes="200px" className="object-contain" />
                </div>
                <div className="flex items-center justify-between border-t border-gray-200 bg-white px-2 py-1.5">
                  <span className="text-xs text-gray-500">New</span>
                  <button type="button" title="Remove image" aria-label="Remove new image" onClick={() => removePending(image.id)} className="rounded p-1 text-red-600 hover:bg-red-50">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {uploading && <p className="text-sm text-[#163780]">Uploading specification images...</p>}
      </div>
    );
  },
);

export default SpecificationsImageUploader;
