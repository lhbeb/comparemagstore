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
      'CompareMag is a coffee-machine retailer focused on espresso machines, automatic bean-to-cup systems, drip brewers, pod machines, frozen-drink makers, grinders, and barista equipment. Our live catalog shows the models currently available to order.',
  },
  {
    question: 'Which coffee machine is right for me?',
    answer:
      'Choose an automatic or super-automatic machine for convenience, a semi-automatic espresso machine for hands-on control, a drip brewer for larger batches, or a pod system for speed and simplicity. Each product page lists its brewing features, capacity, grinder or milk system, dimensions, and included equipment where available.',
  },
  {
    question: 'What is included with a coffee machine?',
    answer:
      'The included accessories vary by model. Review the individual listing for items such as portafilters, baskets, carafes, milk containers, filters, cleaning supplies, and grinders. Please do not assume an accessory is included unless the product details say so.',
  },
  {
    question: 'Are CompareMag coffee machines new or pre-owned?',
    answer:
      'Condition can vary by listing. The exact condition is displayed on each product page, along with any available notes about packaging, accessories, or restoration. Contact us before ordering if you need confirmation about a specific model’s condition.',
  },
  {
    question: 'How do I order a coffee machine?',
    answer:
      'Open the machine you want, review its specifications and condition, then continue through checkout. Confirm the delivery address, final price, and payment details before submitting the order.',
  },
  {
    question: 'Where do you ship coffee machines and how long does delivery take?',
    answer:
      'Current destinations, handling times, carriers, and estimated delivery windows are listed in our Shipping Policy. Tracking is sent after an eligible order is dispatched.',
    linkHref: '/shipping-policy',
    linkLabel: 'Read our Shipping Policy',
  },
  {
    question: 'How can I track my order?',
    answer:
      'When your order ships, we send tracking information to the email address used during checkout. You can also use our Track Order page for updates.',
    linkHref: '/track',
    linkLabel: 'Track your order',
  },
  {
    question: 'What is the return policy for a coffee machine?',
    answer:
      'Eligible coffee machines may be returned within 30 calendar days of delivery. Keep the machine, packaging, accessories, and documentation in the condition required by the policy. Return eligibility, postage responsibility, refund timing, and instructions are explained in our Return & Exchange Policy.',
    linkHref: '/return-policy',
    linkLabel: 'Read our Return & Exchange Policy',
  },
  {
    question: 'Can I exchange a coffee machine?',
    answer:
      'Exchanges are accepted for eligible items when replacement inventory is available. Contact our support team within 30 days of delivery before sending anything back.',
  },
  {
    question: 'Is local pickup available for coffee machines?',
    answer:
      'Local pickup is available only for eligible products and must be confirmed by our team. Please wait for a pickup-ready confirmation before travelling to the pickup location.',
    linkHref: '/local-pickup',
    linkLabel: 'View the Local Pickup Guide',
  },
  {
    question: 'Can I change or cancel a coffee-machine order?',
    answer:
      'Contact us as soon as possible. We will try to help before fulfillment begins, but changes or cancellations cannot be guaranteed after an order has entered processing or shipped.',
  },
  {
    question: 'How can I contact CompareMag about a machine?',
    answer:
      'You can use our contact form, email contact@comparemag.com, or call +1(786) 302-5205 during published support hours.',
    linkHref: '/contact',
    linkLabel: 'Contact our team',
  },
];
