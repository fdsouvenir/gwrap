import { describe, expect, it, vi } from "vitest";
import { buildContextMenuTemplate, type ContextMenuActions, type ContextMenuState } from "../src/main/context-menu";

function baseState(overrides: Partial<ContextMenuState> = {}): ContextMenuState {
  return {
    dictionarySuggestions: [],
    misspelledWord: "",
    selectionText: "",
    isEditable: false,
    canUndo: false,
    canRedo: false,
    canCut: false,
    canCopy: false,
    canPaste: false,
    canSelectAll: false,
    linkURL: "",
    imageURL: "",
    canGoBack: false,
    canGoForward: false,
    showNavigation: true,
    showInspect: false,
    ...overrides,
  };
}

function mockActions(): ContextMenuActions {
  return {
    replaceMisspelling: vi.fn(),
    addWordToDictionary: vi.fn(),
    openExternal: vi.fn(),
    copyText: vi.fn(),
    copyImage: vi.fn(),
    saveImage: vi.fn(),
    goBack: vi.fn(),
    goForward: vi.fn(),
    reload: vi.fn(),
    inspect: vi.fn(),
  };
}

const labels = (template: ReturnType<typeof buildContextMenuTemplate>) =>
  template.map((item) => item.label ?? item.role ?? item.type);

const click = (template: ReturnType<typeof buildContextMenuTemplate>, label: string) =>
  template.find((item) => item.label === label)?.click?.({} as never, {} as never, {} as never);

describe("buildContextMenuTemplate", () => {
  it("offers link actions for a plain link in an email", () => {
    const actions = mockActions();
    const template = buildContextMenuTemplate(baseState({ linkURL: "https://example.com/page" }), actions);
    expect(labels(template)).toEqual(["Open Link in Browser", "Copy Link Address"]);
    click(template, "Open Link in Browser");
    click(template, "Copy Link Address");
    expect(actions.openExternal).toHaveBeenCalledWith("https://example.com/page");
    expect(actions.copyText).toHaveBeenCalledWith("https://example.com/page");
  });

  it("copies the real destination of Google redirect links", () => {
    const actions = mockActions();
    const wrapped = `https://www.google.com/url?q=${encodeURIComponent("https://example.com/a?b=1")}&sa=D`;
    click(buildContextMenuTemplate(baseState({ linkURL: wrapped }), actions), "Copy Link Address");
    expect(actions.copyText).toHaveBeenCalledWith("https://example.com/a?b=1");
  });

  it("offers email actions for mailto links", () => {
    const actions = mockActions();
    const template = buildContextMenuTemplate(baseState({ linkURL: "mailto:a%2Bb@example.com?subject=Hi" }), actions);
    expect(labels(template)).toEqual(["Send Email", "Copy Email Address"]);
    click(template, "Copy Email Address");
    expect(actions.copyText).toHaveBeenCalledWith("a+b@example.com");
  });

  it("combines link and image actions for a linked image", () => {
    const template = buildContextMenuTemplate(
      baseState({ linkURL: "https://example.com", imageURL: "https://lh3.googleusercontent.com/img.png" }),
      mockActions()
    );
    expect(labels(template)).toEqual([
      "Open Link in Browser",
      "Copy Link Address",
      "separator",
      "Open Image in Browser",
      "Save Image As…",
      "Copy Image",
      "Copy Image Address",
    ]);
  });

  it("omits address actions for non-web images", () => {
    const template = buildContextMenuTemplate(baseState({ imageURL: "blob:https://mail.google.com/x" }), mockActions());
    expect(labels(template)).toEqual(["Save Image As…", "Copy Image"]);
  });

  it("includes spelling suggestions and edit actions for editable misspellings", () => {
    const actions = mockActions();
    const template = buildContextMenuTemplate(
      baseState({
        dictionarySuggestions: ["message", "massage"],
        misspelledWord: "messege",
        isEditable: true,
        canUndo: true,
        canRedo: true,
        canCut: true,
        canCopy: true,
        canPaste: true,
        canSelectAll: true,
      }),
      actions
    );
    expect(labels(template)).toEqual([
      "message",
      "massage",
      "separator",
      "Add to Dictionary",
      "separator",
      "undo",
      "redo",
      "separator",
      "cut",
      "copy",
      "paste",
      "Paste as Plain Text",
      "selectAll",
    ]);
    click(template, "message");
    click(template, "Add to Dictionary");
    expect(actions.replaceMisspelling).toHaveBeenCalledWith("message");
    expect(actions.addWordToDictionary).toHaveBeenCalledWith("messege");
  });

  it("offers copy and a truncated Google search for selected text", () => {
    const actions = mockActions();
    const selection = "a fairly long selection that exceeds the label limit";
    const template = buildContextMenuTemplate(baseState({ selectionText: selection, canCopy: true }), actions);
    expect(labels(template)).toEqual(["copy", "separator", "Search Google for “a fairly long selection that exc…”"]);
    template[2]?.click?.({} as never, {} as never, {} as never);
    expect(actions.openExternal).toHaveBeenCalledWith(`https://www.google.com/search?q=${encodeURIComponent(selection)}`);
  });

  it("offers navigation on empty areas", () => {
    const actions = mockActions();
    const template = buildContextMenuTemplate(baseState({ canGoBack: true }), actions);
    expect(template.map((item) => [item.label, item.enabled ?? true])).toEqual([
      ["Back", true],
      ["Forward", false],
      ["Reload", true],
    ]);
    click(template, "Reload");
    expect(actions.reload).toHaveBeenCalled();
  });

  it("shows nothing on empty areas when navigation is disabled", () => {
    expect(buildContextMenuTemplate(baseState({ showNavigation: false }), mockActions())).toEqual([]);
  });

  it("adds Inspect last in development", () => {
    const template = buildContextMenuTemplate(baseState({ linkURL: "https://example.com", showInspect: true }), mockActions());
    expect(labels(template).slice(-2)).toEqual(["separator", "Inspect"]);
  });
});
