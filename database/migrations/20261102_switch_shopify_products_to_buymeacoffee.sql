-- Takimia product checkout migration
-- Existing product checkout links already point to Buy Me a Coffee.
-- Switch products that were labeled Shopify to the existing Buy Me a Coffee flow.
UPDATE public.products
SET checkout_flow = 'buymeacoffee'
WHERE checkout_flow = 'shopify';

-- Verification
SELECT checkout_flow, COUNT(*) AS product_count
FROM public.products
GROUP BY checkout_flow
ORDER BY checkout_flow;
