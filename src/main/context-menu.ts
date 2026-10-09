import { openExternalUrl } from "./external-links";
import { BrowserWindow, Menu, clipboard, type ContextMenuParams, type MenuItemConstructorOptions } from "electron";

export type ContextMenuMode = "native-first" | "page-first";

export interface ContextMenuState {
  dictionarySuggestions: string[];
  misspelledWord: string;
  selectionText: string;
  isEditable: boolean;
  shiftPressed: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canCut: boolean;
  canCopy: boolean;
  canPaste: boolean;
  canSelectAll: boolean;
  linkURL: string;
}

interface ContextMenuActions {
  replaceMisspelling(word: string): void;
  addWordToDictionary(word: string): void;
  openLink(url: string): void;
  copyLink(url: string): void;
}

export function installContextMenu(window: BrowserWindow, mode: ContextMenuMode = "native-first"): void {
  let shiftPressed = false;

  window.webContents.on("before-input-event", (_event, input) => {
    if (input.key !== "Shift") {
      return;
    }

    shiftPressed = input.type === "keyDown";
  });

  window.on("blur", () => {
    shiftPressed = false;
  });

  window.webContents.on("context-menu", (_event, params) => {
    const state = toContextMenuState(params, shiftPressed);
    if (!shouldShowNativeContextMenu(state, mode)) {
      return;
    }

    const template = buildContextMenuTemplate(state, {
      replaceMisspelling: (word) => {
        window.webContents.replaceMisspelling(word);
      },
      addWordToDictionary: (word) => {
        window.webContents.session.addWordToSpellCheckerDictionary(word);
      },
      openLink: (url) => {
        void openExternalUrl(url);
      },
      copyLink: (url) => {
        clipboard.writeText(url);
      },
    });

    if (template.length === 0) {
      return;
    }

    Menu.buildFromTemplate(template).popup({ window });
  });
}

export function shouldShowNativeContextMenu(state: ContextMenuState, mode: ContextMenuMode): boolean {
  if (mode === "native-first" || state.shiftPressed) {
    return true;
  }

  return state.isEditable || Boolean(state.misspelledWord) || Boolean(state.selectionText.trim());
}

export function buildContextMenuTemplate(
  state: ContextMenuState,
  actions: ContextMenuActions
): MenuItemConstructorOptions[] {
  const template: MenuItemConstructorOptions[] = [];

  if (state.linkURL) {
    template.push(
      {
        label: "Open Link",
        click: () => actions.openLink(state.linkURL),
      },
      {
        label: "Copy Link Address",
        click: () => actions.copyLink(state.linkURL),
      }
    );
  }

  if (state.misspelledWord) {
    if (template.length > 0) {
      template.push({ type: "separator" });
    }

    if (state.dictionarySuggestions.length > 0) {
      for (const suggestion of state.dictionarySuggestions.slice(0, 5)) {
        template.push({
          label: suggestion,
          click: () => actions.replaceMisspelling(suggestion),
        });
      }
    } else {
      template.push({
        label: "No spelling suggestions",
        enabled: false,
      });
    }

    template.push(
      { type: "separator" },
      {
        label: "Add to Dictionary",
        click: () => actions.addWordToDictionary(state.misspelledWord),
      }
    );
  }

  if (state.isEditable) {
    if (template.length > 0) {
      template.push({ type: "separator" });
    }

    template.push(
      { role: "undo", enabled: state.canUndo },
      { role: "redo", enabled: state.canRedo },
      { type: "separator" },
      { role: "cut", enabled: state.canCut },
      { role: "copy", enabled: state.canCopy },
      { role: "paste", enabled: state.canPaste },
      { type: "separator" },
      { role: "selectAll", enabled: state.canSelectAll }
    );
  } else if (state.selectionText.trim()) {
    if (template.length > 0) {
      template.push({ type: "separator" });
    }

    template.push({ role: "copy", enabled: state.canCopy });
  }

  return trimSeparators(template);
}

function toContextMenuState(params: ContextMenuParams, shiftPressed: boolean): ContextMenuState {
  return {
    dictionarySuggestions: params.dictionarySuggestions,
    misspelledWord: params.misspelledWord,
    selectionText: params.selectionText,
    isEditable: params.isEditable,
    shiftPressed,
    canUndo: params.editFlags.canUndo,
    canRedo: params.editFlags.canRedo,
    canCut: params.editFlags.canCut,
    canCopy: params.editFlags.canCopy,
    canPaste: params.editFlags.canPaste,
    canSelectAll: params.editFlags.canSelectAll,
    linkURL: params.linkURL,
  };
}

function trimSeparators(template: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  const cleaned = [...template];

  while (cleaned[0]?.type === "separator") {
    cleaned.shift();
  }

  while (cleaned[cleaned.length - 1]?.type === "separator") {
    cleaned.pop();
  }

  return cleaned.filter((item, index) => {
    if (item.type !== "separator") {
      return true;
    }

    return cleaned[index - 1]?.type !== "separator";
  });
}
