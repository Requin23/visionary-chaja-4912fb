-- Données des nouvelles fonctions de mbifê. À appliquer une fois dans SQL Editor.
alter table public.profiles
  add column if not exists photo_urls text[] not null default '{}',
  add column if not exists personality_answers jsonb not null default '{}',
  add column if not exists voice_intro_data text;

alter table public.profiles
  add column if not exists has_voice_intro boolean
  generated always as (voice_intro_data is not null) stored;

alter table public.matches
  add column if not exists read_a_at timestamptz,
  add column if not exists read_b_at timestamptz,
  add column if not exists typing_a_at timestamptz,
  add column if not exists typing_b_at timestamptz,
  add column if not exists reactions_a jsonb not null default '{}',
  add column if not exists reactions_b jsonb not null default '{}';

alter table public.annonces
  add column if not exists event_details jsonb;
