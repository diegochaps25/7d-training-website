create table if not exists assessment_inquiries (
  id text primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  first_name text not null,
  last_name text not null,
  email text not null,
  phone text,
  experience text not null,
  goals jsonb not null default '[]'::jsonb,
  weekly_hours text not null,
  consent boolean not null,
  summary_focus text not null,
  summary_structure text not null,
  summary_priorities text not null,
  suggested_route text not null,
  route text not null default 'pending',
  coach_note text not null default ''
);

create index if not exists assessment_inquiries_created_at_idx
  on assessment_inquiries (created_at desc);

create index if not exists assessment_inquiries_route_idx
  on assessment_inquiries (route);

create index if not exists assessment_inquiries_email_idx
  on assessment_inquiries (email);
