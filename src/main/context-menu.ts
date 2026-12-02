import { openExternalUrl } from "./external-links";
import { externalUrl } from "./url-policy";
import { BrowserWindow, Menu, app, clipboard, type ContextMenuParams, type MenuItemConstructorOptions } from "electron";

// Electron has no built-in context menu, so this builds a Chrome-like one. It
// only runs when the page did not cancel the contextmenu event; pages with
// their own menus (such as Gmail's message list) keep them.

export interface ContextMenuState {
  dictionarySuggestions: string[];
  misspelledWord: string;
  selectionText: string;
  isEditable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canCut: boolean;
  canCopy: boolean;
  canPaste: boolean;
  canSelectAll: boolean;
  linkURL: string;
  imageURL: string;
  canGoBack: boolean;
  canGoForward: boolean;
  showNavigation: boolean;
  showInspect: boolean;
}

export interface ContextMenuActions {
  replaceMisspelling(word: string): void;
  addWordToDictionary(word: string): void;
  openExternal(url: string): void;
  copyText(text: string): void;
  copyImage(): void;
  saveImage(url: string): void;
  goBack(): void;
  goForward(): void;
  reload(): void;
  inspect(): void;
}

export interface ContextMenuOptions {
  /** Offer Back/Forward/Reload on empty areas. */
  navigation?: boolean;
}

const MAX_SEARCH_LABEL = 32;

export function installContextMenu(window: BrowserWindow, options: ContextMenuOptions = {}): void {
  const contents = window.webContents;
  contents.on("context-menu", (_event, params) => {
    const state = toContextMenuState(params, window, options);
    const template = buildContextMenuTemplate(state, {
      replaceMisspelling: (word) => contents.replaceMisspelling(word),
      addWordToDictionary: (word) => contents.session.addWordToSpellCheckerDictionary(word),
      openExternal: (url) => { void openExternalUrl(url); },
      copyText: (text) => clipboard.writeText(text),
      copyImage: () => contents.copyImageAt(params.x, params.y),
      saveImage: (url) => contents.downloadURL(url),
      goBack: () => contents.navigationHistory.goBack(),
      goForward: () => contents.navigationHistory.goForward(),
      reload: () => contents.reload(),
      inspect: () => contents.inspectElement(params.x, params.y),
    });
    if (template.length > 0) Menu.buildFromTemplate(template).popup({ window });
  });
}

export function buildContextMenuTemplate(
  state: ContextMenuState,
  actions: ContextMenuActions
): MenuItemConstructorOptions[] {
  const groups: MenuItemConstructorOptions[][] = [];

  if (state.linkURL) groups.push(linkItems(state.linkURL, actions));

  if (state.imageURL) {
    const imageURL = state.imageURL;
    const isWebImage = /^https?:/i.test(imageURL);
    groups.push([
      ...(isWebImage ? [{ label: "Open Image in Browser", click: () => actions.openExternal(imageURL) }] : []),
      { label: "Save Image As…", click: () => actions.saveImage(imageURL) },
      { label: "Copy Image", click: () => actions.copyImage() },
      ...(isWebImage ? [{ label: "Copy Image Address", click: () => actions.copyText(imageURL) }] : []),
    ]);
  }

  if (state.misspelledWord) {
    const suggestions: MenuItemConstructorOptions[] = state.dictionarySuggestions.length > 0
      ? state.dictionarySuggestions.slice(0, 5).map((word) => ({ label: word, click: () => actions.replaceMisspelling(word) }))
      : [{ label: "No spelling suggestions", enabled: false }];
    groups.push(suggestions, [{ label: "Add to Dictionary", click: () => actions.addWordToDictionary(state.misspelledWord) }]);
  }

  const selection = state.selectionText.trim();
  if (state.isEditable) {
    groups.push(
      [{ role: "undo", enabled: state.canUndo }, { role: "redo", enabled: state.canRedo }],
      [
        { role: "cut", enabled: state.canCut },
        { role: "copy", enabled: state.canCopy },
        { role: "paste", enabled: state.canPaste },
        { role: "pasteAndMatchStyle", label: "Paste as Plain Text", enabled: state.canPaste },
        { role: "selectAll", enabled: state.canSelectAll },
      ]
    );
  } else if (selection) {
    groups.push([{ role: "copy", enabled: state.canCopy }]);
  }

  if (selection) {
    const label = selection.length > MAX_SEARCH_LABEL ? `${selection.slice(0, MAX_SEARCH_LABEL)}…` : selection;
    const url = `https://www.google.com/search?q=${encodeURIComponent(selection)}`;
    groups.push([{ label: `Search Google for “${label.replace(/\s+/g, " ")}”`, click: () => actions.openExternal(url) }]);
  }

  if (groups.length === 0 && state.showNavigation) {
    groups.push([
      { label: "Back", enabled: state.canGoBack, click: () => actions.goBack() },
      { label: "Forward", enabled: state.canGoForward, click: () => actions.goForward() },
      { label: "Reload", click: () => actions.reload() },
    ]);
  }

  if (state.showInspect) groups.push([{ label: "Inspect", click: () => actions.inspect() }]);

  return groups.filter((group) => group.length > 0).flatMap((group, index) =>
    index === 0 ? group : [{ type: "separator" as const }, ...group]
  );
}

function linkItems(linkURL: string, actions: ContextMenuActions): MenuItemConstructorOptions[] {
  if (linkURL.toLowerCase().startsWith("mailto:")) {
    const address = mailtoAddress(linkURL);
    return [
      { label: "Send Email", click: () => actions.openExternal(linkURL) },
      { label: "Copy Email Address", click: () => actions.copyText(address) },
    ];
  }
  // Copy the real destination rather than Google's redirect wrapper.
  const target = externalUrl(linkURL) ?? linkURL;
  return [
    { label: "Open Link in Browser", click: () => actions.openExternal(linkURL) },
    { label: "Copy Link Address", click: () => actions.copyText(target) },
  ];
}

function mailtoAddress(linkURL: string): string {
  const raw = linkURL.slice("mailto:".length).split("?")[0];
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function toContextMenuState(params: ContextMenuParams, window: BrowserWindow, options: ContextMenuOptions): ContextMenuState {
  const history = window.webContents.navigationHistory;
  return {
    dictionarySuggestions: params.dictionarySuggestions,
    misspelledWord: params.misspelledWord,
    selectionText: params.selectionText,
    isEditable: params.isEditable,
    canUndo: params.editFlags.canUndo,
    canRedo: params.editFlags.canRedo,
    canCut: params.editFlags.canCut,
    canCopy: params.editFlags.canCopy,
    canPaste: params.editFlags.canPaste,
    canSelectAll: params.editFlags.canSelectAll,
    linkURL: params.linkURL,
    imageURL: params.mediaType === "image" && params.hasImageContents ? params.srcURL : "",
    canGoBack: history.canGoBack(),
    canGoForward: history.canGoForward(),
    showNavigation: options.navigation ?? true,
    showInspect: !app.isPackaged,
  };
}
