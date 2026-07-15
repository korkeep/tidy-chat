# tidy-chat

Gemini 기반 채팅 웹 앱입니다. MCP(Model Context Protocol) Inspector가 내장되어 있어 MCP 서버를 연결하고 도구·리소스·프롬프트를 직접 실행해 볼 수 있습니다. 채팅에서는 연결한 서버의 도구를 Gemini가 호출해 답변합니다.

> 개인 학습용 토이 프로젝트입니다. MCP API는 서버에서 임의의 명령을 실행하므로 **공개 배포 환경에서는 켜지 마세요.** 자세한 내용은 [보안](#보안)을 참고하세요.

## 주요 기능

### 채팅 (`/`)

- Gemini 응답을 실시간 스트리밍하고 Markdown(GFM)으로 렌더링합니다.
- 대화를 여러 개 만들 수 있고, 사이드바에서 이름을 바꾸거나 삭제할 수 있습니다. 대화 기록과 MCP 서버 설정은 Supabase(Postgres)에 저장됩니다. 이전 버전이 브라우저 localStorage에 남긴 데이터는 처음 접속할 때 자동으로 옮겨집니다.
- 일시적인 오류(과부하·분당 한도)는 자동으로 재시도하고, 대체 모델을 설정하면 그 모델로 넘어갑니다. 한도가 소진되면 언제 다시 시도할 수 있는지 안내합니다.
- 라이트/다크 테마를 지원합니다.

### 채팅에서 MCP 도구 사용

- 입력창 왼쪽의 🔧 버튼에서 Inspector에 등록한 MCP 서버를 켜고 끕니다. 켜 둔 서버는 다음에 페이지를 열 때 자동으로 다시 연결됩니다.
- Gemini가 필요하다고 판단하면 도구를 호출합니다. 서로 독립적인 호출은 병렬로 실행되고, 도구 결과를 바탕으로 최종 답변을 작성합니다.
- 도구 호출은 응답 안에 **카드**로 표시됩니다. 카드에는 서버/도구 이름, 실행 상태, 소요 시간, 매개변수가 나오고, 펼치면 응답 결과를 볼 수 있습니다.
- 도구 실행 중 서버가 사용자 입력(elicitation)이나 모델 호출(sampling)을 요청하면 확인 대화상자가 뜹니다.

### MCP Inspector (`/inspector`)

- STDIO(로컬 프로세스)와 Streamable HTTP 서버를 지원합니다.
- 프로토콜 버전을 서버마다 협상합니다. `auto`는 2026-07-28 `server/discover`를 먼저 시도하고, 안 되면 2025 `initialize`로 넘어갑니다.
- Tools / Resources / Prompts를 실행합니다. 입력 스키마로 폼이 자동 생성되고, 인자 자동완성과 리소스 구독을 지원합니다.
- 알림(로그·진행률·목록 변경), 요청 히스토리, 서버 정보 탭을 제공합니다.
- 서버 설정을 Claude Desktop·Cursor·VS Code와 같은 `mcpServers` JSON 형식으로 가져오거나 내보낼 수 있습니다.
- 설정값에 `${VAR}` / `${VAR:-default}`를 쓰면 Next.js 서버의 환경 변수(`.env.local`)로 치환됩니다. 그래서 토큰을 브라우저에 저장하지 않아도 됩니다.

## 기술 스택

- **프레임워크:** Next.js 16 (App Router, Cache Components), React 19, TypeScript 5
- **UI:** Tailwind CSS 4, shadcn/ui (`base-nova`, Base UI), lucide-react, next-themes
- **AI:** `@google/genai` (Gemini 함수 호출)
- **DB:** Supabase Postgres (`@supabase/supabase-js`, 서버에서만 접근)
- **MCP:** `@modelcontextprotocol/client` v2

## 시작하기

Node.js 20.9 이상과 pnpm이 필요합니다. 이 프로젝트는 **pnpm만** 사용합니다.

```bash
pnpm install
```

프로젝트 루트에 `.env.local`을 만들고 Gemini API 키를 넣습니다. 키는 [Google AI Studio](https://aistudio.google.com/apikey)에서 발급받을 수 있습니다.

```bash
GEMINI_API_KEY=your-api-key
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
```

Supabase 테이블은 [`supabase/migrations`](supabase/migrations)의 SQL로 만듭니다. Supabase 대시보드의 SQL Editor에서 실행하거나, 프로젝트에 설정된 Supabase MCP(`.mcp.json`)로 적용하세요.

개발 서버를 실행하고 http://localhost:3000 을 엽니다.

```bash
pnpm dev
```

### 환경 변수

| 변수 | 필수 | 설명 |
|---|---|---|
| `GEMINI_API_KEY` | ✅ | Gemini API 키 |
| `GEMINI_MODEL` | | 사용할 모델. 기본값 `gemini-2.5-flash` |
| `GEMINI_FALLBACK_MODEL` | | 기본 모델이 과부하이거나 한도에 걸렸을 때 쓸 모델 |
| `MCP_INSPECTOR_ENABLED` | | `true`면 프로덕션 빌드에서도 MCP API를 켭니다. 개발 모드에서는 항상 켜져 있습니다 |
| `GOOGLE_GEMINI_BASE_URL` | | Gemini API 주소를 바꿉니다. 로컬 모의 서버로 도구 호출 흐름을 테스트할 때 씁니다 |
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Supabase 프로젝트 URL |
| `SUPABASE_SECRET_KEY` | ✅ | Supabase secret key(`sb_secret_…`). RLS를 우회하므로 서버에서만 쓰고 절대 공개하지 마세요 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | | 지금은 쓰지 않습니다. 테이블에 RLS 정책이 없어 이 키로는 아무것도 읽을 수 없습니다 |

이 밖에 MCP 서버 설정의 `${VAR}`가 참조하는 변수도 `.env.local`에 넣으면 됩니다.

## MCP 서버 연결해 보기

1. http://localhost:3000/inspector 에서 **샘플 서버 추가**를 누르거나, 서버를 직접 추가합니다. 샘플로는 `@modelcontextprotocol/server-everything`, `server-filesystem` 등이 들어 있습니다.
2. **연결**을 눌러 도구·리소스·프롬프트 목록을 확인하고 직접 실행해 봅니다.
3. 채팅 화면으로 돌아와 🔧 버튼에서 서버를 켜고 질문합니다.
   예: "도구를 사용해서 1234와 5678을 더하고, hello MCP를 echo 해줘"

`mcpServers` 형식 예시는 다음과 같습니다. 가져오기 대화상자에 붙여 넣으면 됩니다.

```json
{
  "mcpServers": {
    "everything": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-everything"]
    },
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": { "Authorization": "Bearer ${GITHUB_TOKEN}" }
    }
  }
}
```

HTTP 서버의 OAuth는 지원하지 않습니다. 대신 `Authorization` 헤더를 직접 지정하세요.

## 동작 구조

```
브라우저                                Next.js 서버
───────────────────────────────         ─────────────────────────────────────
Inspector / 채팅 UI
  ├─ POST /api/mcp/connect ───────────▶ session-manager: MCP 세션 생성
  │                                       (STDIO 자식 프로세스 / HTTP)
  ├─ GET  /api/mcp/events  ◀─── SSE ──── 로그·진행률·목록 변경·서버 요청
  ├─ POST /api/mcp/{call,respond,disconnect}
  │
  └─ POST /api/chat ──────────────────▶ Gemini 함수 호출 루프
       { messages, mcpServers }           ├─ MCP 도구 → 함수 선언 (<서버>__<도구>)
     ◀── NDJSON 스트림 ─────────────────  ├─ 함수 호출 → MCP tools/call
       text / tool_call /                 └─ 결과를 다시 모델에 전달 (최대 8라운드)
       tool_result / error
```

- MCP 세션은 Next.js 서버 메모리에 있습니다. 브라우저는 세션 ID만 가지고, 페이지를 닫으면 세션이 정리됩니다. 30분 동안 쓰지 않은 세션도 자동으로 닫힙니다.
- 채팅과 Inspector는 각자 따로 세션을 엽니다.
- 다음 질문을 보낼 때 이전 도구 호출은 다시 보내지 않고, 답변 텍스트만 대화 기록으로 보냅니다.

## 보안

`/api/mcp/*`와, MCP 세션을 함께 보내는 `/api/chat` 요청은 서버에서 **임의의 명령을 실행하거나 외부로 요청을 보낼 수 있습니다.** 그래서 다음과 같이 제한합니다.

- `NODE_ENV !== "production"`이거나 `MCP_INSPECTOR_ENABLED=true`일 때만 동작합니다.
- 다른 출처(cross-origin)의 요청과 JSON이 아닌 요청은 거부합니다.
- 도구 결과는 신뢰할 수 없는 데이터로 취급하도록 모델에 지시합니다.
- 도구는 실행 전에 따로 승인받지 않습니다. 파일 쓰기처럼 되돌리기 어려운 도구가 있는 서버를 켤 때는 주의하세요.

데이터 저장소(`/api/data/*`)에는 로그인이 없습니다. 앱에 접속할 수 있는 사람은 모두 같은 대화 기록을 보고 고칠 수 있습니다. Supabase에는 서버만 secret key로 접근하고, 브라우저에 노출되는 publishable key로는 아무것도 읽을 수 없습니다(RLS 켜짐, 정책 없음). MCP 서버 설정은 토큰이 들어 있을 수 있어 MCP API가 켜져 있을 때만 내려줍니다.

공개된 곳에 배포한다면 `MCP_INSPECTOR_ENABLED`를 설정하지 마세요. 그러면 채팅 기능만 동작합니다.

## 스크립트

| 명령 | 설명 |
|---|---|
| `pnpm dev` | 개발 서버 (Turbopack, http://localhost:3000) |
| `pnpm build` | 프로덕션 빌드 |
| `pnpm start` | 프로덕션 서버 실행 |
| `pnpm lint` | ESLint 검사 |

## 프로젝트 구조

```
app/
  page.tsx               채팅 페이지
  inspector/page.tsx     MCP Inspector 페이지
  api/chat/route.ts      Gemini 스트리밍 + 도구 호출 루프
  api/mcp/*              MCP 세션 API (connect, call, respond, disconnect, events)
  api/data/*             Supabase 저장소 API (대화, 메시지, MCP 서버 설정, localStorage 가져오기)
components/
  chat/                  채팅 UI (사이드바, 마크다운, 도구 카드, 도구 메뉴)
  inspector/             Inspector UI (패널, 폼, 알림, 서버 요청 대화상자)
  ui/                    shadcn/ui 컴포넌트
hooks/                   대화 저장, 채팅용 MCP 연결
lib/
  chat.ts                메시지 타입과 스트림 이벤트
  data-api.ts            /api/data/* 호출 (브라우저)
  local-import.ts        이전 localStorage 데이터를 한 번 옮기기
  db/                    Supabase 쿼리와 요청 검증 (서버)
  supabase/              서버 전용 Supabase 클라이언트와 DB 타입
supabase/migrations/     DB 스키마
  gemini-error.ts        Gemini 오류 분류와 안내 문구
  mcp/                   세션 관리, 채팅 도구 연동, 설정 가져오기/내보내기, API 가드
```

개발 규칙은 [AGENTS.md](AGENTS.md)에 정리되어 있습니다.
