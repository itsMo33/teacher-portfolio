-- Requests the administration sends to a teacher, which the teacher approves and sends back:
-- «تكليف الاختبارات» and «إقرار إنهاء المنهج».
create table if not exists approval_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('exam_assignment', 'curriculum_ack')),
  teacher_id uuid not null references users(id) on delete cascade,
  title text not null,
  subject text,
  details text,
  due_date date,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'approved')),
  approved_at timestamptz,
  -- the administrators who have already opened the approval (each one is told once)
  seen_by uuid[] not null default '{}'
);
create index if not exists approval_requests_teacher_idx on approval_requests (teacher_id, status);
create index if not exists approval_requests_status_idx on approval_requests (status, approved_at);
alter table approval_requests enable row level security;
