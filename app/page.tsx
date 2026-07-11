import { Suspense } from "react";
import { cookies } from "next/headers";

import { Chat } from "@/components/chat/chat";
import { isSidebarOpen, SIDEBAR_COOKIE_NAME } from "@/lib/sidebar-state";

export default function Home() {
  // Reading cookies is request-time data, so it must sit inside a Suspense
  // boundary for the rest of the route to stay prerendered (Cache Components).
  return (
    <Suspense fallback={<div className="h-dvh" />}>
      <ChatWithSidebarState />
    </Suspense>
  );
}

async function ChatWithSidebarState() {
  const cookieStore = await cookies();
  const open = isSidebarOpen(cookieStore.get(SIDEBAR_COOKIE_NAME)?.value);
  return <Chat defaultSidebarOpen={open} />;
}
