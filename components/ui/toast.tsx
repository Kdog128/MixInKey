"use client";

import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Up to this many toasts show at once; older ones step aside (Krate showed one). */
const VISIBLE_TOASTS = 3;

const manager = ToastPrimitive.createToastManager();

export interface ToastInput {
  title: string;
  description?: string;
  variant?: "default" | "destructive";
}

/**
 * Shows a toast from anywhere in the client (Dig's reaction toasts arrive
 * ready-made from the API in this shape). Returns its id.
 */
export function toast({ title, description, variant = "default" }: ToastInput): string {
  return manager.add({ title, description, type: variant, priority: variant === "destructive" ? "high" : "low" });
}

/**
 * The app's toast stack, mounted once in the root layout: top of the screen
 * on phones (clear of the bottom nav and the reaction buttons), bottom-right
 * from `sm`, above the preview player when it shows (`--preview-bar-height`).
 */
export function Toaster() {
  return (
    <ToastPrimitive.Provider toastManager={manager} limit={VISIBLE_TOASTS}>
      <ToastPrimitive.Portal>
        <ToastPrimitive.Viewport
          className={cn(
            "fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[300] flex flex-col gap-2 outline-none",
            "sm:inset-x-auto sm:top-auto sm:right-6 sm:bottom-[calc(1.5rem+var(--preview-bar-height,0px))] sm:w-96 sm:flex-col-reverse"
          )}
        >
          <ToastList />
        </ToastPrimitive.Viewport>
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  );
}

function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager();
  return toasts.map((item) => (
    <ToastPrimitive.Root
      key={item.id}
      toast={item}
      swipeDirection={["right", "up"]}
      className={cn(
        "group relative flex items-start gap-3 rounded-xl border px-4 py-3 pr-10 shadow-2xl outline-none backdrop-blur-sm",
        "transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none",
        "data-[starting-style]:translate-y-2 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[limited]:hidden",
        "focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
        item.type === "destructive" ? "border-red-500/40 bg-red-950/95 text-red-50" : "border-[#a855f7]/30 bg-popover/95 text-popover-foreground"
      )}
    >
      <div className="min-w-0 flex-1">
        <ToastPrimitive.Title className="text-sm font-semibold leading-snug" />
        <ToastPrimitive.Description
          className={cn("mt-0.5 text-xs leading-snug", item.type === "destructive" ? "text-red-100/80" : "text-muted-foreground")}
        />
      </div>
      <ToastPrimitive.Close
        aria-label="Dismiss"
        className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
      >
        <X className="size-3.5" />
      </ToastPrimitive.Close>
    </ToastPrimitive.Root>
  ));
}
