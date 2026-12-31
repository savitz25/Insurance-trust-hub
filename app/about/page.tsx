import type { Metadata } from 'next';
import { BadgeCheck, Database, Scale, Shield } from 'lucide-react';
import { buildMetadata } from '@/lib/seo/metadata';
import { DISCLAIMER, SITE_NAME } from '@/lib/constants';
import { Card, CardContent } from '@/components/ui/card';

export const metadata: Metadata = buildMetadata({
  title: 'About Insurance Trust Hub — Independence & Verification',
  description:
    'InsuranceTrustHub is independent source-based insurance research in the Ask Trust Hub network. No paid placements. Research records are not current official license status.',
  path: '/about',
});

export default function AboutPage() {
  return (
    <div className="container mx-auto px-4 py-10 md:py-14 max-w-3xl">
      <h1 className="section-heading">About {SITE_NAME}</h1>
      <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
        {SITE_NAME} is an independent research directory in the Ask Trust Hub network under common
        ownership. Editorial research and listing order are separate. We help consumers research
        public license records, re-check state department and NAIC pathways, and use educational
        tools. We do not sell insurance policies, and we do not accept paid placements for ranking.
      </p>
      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        A page on this site is a research record built from attributable public sources. It is not
        current official license status, a consumer-review score, or an endorsement of an agency or
        carrier.
      </p>
      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        Full methodology (sources, verification, limits) lives on{' '}
        <a href="/methodology" className="font-semibold text-primary underline-offset-2 hover:underline">
          /methodology
        </a>
        , under{' '}
        <a
          href="https://www.asktrusthub.com/methodology"
          className="font-semibold text-primary underline-offset-2 hover:underline"
          rel="noopener noreferrer"
        >
          The Ask Trust Hub Standard
        </a>
        .
      </p>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold flex items-center gap-2">
          <Scale className="h-5 w-5 text-primary" />
          Independence statement
        </h2>
        <p className="mt-4 text-muted-foreground leading-relaxed">
          We are not affiliated with, endorsed by, or a partner of the insurance agencies, brokers,
          or carriers listed on this site. Company names, logos, and descriptive data are used for
          identification and research purposes only. Listing presence does not constitute a
          recommendation or guarantee of service quality.
        </p>
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold flex items-center gap-2">
          <BadgeCheck className="h-5 w-5 text-trust" />
          Verification methodology
        </h2>
        <div className="mt-6 grid gap-4">
          {[
            {
              step: '1',
              title: 'License cross-check',
              text: 'We attempt to match agency license numbers against state insurance department public records where available.',
            },
            {
              step: '2',
              title: 'Business identity review',
              text: 'Listings include publicly available contact information, carrier appointments, and years in business when disclosed.',
            },
            {
              step: '3',
              title: 'Source records, not consumer ratings',
              text: 'Public pages describe regulator and other attributable public sources. We do not publish consumer star ratings as license verification or as a ranking of agencies or carriers.',
            },
            {
              step: '4',
              title: 'Ongoing corrections',
              text: 'Agencies request a listing at /claim-listing with a state license number. We verify official records before any public profile. Consumers can report outdated data via the contact form.',
            },
          ].map((item) => (
            <Card key={item.step}>
              <CardContent className="pt-5 flex gap-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-sm font-bold">
                  {item.step}
                </span>
                <div>
                  <h3 className="font-semibold">{item.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{item.text}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold flex items-center gap-2">
          <Database className="h-5 w-5 text-primary" />
          Data sources
        </h2>
        <ul className="mt-4 space-y-2 text-muted-foreground leading-relaxed list-disc pl-5">
          <li>State insurance department public license databases</li>
          <li>Agency-submitted profile information and voluntary updates, checked against official records before a public profile</li>
          <li>Educational tools that label their assumptions. A calculator result is not a premium, a quote, or a carrier ranking.</li>
          <li>NAIC and state regulatory publications for destination guides</li>
        </ul>
      </section>

      <section id="disclaimer" className="mt-12 rounded-xl border bg-muted/30 p-6">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Shield className="h-5 w-5" />
          Disclaimer
        </h2>
        <p className="mt-3 text-sm text-muted-foreground leading-relaxed">{DISCLAIMER}</p>
      </section>
    </div>
  );
}