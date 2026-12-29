import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

export default function ParallaxHero() {
  return (
    <section
      aria-labelledby="parallax-hero-title"
      className="relative w-full min-h-[460px] sm:min-h-[540px] lg:min-h-[620px] xl:min-h-[680px] bg-[#16221C] flex items-center"
      style={{ clipPath: 'inset(0)' }}
    >
      {/* Pure CSS GPU-composited parallax (no JS scroll listener = zero jitter/lag) */}
      <div
        className="pointer-events-none fixed inset-0 z-0 motion-reduce:absolute motion-reduce:inset-0"
        aria-hidden="true"
      >
        <img
          src="/hero-outdoor.avif"
          alt="CompareMag outdoor patio furniture collection"
          className="block !h-full w-full object-cover object-center"
          fetchPriority="high"
        />
      </div>

      <div
        className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-[#16221C]/50 via-[#16221C]/20 to-transparent"
        aria-hidden="true"
      />

      <div className="relative z-10 w-full px-6 sm:px-10 lg:px-16 xl:px-20 py-16">
        <div className="max-w-xl text-white">
          <h1
            id="parallax-hero-title"
            className="text-4xl sm:text-5xl lg:text-[3.75rem] font-bold leading-[1.06] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.28)]"
          >
            Outdoor Furniture,
            <br />
            Thoughtfully Made.
          </h1>
          <p className="mt-5 max-w-sm text-sm sm:text-base lg:text-[17px] leading-relaxed text-white/95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.3)]">
            Discover deep seating and dining collections crafted with durable, weather-resistant frames and Sunbrella® outdoor fabrics.
          </p>
          <div className="mt-7">
            <Link
              href="/search"
              className="group inline-flex items-center gap-5 rounded-full bg-white px-6 py-3 text-sm font-medium text-[#1F3A2E] shadow-sm transition-all hover:bg-[#F5F2EC]"
            >
              <span>Explore Collection</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
