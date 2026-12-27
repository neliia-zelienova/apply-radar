import type { ReactNode } from "react";
import { MarkdownContent } from "../components/markdown";
import { PAGES, type PageSlug } from "../content/pages";
import { useDocumentTitle } from "../hooks/use-document-title";

/** A text page from `src/content` (Markdown built into the site). */
export const ContentPage = ({
  slug,
  aside,
}: {
  slug: PageSlug;
  /** Shown under the text, e.g. a call to action. */
  aside?: ReactNode;
}) => {
  const page = PAGES[slug];
  useDocumentTitle(page.title);

  return (
    <main className="flex-1 px-4 py-10 sm:py-14">
      <article
        data-radar-avoid
        className="mx-auto w-full max-w-3xl rounded-3xl border border-black/5 bg-white/95 p-6 shadow-xl shadow-slate-900/5 backdrop-blur sm:p-10 dark:border-white/10 dark:bg-[#0f1829]/95 dark:shadow-black/40"
      >
        <h1 className="text-left text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl dark:text-slate-100">
          {page.title}
        </h1>
        <div className="mt-6">
          <MarkdownContent>{page.body}</MarkdownContent>
        </div>
      </article>
      {aside && <div className="mx-auto mt-6 w-full max-w-3xl">{aside}</div>}
    </main>
  );
};
