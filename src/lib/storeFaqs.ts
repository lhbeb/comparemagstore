export interface StoreFaq {
  question: string;
  answer: string;
  linkHref?: string;
  linkLabel?: string;
}

export const STORE_FAQS: readonly StoreFaq[] = [
  {
    question: 'What does CompareMag specialize in?',
    answer:
      'CompareMag is an outdoor furniture brand specializing in premium patio and garden furniture, including sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories. Our catalog focuses on stylish, durable, and weather-resistant designs built for comfort and everyday outdoor living.',
  },
  {
    question: 'What materials are used in CompareMag outdoor furniture?',
    answer:
      'Materials vary by collection and are listed on each product page. Depending on the piece, you may find weather-resistant wicker or rattan, powder-coated aluminum or steel frames, sustainably sourced woods such as acacia or teak, and outdoor-rated cushions designed to resist moisture and fading.',
  },
  {
    question: 'What is included with my furniture set or piece?',
    answer:
      'Included items vary by listing. Review the individual product page for details on seating count, cushions, accent pillows, tables, hardware, protective covers, or fire-pit accessories. Please do not assume an accessory is included unless specified in the product details.',
  },
  {
    question: 'Is CompareMag furniture weather-resistant?',
    answer:
      'Our collections are designed for outdoor patio and garden environments with durable, weather-resistant finishes and materials. To extend product life through harsh winters, heavy rain, or intense sun, we recommend storing cushions indoors and using fitted protective covers when furniture is not in use.',
  },
  {
    question: 'How do I order outdoor furniture from CompareMag?',
    answer:
      'Open the piece or set you want, review its dimensions, materials, and finish details, then continue through checkout. Confirm your delivery address, final price, and payment details before submitting your order.',
  },
  {
    question: 'Where do you ship and how long does delivery take?',
    answer:
      'Current destinations, handling times, carriers, and estimated delivery windows are listed in our Shipping Policy. Tracking details are sent by email once your order is dispatched.',
    linkHref: '/shipping-policy',
    linkLabel: 'Read our Shipping Policy',
  },
  {
    question: 'How can I track my order?',
    answer:
      'When your order ships, we send tracking information to the email address used during checkout. You can also check updates on our Track Order page.',
    linkHref: '/track',
    linkLabel: 'Track your order',
  },
  {
    question: 'What is the return policy?',
    answer:
      'Eligible items may be returned within 30 calendar days of delivery. Keep the furniture, packaging, cushions, hardware, and documentation in the condition required by the policy. Full return eligibility, refund timing, and instructions are explained in our Return & Exchange Policy.',
    linkHref: '/return-policy',
    linkLabel: 'Read our Return & Exchange Policy',
  },
  {
    question: 'Can I exchange an item for a different style or finish?',
    answer:
      'Exchanges are accepted for eligible items when replacement inventory is available. Contact our support team within 30 days of delivery before sending anything back.',
  },
  {
    question: 'Is local pickup available?',
    answer:
      'Local pickup is available only for eligible products and must be confirmed by our team. Please wait for a pickup-ready confirmation before travelling to the pickup location.',
    linkHref: '/local-pickup',
    linkLabel: 'View the Local Pickup Guide',
  },
  {
    question: 'Can I change or cancel an order?',
    answer:
      'Contact us as soon as possible. We will try to help before fulfillment begins, but changes or cancellations cannot be guaranteed after an order has entered processing or shipped.',
  },
  {
    question: 'How can I contact CompareMag?',
    answer:
      'You can use our contact form, email contact@comparemag.com, or call +1 (843) 815-8008 during published support hours.',
    linkHref: '/contact',
    linkLabel: 'Contact our team',
  },
];
