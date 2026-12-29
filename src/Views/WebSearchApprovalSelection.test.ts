import { describe, expect, it } from "@jest/globals";
import { App } from "obsidian";
import { WebSearchResult } from "src/Models/Tool";
import { WebSearchApprovalModal } from "./WebSearchApprovalModal";

const first = { title: "First", url: "https://example.test/one", snippet: "One" };
const second = { title: "Second", url: first.url, snippet: "Two" };

class TestModal extends WebSearchApprovalModal {
  showRows(container: HTMLElement) {
    this.renderSelectionItems(container);
  }

  approve() {
    return this.buildApprovedResult().approvedResults;
  }
}

function review(results: WebSearchResult[]) {
  // The Obsidian mock creates one placeholder element in its Modal constructor.
  const needsDocument = typeof document === "undefined";
  if (needsDocument) Object.assign(globalThis, { document: { createElement: () => ({}) } });
  let modal: TestModal;
  try {
    modal = new TestModal(new App(), "query", results);
  } finally {
    if (needsDocument) Reflect.deleteProperty(globalThis, "document");
  }
  const inputs: { checked: boolean; onchange: () => void }[] = [];
  const labels: { onclick: (event: { target: unknown }) => void }[] = [];
  const links: unknown[] = [];
  const element = () => ({
    createDiv: element,
    createEl: (tag: string) => {
      const child = element();
      if (tag === "input") inputs.push(child as unknown as (typeof inputs)[number]);
      if (tag === "label") labels.push(child as unknown as (typeof labels)[number]);
      if (tag === "a") links.push(child);
      return child;
    },
    setAttr: () => undefined,
  });
  modal.showRows(element() as unknown as HTMLElement);
  return {
    toggle(index: number) {
      inputs[index].checked = !inputs[index].checked;
      inputs[index].onchange();
    },
    follow(index: number) {
      labels[index].onclick({ target: links[index] });
    },
    approve: () => modal.approve(),
  };
}

describe("web search approval", () => {
  it("only sends the selected row even if results share a URL", () => {
    const view = review([first, second]);
    expect(view.approve()).toEqual([first, second]);
    view.toggle(0);
    view.toggle(1);
    view.toggle(0);
    expect(view.approve()).toEqual([first]);
  });

  it("keeps a deselected result private when its link is inspected", () => {
    const view = review([first]);
    view.toggle(0);
    view.follow(0);
    expect(view.approve()).toEqual([]);
  });
});
