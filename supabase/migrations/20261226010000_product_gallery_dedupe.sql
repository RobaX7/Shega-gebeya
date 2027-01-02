-- ============================================================================
-- One photo must appear once.
--
-- Uploads store the same picture twice on purpose: a 1024 master in
-- `images[0]` for the product page and a 512 copy in `thumbnail` for cards.
-- The product page built its gallery as `images + thumbnail`, so the same
-- photo showed up twice when swiping.
--
-- The reader now de-duplicates by photo (see src/lib/productImages.ts). This
-- migration cleans the rows that also hold a real repeat: a key stored twice
-- in `images`, and a thumbnail key that is also inside `images`.
-- Idempotent.
-- ============================================================================

update public.products p
   set images = (
         select coalesce(array_agg(k order by ord), '{}')
           from (
             select k, min(ord) as ord
               from unnest(p.images) with ordinality as t(k, ord)
              where k is not null and k <> ''
              group by k
           ) d
       )
 where images is not null
   and cardinality(images) > 1
   and cardinality(images) <> (
         select count(distinct k) from unnest(p.images) as k where k is not null and k <> ''
       );

-- A thumbnail that is also listed in the gallery is one photo, not two.
update public.products p
   set images = array_remove(p.images, p.thumbnail)
 where p.thumbnail is not null
   and p.images is not null
   and p.thumbnail = any(p.images)
   and cardinality(p.images) > 1;

-- Left with the same single photo in both columns: keep it as the master list
-- only, so the gallery has one entry and cards still fall back to thumbnail.
update public.products p
   set images = '{}'
 where p.thumbnail is not null
   and p.images is not null
   and cardinality(p.images) = 1
   and p.images[1] = p.thumbnail;
