"use client";

import { useEffect, useState } from "react";
import * as Switch from "@radix-ui/react-switch";
import { useTheme } from "next-themes";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted ? resolvedTheme === "dark" : false;

  return (
    <div className="inline-flex items-center gap-3">
      <span className="text-xs uppercase tracking-[0.14em] text-muted">Theme</span>
      <Switch.Root
        checked={isDark}
        onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
        className="relative h-6 w-11 rounded-full border border-border bg-panel transition data-[state=checked]:bg-accent"
        aria-label="Toggle theme"
      >
        <Switch.Thumb className="block h-4 w-4 translate-x-1 rounded-full bg-canvas transition data-[state=checked]:translate-x-6" />
      </Switch.Root>
    </div>
  );
}
