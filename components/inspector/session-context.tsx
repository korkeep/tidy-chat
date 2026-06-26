"use client";

import { createContext, useContext } from "react";

import type { CallMethod, RequestMethod } from "@/lib/mcp/types";

export type ProgressInfo = { progress: number; total?: number; message?: string };

/** What the request panels need from the connected session. */
export type SessionApi = {
  /** Sends a request that is recorded in History; supports progress and cancel. */
  call: (
    method: RequestMethod,
    params: Record<string, unknown>,
    options: { callId: string; signal: AbortSignal },
  ) => Promise<unknown>;
  /** Utility request not recorded in History (completion, subscribe, ...). */
  rpc: (method: CallMethod, params: Record<string, unknown>) => Promise<unknown>;
  progress: Record<string, ProgressInfo>;
  supportsCompletions: boolean;
  supportsSubscribe: boolean;
  subscriptions: string[];
  toggleSubscription: (uri: string) => Promise<void>;
  /** uri → time of the last `notifications/resources/updated`. */
  resourceUpdates: Record<string, number>;
};

const SessionContext = createContext<SessionApi | null>(null);

export const SessionProvider = SessionContext.Provider;

/** Like useSession, but returns null outside a connected server view. */
export function useOptionalSession() {
  return useContext(SessionContext);
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}
