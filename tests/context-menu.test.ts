import { describe, expect, it, vi } from "vitest";
import { buildContextMenuTemplate, shouldShowNativeContextMenu, type ContextMenuState } from "../src/main/context-menu";

function baseState(overrides: Partial<ContextMenuState> = {}): ContextMenuState {
  return {
    dictionarySuggestions: [],
    misspelledWord: "",
    selectionText: "",
    isEditable: false,
    shiftPressed: false,
    canUndo: false,
    canRedo: false,
    canCut: false,
    canCopy: false,
    canPaste: false,
    canSelectAll: false,
    linkURL: "",
    ...overrides,
  };
}

describe("buildContextMenuTemplate", () => {
  it("includes spelling suggestions and edit actions for editable misspellings", () => {
    const actions = {
      replaceMisspelling: vi.fn(),
      addWordToDictionary: vi.fn(),
      openLink: vi.fn(),
      copyLink: vi.fn(),
    };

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

    expect(template.map((item) => item.label ?? item.role ?? item.type)).toEqual([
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
      "separator",
      "selectAll",
    ]);

    template[0]?.click?.({} as never, {} as never, {} as never);
    expect(actions.replaceMisspelling).toHaveBeenCalledWith("message");

    template[3]?.click?.({} as never, {} as never, {} as never);
    expect(actions.addWordToDictionary).toHaveBeenCalledWith("messege");
  });

  it("includes link actions and copy for non-editable selected text", () => {
    const actions = {
      replaceMisspelling: vi.fn(),
      addWordToDictionary: vi.fn(),
      openLink: vi.fn(),
      copyLink: vi.fn(),
    };

    const template = buildContextMenuTemplate(
      baseState({
        linkURL: "https://example.com",
        selectionText: "selected text",
        canCopy: true,
      }),
      actions
    );

    expect(template.map((item) => item.label ?? item.role ?? item.type)).toEqual([
      "Open Link",
      "Copy Link Address",
      "separator",
      "copy",
    ]);

    template[0]?.click?.({} as never, {} as never, {} as never);
    template[1]?.click?.({} as never, {} as never, {} as never);
    expect(actions.openLink).toHaveBeenCalledWith("https://example.com");
    expect(actions.copyLink).toHaveBeenCalledWith("https://example.com");
  });
});

describe("shouldShowNativeContextMenu", () => {
  it("lets page-first app surfaces handle ordinary empty right-clicks", () => {
    expect(shouldShowNativeContextMenu(baseState(), "page-first")).toBe(false);
  });

  it("keeps native menus for editable text in page-first windows", () => {
    expect(shouldShowNativeContextMenu(baseState({ isEditable: true }), "page-first")).toBe(true);
  });

  it("keeps native menus for selected text in page-first windows", () => {
    expect(shouldShowNativeContextMenu(baseState({ selectionText: "selected" }), "page-first")).toBe(true);
  });

  it("uses Shift+Right Click as a native menu override", () => {
    expect(shouldShowNativeContextMenu(baseState({ shiftPressed: true }), "page-first")).toBe(true);
  });

  it("always uses native menus in native-first windows", () => {
    expect(shouldShowNativeContextMenu(baseState(), "native-first")).toBe(true);
  });
});
