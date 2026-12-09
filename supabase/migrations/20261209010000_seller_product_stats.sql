-- Per-product sales for the seller product page.
--
-- The seller dashboard already has `seller_dashboard()`. It now also returns a
-- `products` array, one entry per product of the caller, with the money rule
-- used everywhere else: a sale counts when its order is paid or completed and
-- the item was not refunded.

create or replace function public.seller_dashboard()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
with mine as (
  select id from public.products where seller_id = auth.uid()
),
paid as (
  select oi.id,
         oi.order_id,
         oi.product_id,
         oi.product_name,
         oi.unit_price,
         oi.quantity,
         coalesce(oi.created_at, o.created_at) as created_at
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
   where oi.product_id in (select id from mine)
     and o.status in ('paid', 'completed')
     and coalesce(oi.status, '') <> 'refunded'
),
chart as (
  select created_at::date as d, sum(unit_price * quantity) as amount
    from paid
   where created_at >= current_date - 6
   group by 1
),
payouts as (
  select id, amount, account_type, account_number, status, created_at
    from public.withdrawals
   where seller_id = auth.uid()
)
select jsonb_build_object(
  'total_sales', coalesce((select sum(unit_price * quantity) from paid), 0),
  'active_products', (select count(*) from public.products where seller_id = auth.uid() and is_active),
  'recent', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', id, 'product_id', product_id, 'product_name', product_name,
             'unit_price', unit_price, 'quantity', quantity, 'created_at', created_at))
      from (select * from paid order by created_at desc limit 10) r
  ), '[]'::jsonb),
  'products', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id,
             'sales', coalesce((select sum(unit_price * quantity) from paid where product_id = p.id), 0),
             'units', coalesce((select sum(quantity) from paid where product_id = p.id), 0),
             'orders', coalesce((select count(distinct order_id) from paid where product_id = p.id), 0),
             'last_sale', (select max(created_at) from paid where product_id = p.id),
             'recent', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', id, 'unit_price', unit_price, 'quantity', quantity,
                        'created_at', created_at) order by created_at desc)
                 from (select * from paid where product_id = p.id order by created_at desc limit 5) x
             ), '[]'::jsonb)
           ))
      from public.products p
     where p.seller_id = auth.uid()
  ), '[]'::jsonb),
  'chart', coalesce((
    select jsonb_agg(jsonb_build_object('date', d, 'amount', amount) order by d)
      from chart
  ), '[]'::jsonb),
  'payouts', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', id, 'amount', amount, 'account_type', account_type,
             'account_number', account_number, 'status', status,
             'created_at', created_at) order by created_at desc)
      from payouts
  ), '[]'::jsonb),
  'withdrawn', coalesce((
    select sum(amount) from payouts where status in ('pending', 'approved')
  ), 0)
);
$$;

revoke all on function public.seller_dashboard() from public;
grant execute on function public.seller_dashboard() to authenticated;
