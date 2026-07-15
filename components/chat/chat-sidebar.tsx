"use client";

import { useEffect, useRef, useState } from "react";
import { MoreHorizontal, Pencil, SquarePen, Trash2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import type { Conversation } from "@/lib/chat";

type ChatSidebarProps = {
  /** False until saved conversations have been loaded from the server. */
  hydrated: boolean;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
};

export function ChatSidebar({
  hydrated,
  conversations,
  activeId,
  onSelect,
  onRename,
  onDelete,
}: ChatSidebarProps) {
  const { isMobile, setOpenMobile } = useSidebar();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);

  function select(id: string | null) {
    onSelect(id);
    if (isMobile) setOpenMobile(false);
  }

  return (
    <>
      <Sidebar>
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton onClick={() => select(null)} isActive={activeId === null}>
                <SquarePen />
                <span>새 채팅</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>채팅 기록</SidebarGroupLabel>
            <SidebarGroupContent>
              {conversations.length === 0 ? (
                hydrated && (
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">
                    아직 대화가 없습니다.
                  </p>
                )
              ) : (
                <SidebarMenu>
                  {conversations.map((c) => (
                    <SidebarMenuItem key={c.id}>
                      {renamingId === c.id ? (
                        <RenameInput
                          initialTitle={c.title}
                          onDone={(title) => {
                            if (title !== null) onRename(c.id, title);
                            setRenamingId(null);
                          }}
                        />
                      ) : (
                        <>
                          <SidebarMenuButton
                            isActive={c.id === activeId}
                            onClick={() => select(c.id)}
                            title={c.title}
                          >
                            <span>{c.title}</span>
                          </SidebarMenuButton>
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={
                                <SidebarMenuAction
                                  showOnHover
                                  aria-label={`${c.title} 메뉴`}
                                />
                              }
                            >
                              <MoreHorizontal />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              side={isMobile ? "bottom" : "right"}
                              align="start"
                              className="w-36"
                              finalFocus={false}
                            >
                              <DropdownMenuItem onClick={() => setRenamingId(c.id)}>
                                <Pencil />
                                이름 변경
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setPendingDelete(c)}
                              >
                                <Trash2 />
                                삭제
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </>
                      )}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              )}
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarRail />
      </Sidebar>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>채팅을 삭제할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{pendingDelete?.title}&rdquo; 대화가 영구적으로 삭제됩니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingDelete) onDelete(pendingDelete.id);
                setPendingDelete(null);
              }}
            >
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function RenameInput({
  initialTitle,
  onDone,
}: {
  initialTitle: string;
  /** Called with the new title, or `null` when cancelled. */
  onDone: (title: string | null) => void;
}) {
  const [value, setValue] = useState(initialTitle);
  const ref = useRef<HTMLInputElement>(null);
  // Enter/Escape unmount the input, which can also fire blur; finish only once.
  const doneRef = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  function finish(title: string | null) {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(title);
  }

  return (
    <SidebarInput
      ref={ref}
      value={value}
      aria-label="채팅 이름"
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          finish(value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(null);
        }
      }}
    />
  );
}
