import { useEffect } from "react";

/** Gives a page its own title, and restores the previous one on leave. */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} | MakitiPlus`;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
