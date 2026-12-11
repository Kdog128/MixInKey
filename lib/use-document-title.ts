"use client";

import { useEffect } from "react";
import { pageTitle } from "@/lib/page-title";

/** Sets the tab title to "<title> | MixInKey" once the page knows it; until then the route's metadata title stands. */
export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = pageTitle(title);
  }, [title]);
}
