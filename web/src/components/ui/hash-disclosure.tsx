"use client";

import { useEffect } from "react";

import { usePathname } from "@/i18n/navigation";
import { hashTargetId } from "@/lib/hash";

/**
 * A link can point at something inside a closed `<details>`. Browsers differ
 * on whether they open it, and none does when the target is the heading in the
 * summary. This opens every closed section around the target and scrolls to it.
 */
export function HashDisclosure() {
  const pathname = usePathname();

  useEffect(() => {
    const reveal = () => {
      const id = hashTargetId(window.location.hash);
      const target = id ? document.getElementById(id) : null;
      if (!target) {
        return;
      }
      let opened = false;
      for (let section = target.closest("details"); section; section = section.parentElement?.closest("details") ?? null) {
        if (!section.open) {
          section.open = true;
          opened = true;
        }
      }
      if (opened) {
        target.scrollIntoView({ block: "start" });
      }
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [pathname]);

  return null;
}
