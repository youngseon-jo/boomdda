-- This project does not auto-grant new tables to Data API roles.
-- Server-only code (secret key: tests' cleanup, webhooks, purge job) needs table access; it bypasses RLS by design.
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
