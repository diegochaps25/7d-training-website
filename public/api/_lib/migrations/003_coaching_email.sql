create table if not exists assessment_emails (
  inquiry_id text not null references assessment_inquiries(id) on delete cascade,
  route text not null check (route in ('short_assessment', 'project_podium')),
  started_at timestamptz not null default now(),
  sent_at timestamptz,
  message_id text,
  primary key (inquiry_id, route)
);
alter table assessment_emails enable row level security;
