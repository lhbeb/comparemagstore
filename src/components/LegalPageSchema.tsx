type LegalPageSchemaProps = {
  name: string;
  description: string;
  path: string;
};

export default function LegalPageSchema({ name, description, path }: LegalPageSchemaProps) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `https://comparemag.com${path}#webpage`,
    url: `https://comparemag.com${path}`,
    name,
    description,
    isPartOf: {
      '@type': 'WebSite',
      '@id': 'https://comparemag.com/#website',
      url: 'https://comparemag.com',
      name: 'CompareMag',
    },
    publisher: {
      '@type': 'Organization',
      '@id': 'https://comparemag.com/#organization',
      name: 'CompareMag',
      url: 'https://comparemag.com',
      email: 'contact@comparemag.com',
      telephone: '+1 (843) 815-8008',
      address: {
        '@type': 'PostalAddress',
        streetAddress: '503 Island West Park',
        addressLocality: 'Bluffton',
        addressRegion: 'SC',
        postalCode: '29910',
        addressCountry: 'US',
      },
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
    />
  );
}
