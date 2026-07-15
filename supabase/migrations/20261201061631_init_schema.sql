-- tidy-chat: moves browser localStorage data into Postgres.
--
-- Access model: server-only. The Next.js server reads and writes with the
-- secret key (which bypasses RLS). RLS is enabled with no policies, so the
-- publishable / anon key cannot read or write anything.

-- Chat conversations (was localStorage "tidy-chat:conversations").
create table public.conversations (
  id uuid primary key,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index conversations_updated_at_idx on public.conversations (updated_at desc);

-- Messages of a conversation, ordered by position.
create table public.messages (
  id uuid primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  position integer not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null default '',
  -- Assistant output in order: text interleaved with MCP tool calls (MessagePart[]).
  parts jsonb check (parts is null or jsonb_typeof(parts) = 'array'),
  created_at timestamptz not null default now()
);

create index messages_conversation_position_idx on public.messages (conversation_id, position);

-- MCP server configs (was localStorage "tidy-chat:mcp-servers" and
-- "tidy-chat:chat-mcp-enabled"). Values may hold tokens (headers / env).
create table public.mcp_servers (
  id uuid primary key,
  position integer not null default 0,
  name text not null,
  transport text not null check (transport in ('stdio', 'http')),
  command text,
  args text[] not null default '{}',
  env jsonb not null default '[]' check (jsonb_typeof(env) = 'array'),
  url text,
  headers jsonb not null default '[]' check (jsonb_typeof(headers) = 'array'),
  protocol text check (protocol in ('auto', 'legacy', 'modern')),
  timeout_ms integer check (timeout_ms between 1000 and 1800000),
  roots text[],
  -- Whether the chat page connects to this server and offers its tools.
  chat_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (transport = 'stdio' and command is not null)
    or (transport = 'http' and url is not null)
  )
);

-- Small key/value settings (was localStorage "tidy-chat:active").
create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.mcp_servers enable row level security;
alter table public.app_settings enable row level security;

-- Belt and braces: the API roles get no table privileges either.
revoke all on public.conversations, public.messages, public.mcp_servers, public.app_settings
  from anon, authenticated;
