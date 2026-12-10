/**
 * Tab titles: every page's reads "<page> | MixInKey". Routes set
 * `metadata.title` and the layouts' `TITLE_TEMPLATE` adds the suffix; pages
 * that only learn their title in the browser (a gig's or venue's name) call
 * `useDocumentTitle` (`lib/use-document-title.ts`), which uses `pageTitle`.
 */
export const TITLE_TEMPLATE = "%s | MixInKey";

export const pageTitle = (title: string) => TITLE_TEMPLATE.replace("%s", title);
