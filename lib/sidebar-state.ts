/** Cookie the shadcn sidebar writes its open/collapsed state to. */
export const SIDEBAR_COOKIE_NAME = "sidebar_state";

/** The sidebar is open unless the cookie explicitly says it was collapsed. */
export function isSidebarOpen(cookieValue: string | undefined) {
  return cookieValue !== "false";
}
