import Image from 'next/image';
import Link from 'next/link';

export default function ClearanceSaleBanner() {
  return (
    <div className="bg-[#f3f4f6]">
      <div className="container mx-auto px-4 py-4">
        <section
          aria-label="CompareMag outdoor furniture seasonal clearance sale"
          className="overflow-hidden rounded-xl border-b-2 border-[#EF541B] bg-[#0D1321] text-white"
        >
        <div className="relative isolate min-h-[260px] overflow-hidden bg-[#0D1321] sm:min-h-[290px]">
          <div className="absolute inset-0 md:left-[38%]">
            <Image
              src="/clearance-sale-home.jpg"
              alt="Patio and garden outdoor furniture collection"
              fill
              priority
              unoptimized
              sizes="(max-width: 767px) calc(100vw - 2rem), 780px"
              className="clearance-sale-photo object-cover object-[68%_50%]"
            />
          </div>
          <div
            className="absolute inset-0 -z-0 bg-[linear-gradient(90deg,rgba(13,19,33,.97)_0%,rgba(13,19,33,.88)_48%,rgba(13,19,33,.35)_100%)] md:bg-[linear-gradient(90deg,#0D1321_0%,#0D1321_29%,rgba(13,19,33,.92)_43%,rgba(13,19,33,.42)_58%,rgba(13,19,33,0)_78%)]"
            aria-hidden="true"
          />

          <div className="relative z-10 flex min-h-[260px] items-center px-5 py-8 sm:min-h-[290px] sm:px-8">
            <div className="max-w-xl">
              <Link href="/" aria-label="CompareMag home" className="mb-5 inline-flex">
                <Image src="/comparemag-logo.avif" alt="CompareMag" width={160} height={40} unoptimized className="h-8 w-auto object-contain" />
              </Link>

              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#EF541B]">
                Limited-time stock clearance
              </p>
              <h2 className="mt-2 text-3xl font-extrabold leading-[1.05] sm:text-4xl">
                <span className="text-[#EF541B]">50% OFF</span>
                <span className="mt-1 block">Outdoor Furniture</span>
              </h2>
              <p className="mt-2 text-sm font-semibold text-white/85 sm:text-base">
                Stylish, durable, weather-resistant patio and garden furniture at competitive prices.
              </p>

              <Link
                href="/search"
                className="mt-5 inline-flex min-h-11 items-center rounded-md bg-[#EF541B] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#D64512] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0D1321]"
              >
                Shop clearance
              </Link>
            </div>
          </div>
        </div>

        <div className="overflow-hidden border-t border-white/15 bg-black/10 py-1.5" aria-hidden="true">
          <div className="clearance-sale-marquee whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.18em] text-white/80">
            <span>STOCK CLEARANCE&nbsp; • &nbsp;SECTIONAL SOFAS&nbsp; • &nbsp;DINING SETS&nbsp; • &nbsp;LOUNGE CHAIRS&nbsp; • &nbsp;FIRE PIT TABLES&nbsp; • &nbsp;</span>
            <span>STOCK CLEARANCE&nbsp; • &nbsp;SECTIONAL SOFAS&nbsp; • &nbsp;DINING SETS&nbsp; • &nbsp;LOUNGE CHAIRS&nbsp; • &nbsp;FIRE PIT TABLES&nbsp; • &nbsp;</span>
          </div>
        </div>
        </section>
      </div>
    </div>
  );
}
