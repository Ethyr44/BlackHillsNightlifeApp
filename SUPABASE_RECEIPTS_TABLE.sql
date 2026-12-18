-- ============================================================================
-- BLACK HILLS NIGHTLIFE RECEIPT HUB — SUPABASE SCHEMA & ATOMIC REDEMPTION RPC
-- Run this script once in the Supabase SQL Editor for your BHNL project.
-- ============================================================================

create table if not exists public.reward_receipts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  venue_id uuid null,
  venue_name text not null,
  venue_address text not null default '',
  bill_total_usd numeric(10, 2) not null check (bill_total_usd >= 0),
  points_awarded integer not null check (points_awarded >= 0),
  status text not null default 'active' check (status in ('active', 'redeemed', 'void')),
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  redeemed_by uuid null references auth.users(id) on delete set null,
  redeemed_username text null,
  redeemed_at timestamptz null
);

create index if not exists idx_reward_receipts_code on public.reward_receipts (upper(code));
create index if not exists idx_reward_receipts_created_at on public.reward_receipts (created_at desc);
create index if not exists idx_reward_receipts_venue_name on public.reward_receipts (venue_name);

alter table public.reward_receipts enable row level security;

-- Admin & Venue accounts can view, issue, and void receipts
drop policy if exists "Admins and Venues can manage reward_receipts" on public.reward_receipts;
create policy "Admins and Venues can manage reward_receipts"
  on public.reward_receipts
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.account_type in ('Admin', 'Venue')
    )
    or redeemed_by = auth.uid()
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.account_type in ('Admin', 'Venue')
    )
  );

-- Authenticated members can verify & claim an active single-use receipt
drop policy if exists "Authenticated members can read reward_receipts by code" on public.reward_receipts;
create policy "Authenticated members can read reward_receipts by code"
  on public.reward_receipts
  for select
  to authenticated
  using (true);

drop policy if exists "Authenticated members can claim active receipt once" on public.reward_receipts;
create policy "Authenticated members can claim active receipt once"
  on public.reward_receipts
  for update
  to authenticated
  using (status = 'active' and redeemed_by is null)
  with check (status = 'redeemed' and redeemed_by = auth.uid());

-- Atomic single-use redemption RPC (prevents race conditions / double scans)
create or replace function public.redeem_reward_receipt(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_receipt record;
  v_clean_code text := upper(trim(coalesce(p_code, '')));
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'unauthenticated');
  end if;

  select id, username, account_type
    into v_profile
  from public.profiles
  where id = v_uid;

  if not found or v_profile.account_type in ('Temp/Guest', 'Temp_Crawl') then
    return jsonb_build_object('ok', false, 'error', 'invalid_account');
  end if;

  -- Lock the receipt row exclusively to guarantee single-use redemption
  select *
    into v_receipt
  from public.reward_receipts
  where upper(code) = v_clean_code
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_receipt.status = 'void' then
    return jsonb_build_object('ok', false, 'error', 'void');
  end if;

  if v_receipt.status <> 'active' or v_receipt.redeemed_by is not null then
    return jsonb_build_object('ok', false, 'error', 'already_redeemed');
  end if;

  update public.reward_receipts
  set status = 'redeemed',
      redeemed_by = v_uid,
      redeemed_username = coalesce(v_profile.username, 'Member'),
      redeemed_at = now()
  where id = v_receipt.id
  returning * into v_receipt;

  return jsonb_build_object(
    'ok', true,
    'receipt', to_jsonb(v_receipt)
  );
end;
$$;

grant execute on function public.redeem_reward_receipt(text) to authenticated;

-- Enable Supabase Realtime on reward_receipts so POS terminals update instantly when scanned
do $$
begin
  alter publication supabase_realtime add table public.reward_receipts;
exception
  when duplicate_object then null;
end $$;
