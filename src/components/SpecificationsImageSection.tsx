import { getSpecificationVideoSource } from '@/lib/specificationVideo';

interface SpecificationsImageSectionProps {
  images: string[];
  productTitle: string;
  videoUrl?: string | null;
}

export default function SpecificationsImageSection({ images, productTitle, videoUrl }: SpecificationsImageSectionProps) {
  const videoSource = getSpecificationVideoSource(videoUrl);
  if (!images.length && !videoSource) return null;

  return (
    <section className="container mx-auto mt-10 w-full px-4 md:hidden" aria-label="Specifications">
      <div className="w-full bg-white">
        {videoSource?.type === 'embed' && (
          <div
            className="relative w-full"
            style={{ aspectRatio: videoSource.provider === 'vimeo' ? '9 / 16' : '16 / 9' }}
          >
            <iframe
              src={videoSource.url}
              title={`${productTitle} specifications video`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              loading="lazy"
              className="absolute inset-0 h-full w-full border-0"
            />
          </div>
        )}
        {videoSource?.type === 'mp4' && (
          <video
            controls
            playsInline
            preload="metadata"
            aria-label={`${productTitle} specifications video`}
            className="block h-auto w-full bg-black object-contain"
          >
            <source src={videoSource.url} type="video/mp4" />
          </video>
        )}
        {images.map((image, index) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${image}-${index}`}
            src={image}
            alt={`${productTitle} specification ${index + 1}`}
            loading="lazy"
            decoding="async"
            className="block h-auto w-full"
          />
        ))}
      </div>
    </section>
  );
}
