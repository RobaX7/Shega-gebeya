-- Seed the built-in hero images as real rows, so the admin can replace,
-- delete and reorder them. Runs only when hero_slides is still empty.

insert into hero_slides (placement, image, link, label, position, is_active)
select v.placement, v.image, v.link, v.label, v.position, true
from (values
  ('mobile',  '/hero-1-shop.webp',  '/categories', 'Shop smarter, live better', 0),
  ('mobile',  '/hero-2-etb.webp',   '/search',     'Pay with ETB for international subscriptions', 1),
  ('mobile',  '/hero-3-track.webp', '/orders',     'Track your orders and get fast support', 2),
  ('desktop', '/hero-banner.jpg',   '',            'Desktop hero', 0)
) as v(placement, image, link, label, position)
where not exists (select 1 from hero_slides);
