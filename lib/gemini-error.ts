export type GeminiErrorKind =
  /** 500/503: temporary server-side trouble; a quick retry often works. */
  | "overloaded"
  /** 429 with a short wait (per-minute limits). */
  | "rate-limited"
  /** 429 from a daily quota, or any 429 asking for a long wait. */
  | "quota-exhausted"
  | "other";

export type GeminiErrorInfo = {
  kind: GeminiErrorKind;
  /** Wait suggested by Google's RetryInfo, when present. */
  retryAfterSeconds?: number;
};

/** A 429 asking to wait longer than this is treated as an exhausted quota. */
const LONG_WAIT_SECONDS = 60;

/**
 * Classifies a Gemini API error from its HTTP status and message. The SDK puts the
 * raw (often JSON-in-JSON, escaped) error body in the message, so fields are
 * matched with patterns that tolerate escaped quotes.
 */
export function classifyGeminiError(
  status: number | undefined,
  message: string,
): GeminiErrorInfo {
  if (status === 500 || status === 503) return { kind: "overloaded" };
  if (status !== 429) return { kind: "other" };

  const delay = /retryDelay\\*"\s*:\s*\\*"(\d+(?:\.\d+)?)s/.exec(message);
  const retryAfterSeconds = delay ? Math.ceil(Number(delay[1])) : undefined;
  const isDaily = /PerDay/i.test(message);

  if (isDaily || (retryAfterSeconds ?? 0) > LONG_WAIT_SECONDS) {
    return { kind: "quota-exhausted", retryAfterSeconds };
  }
  return { kind: "rate-limited", retryAfterSeconds };
}

function formatWait(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.ceil((seconds % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}시간 ${minutes}분` : `${hours}시간`;
  if (minutes > 1) return `${minutes}분`;
  return `${seconds}초`;
}

export function geminiErrorMessage({ kind, retryAfterSeconds }: GeminiErrorInfo) {
  const wait = retryAfterSeconds ? ` 약 ${formatWait(retryAfterSeconds)} 후` : " 나중에";
  switch (kind) {
    case "quota-exhausted":
      return `Gemini API 사용 한도를 모두 사용했습니다.${wait} 다시 시도해 주세요.`;
    case "rate-limited":
      return `요청이 너무 많습니다.${retryAfterSeconds ? wait : " 잠시 후"} 다시 시도해 주세요.`;
    case "overloaded":
      return "Gemini 모델이 혼잡합니다. 잠시 후 다시 시도해 주세요.";
    default:
      return "Gemini API 요청에 실패했습니다.";
  }
}
