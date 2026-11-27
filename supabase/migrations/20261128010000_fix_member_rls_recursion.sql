-- ============================================================================
--  Shega Deals — fix "Conversation not found" / disappearing inbox
--
--  The previous migration added this policy on conversation_members:
--
--    using (user_id = auth.uid()
--           or exists (select 1 from public.conversation_members me ...))
--
--  A row-level policy may not query the table it protects: Postgres raises
--  "infinite recursion detected in policy for relation conversation_members"
--  (42P17) for every authenticated read. Every read of `conversations` and
--  `messages` also goes through this policy, so:
--
--    * opening any chat failed        -> toast "Conversation not found"
--    * the deals inbox listed nothing -> old chats looked deleted
--
--  Nothing was deleted. This migration makes the policy non-recursive and
--  re-states the direct-chat read rules explicitly.
--
--  Safe to run more than once.
-- ============================================================================

-- 1. Members may read only their own membership rows -------------------------
--    (rosters are fetched through get_conversation_members(), a SECURITY
--    DEFINER function, so no cross-member read is needed here.)
drop policy if exists conversation_members_select on public.conversation_members;

create policy conversation_members_select on public.conversation_members
  for select to authenticated
  using (user_id = auth.uid());

-- 2. Direct chats: buyer and seller can read the conversation ----------------
do $$
begin
  if not exists (select 1 from pg_policies
                  where schemaname = 'public' and tablename = 'conversations'
                    and policyname = 'conversations_direct_select') then
    create policy conversations_direct_select on public.conversations
      for select to authenticated
      using (buyer_id = auth.uid() or seller_id = auth.uid());
  end if;

  if not exists (select 1 from pg_policies
                  where schemaname = 'public' and tablename = 'messages'
                    and policyname = 'messages_direct_select') then
    create policy messages_direct_select on public.messages
      for select to authenticated
      using (exists (
        select 1 from public.conversations c
         where c.id = messages.conversation_id
           and (c.buyer_id = auth.uid() or c.seller_id = auth.uid())
      ));
  end if;
end $$;

-- 3. Room members can still read their room + its messages -------------------
--    (unchanged, recreated so the intent is documented in one place)
drop policy if exists conversations_member_select on public.conversations;
create policy conversations_member_select on public.conversations
  for select to authenticated
  using (exists (
    select 1 from public.conversation_members m
     where m.conversation_id = conversations.id and m.user_id = auth.uid()
  ));

drop policy if exists messages_member_select on public.messages;
create policy messages_member_select on public.messages
  for select to authenticated
  using (exists (
    select 1 from public.conversation_members m
     where m.conversation_id = messages.conversation_id and m.user_id = auth.uid()
  ));

-- No write policies on conversation_members: create_group_chat() and the other
-- RPCs are SECURITY DEFINER and own every mutation.
