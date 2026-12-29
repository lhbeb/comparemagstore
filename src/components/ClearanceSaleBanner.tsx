import Image from 'next/image';
import Link from 'next/link';

export default function ClearanceSaleBanner() {
  return (
    <div className="bg-[#F5F2EC]">
      <div className="container mx-auto px-4 py-4">
        <section
          aria-label="CompareMag outdoor furniture seasonal clearance sale"
          className="overflow-hidden rounded-xl border-b-2 border-[#B85D3B] bg-[#16221C] text-white"
        >
        <div className="relative isolate min-h-[260px] overflow-hidden bg-[#16221C] sm:min-h-[290px]">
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
            className="absolute inset-0 -z-0 bg-[linear-gradient(90deg,rgba(22,34,28,.97)_0%,rgba(22,34,28,.88)_48%,rgba(22,34,28,.35)_100%)] md:bg-[linear-gradient(90deg,#16221C_0%,#16221C_29%,rgba(22,34,28,.92)_43%,rgba(22,34,28,.42)_58%,rgba(22,34,28,0)_78%)]"
            aria-hidden="true"
          />

          <div className="relative z-10 flex min-h-[260px] items-center px-5 py-8 sm:min-h-[290px] sm:px-8">
            <div className="max-w-xl">
              <Link href="/" aria-label="CompareMag home" className="mb-5 inline-flex">
                <Image src="/comparemaglogo.svg" alt="CompareMag" width={192} height={48} unoptimized className="h-[38px] w-auto object-contain" />
              </Link>

              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#B85D3B]">
                Limited-time stock clearance
              </p>
              <h2 className="mt-2 text-3xl font-extrabold leading-[1.05] sm:text-4xl">
                <span className="text-[#B85D3B]">50% OFF</span>
                <span className="mt-1 block">Outdoor Furniture</span>
              </h2>
              <p className="mt-2 text-sm font-semibold text-white/85 sm:text-base">
                Stylish, durable, weather-resistant patio and garden furniture at competitive prices.
              </p>

              <Link
                href="/search"
                className="mt-5 inline-flex min-h-11 items-center rounded-md bg-[#B85D3B] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#9C4A2B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#16221C]"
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
