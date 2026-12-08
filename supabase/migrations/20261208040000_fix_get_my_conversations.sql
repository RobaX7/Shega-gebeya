-- ============================================================================
-- Shega Deals — repair the missing/broken get_my_conversations() RPC
-- ============================================================================

create or replace function public.get_my_conversations()
returns table (conversation_id uuid, unread_count integer)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return;
  end if;

  return query
    select c.id,
           case when c.buyer_id = v_uid
                then coalesce(c.seller_unread, 0)
                else coalesce(c.buyer_unread, 0)
           end::integer
      from public.conversations c
     where (c.kind is null or c.kind = 'direct')
       and (c.buyer_id = v_uid or c.seller_id = v_uid);

  return query
    select m.conversation_id,
           coalesce(m.unread_count, 0)::integer
      from public.conversation_members m
     where m.user_id = v_uid;
end;
$$;

grant execute on function public.get_my_conversations() to authenticated;
