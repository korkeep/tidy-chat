import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/utils";

const components: Components = {
  a({ node, ...props }) {
    void node;
    return <a {...props} target="_blank" rel="noreferrer noopener" />;
  },
  table({ node, ...props }) {
    void node;
    return (
      <div className="overflow-x-auto">
        <table {...props} />
      </div>
    );
  },
};

type ChatMarkdownProps = {
  content: string;
  className?: string;
};

// Renders model output. react-markdown escapes raw HTML and strips unsafe URLs by default.
export function ChatMarkdown({ content, className }: ChatMarkdownProps) {
  return (
    <div
      className={cn(
        "prose prose-sm prose-neutral max-w-none dark:prose-invert",
        "prose-p:my-2 prose-pre:my-2 prose-pre:overflow-x-auto prose-ul:my-2 prose-ol:my-2 prose-headings:mt-4 prose-headings:mb-2",
        "prose-code:before:content-none prose-code:after:content-none",
        "[&_.contains-task-list]:list-none [&_.contains-task-list]:pl-0",
        "[&>:first-child]:mt-0 [&>:last-child]:mb-0",
        className,
      )}
    >
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </Markdown>
    </div>
  );
}
