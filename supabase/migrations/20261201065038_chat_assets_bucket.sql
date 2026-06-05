-- Media (images, audio) that MCP tools return during a chat reply. Too large
-- to keep inline in messages.parts, so the server uploads them here and the
-- tool card loads them through /api/data/assets/*. Private: only the server's
-- secret key can read or write; there are no storage policies for API roles.
-- Objects are stored as <conversation_id>/<uuid>.<ext> and removed with the
-- conversation.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-assets',
  'chat-assets',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm']
)
on conflict (id) do nothing;
