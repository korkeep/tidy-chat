-- The secret key acts as `service_role`. This project does not grant API
-- roles on new tables by default, so give the server role what it needs.
-- `anon` / `authenticated` (publishable key) stay without any privileges.
grant select, insert, update, delete
  on public.conversations, public.messages, public.mcp_servers, public.app_settings
  to service_role;
