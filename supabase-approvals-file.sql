-- The PDF the administration attaches to each request (the teacher reads it, approves it and can print it).
alter table approval_requests add column if not exists file_path text;
alter table approval_requests add column if not exists file_name text;
