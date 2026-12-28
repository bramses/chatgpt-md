import { WebSearchResult } from "src/Models/Tool";
import {
  MAX_WEB_RESULT_EXCERPT_LENGTH,
  webResultContext,
  webResultExcerpt,
} from "src/Services/Tools/ToolResultFormatter";
import { WebSearchApprovalModal } from "src/Views/WebSearchApprovalModal";

type FakeElement = {
  tag: string;
  text?: string;
  cls?: string;
  createDiv: (options?: { text?: string; cls?: string }) => FakeElement;
  createEl: (tag: string, options?: { text?: string; cls?: string }) => FakeElement;
  setAttr: () => void;
};

/**
 * Renders the result list without Obsidian's DOM. Only the reviewed text is
 * under test, not the real layout.
 */
function renderResults(results: WebSearchResult[]): FakeElement[] {
  const rendered: FakeElement[] = [];
  const element = (tag: string, options: { text?: string; cls?: string } = {}): FakeElement => {
    const el: FakeElement = {
      tag,
      ...options,
      createDiv: (childOptions) => element("div", childOptions),
      createEl: (childTag, childOptions) => element(childTag, childOptions),
      setAttr: () => undefined,
    };
    rendered.push(el);
    return el;
  };
  const modal = Object.create(WebSearchApprovalModal.prototype) as WebSearchApprovalModal & {
    results: WebSearchResult[];
    selections: Map<string, boolean>;
    renderSelectionItems: (container: FakeElement) => void;
  };
  modal.results = results;
  modal.selections = new Map(results.map((_, index) => [String(index), true]));
  modal.renderSelectionItems(element("div"));
  return rendered;
}

function reviewedExcerpts(results: WebSearchResult[]): string[] {
  return renderResults(results)
    .filter((el) => el.cls === "chatgpt-md-selection-snippet")
    .map((el) => el.text ?? "");
}

const source: WebSearchResult = {
  title: "Obsidian docs",
  url: "https://obsidian.md/help/community-plugins",
  snippet: "Install and enable a community plugin.",
};
const longSnippet = "excerpt ".repeat(MAX_WEB_RESULT_EXCERPT_LENGTH);

describe("web search result excerpts", () => {
  it("shows the same bounded excerpt for review that the model receives", () => {
    const results = [{ ...source, snippet: longSnippet }, source];
    const reviewed = reviewedExcerpts(results);

    expect(reviewed).toEqual(results.map(webResultExcerpt));
    for (const [index, result] of results.entries()) {
      expect(webResultContext(result).content).toContain(reviewed[index]);
    }
  });

  it("bounds long excerpts and keeps short ones intact", () => {
    expect(webResultExcerpt({ ...source, snippet: longSnippet })).toBe(
      `${longSnippet.slice(0, MAX_WEB_RESULT_EXCERPT_LENGTH)}...`
    );
    expect(webResultExcerpt(source)).toBe(source.snippet);
  });

  it("never sends more excerpt text than was reviewed", () => {
    const result = { ...source, snippet: longSnippet };

    expect(webResultContext(result).content).not.toContain(longSnippet);
    expect(reviewedExcerpts([result])[0].length).toBeLessThanOrEqual(MAX_WEB_RESULT_EXCERPT_LENGTH + 3);
  });

  it("bounds fetched page content the same way", () => {
    const result = { ...source, content: longSnippet };

    expect(reviewedExcerpts([result])).toEqual([webResultExcerpt(result)]);
    expect(webResultContext(result).content).toContain(webResultExcerpt(result));
    expect(webResultExcerpt(result)).toBe(`${longSnippet.slice(0, MAX_WEB_RESULT_EXCERPT_LENGTH)}...`);
  });

  it("renders no excerpt element when a result has none", () => {
    expect(reviewedExcerpts([{ ...source, snippet: "" }])).toEqual([]);
  });
});
