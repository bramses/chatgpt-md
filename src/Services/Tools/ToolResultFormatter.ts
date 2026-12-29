import { WebSearchResult } from "src/Models/Tool";

export type ToolContextMessage = { role: "user"; content: string };

/**
 * Longest excerpt text shared per web search result
 */
export const MAX_WEB_RESULT_EXCERPT_LENGTH = 500;

/**
 * Bounded excerpt of a web search result.
 *
 * The approval modal and the model context must show the exact same text, so both read it from here.
 */
export function webResultExcerpt(result: WebSearchResult): string {
  const excerpt = result.content || result.snippet;
  return excerpt.length > MAX_WEB_RESULT_EXCERPT_LENGTH
    ? `${excerpt.slice(0, MAX_WEB_RESULT_EXCERPT_LENGTH)}...`
    : excerpt;
}

export function vaultFileContext(path: string, content: string): ToolContextMessage {
  return { role: "user", content: `[vault_search result]\n\nFile: ${path}\n\n${content}` };
}

export function noVaultResultsContext(query: string): ToolContextMessage {
  return {
    role: "user",
    content: `[vault_search result - no files found]\n\nThe search for "${query}" returned no results. Try searching with different keywords or single words.`,
  };
}

export function fileReadContext(path: string, content: string): ToolContextMessage {
  return { role: "user", content: `[file_read result]\n\nFile: ${path}\n\n${content}` };
}

export function webResultContext(result: WebSearchResult): ToolContextMessage {
  return {
    role: "user",
    content: `[web_search result]\n\nTitle: ${result.title}\nURL: ${result.url}\n\n${webResultExcerpt(result)}`,
  };
}

export function noWebResultsContext(query: string, hadUnapprovedResults: boolean): ToolContextMessage {
  return hadUnapprovedResults
    ? {
        role: "user",
        content: `[web_search result - no results selected]\n\nThe web search for "${query}" returned results, but none were approved for sharing.`,
      }
    : {
        role: "user",
        content: `[web_search result - no results found]\n\nThe web search for "${query}" returned no results. Try different search terms.`,
      };
}

/** A search that did not run must not read as "nothing was found". */
export function failedWebSearchContext(query: string): ToolContextMessage {
  return {
    role: "user",
    content: `[web_search result - search failed]\n\nThe web search for "${query}" could not be completed, so it is unknown whether results exist.`,
  };
}
