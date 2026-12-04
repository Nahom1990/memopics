import { produceWithPatches, type Patch } from "immer";

import { applyCommand, applyPatches, commandLabels, type DocumentCommand } from "./commands";
import type { PhotoBookDocument } from "./types";

export interface HistoryEntry {
  id: string;
  label: string;
  at: string;
  patches: Patch[];
  inversePatches: Patch[];
}

export interface HistoryItem {
  id: string;
  index: number;
  label: string;
  at: string;
  current: boolean;
}

export interface ExecuteResult {
  document: PhotoBookDocument;
  entry: HistoryEntry | null;
  patches: Patch[];
}

let sequence = 0;

function historyId(): string {
  sequence += 1;
  return `history-${Date.now()}-${sequence}`;
}

export class DocumentHistory {
  private current: PhotoBookDocument;
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private lastSaved: PhotoBookDocument;
  private lastSavedAt: string;
  private readonly limit: number;

  constructor(document: PhotoBookDocument, limit = 200) {
    if (limit < 100) throw new Error("History must keep at least 100 steps.");
    this.current = document;
    this.lastSaved = document;
    this.lastSavedAt = new Date().toISOString();
    this.limit = limit;
  }

  get document(): PhotoBookDocument {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoLabel(): string | null {
    return this.past.at(-1)?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.future.at(-1)?.label ?? null;
  }

  get savedAt(): string {
    return this.lastSavedAt;
  }

  get isDirty(): boolean {
    return this.current !== this.lastSaved;
  }

  get position(): number {
    return this.past.length;
  }

  execute(command: DocumentCommand, label = commandLabels[command.type]): ExecuteResult {
    const result = applyCommand(this.current, command);
    if (result.patches.length === 0) {
      return { document: this.current, entry: null, patches: [] };
    }
    const entry: HistoryEntry = {
      id: historyId(),
      label,
      at: new Date().toISOString(),
      patches: result.patches,
      inversePatches: result.inversePatches,
    };
    this.past.push(entry);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.current = result.document;
    return { document: this.current, entry, patches: result.patches };
  }

  undo(): boolean {
    const entry = this.past.pop();
    if (!entry) return false;
    this.current = applyPatches(this.current, entry.inversePatches);
    this.future.unshift(entry);
    return true;
  }

  redo(): boolean {
    const entry = this.future.shift();
    if (!entry) return false;
    this.current = applyPatches(this.current, entry.patches);
    this.past.push(entry);
    if (this.past.length > this.limit) this.past.shift();
    return true;
  }

  jumpTo(index: number): boolean {
    const target = Math.max(0, Math.min(this.past.length + this.future.length, Math.trunc(index)));
    let changed = false;
    while (this.past.length > target) changed = this.undo() || changed;
    while (this.past.length < target) changed = this.redo() || changed;
    return changed;
  }

  items(): HistoryItem[] {
    return this.past.map((entry, index) => ({
      id: entry.id,
      index: index + 1,
      label: entry.label,
      at: entry.at,
      current: !this.canRedo && index === this.past.length - 1,
    }));
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }

  replace(document: PhotoBookDocument, markSaved = true): void {
    this.current = document;
    this.past = [];
    this.future = [];
    if (markSaved) {
      this.lastSaved = document;
      this.lastSavedAt = new Date().toISOString();
    }
  }

  markSaved(at = new Date().toISOString()): void {
    this.lastSaved = this.current;
    this.lastSavedAt = at;
  }

  autosavePatches(): Patch[] {
    if (!this.isDirty) return [];
    const [, patches] = produceWithPatches(this.lastSaved, () => this.current);
    return patches;
  }

  applyRemote(document: PhotoBookDocument): void {
    this.current = document;
    this.future = [];
    this.lastSaved = document;
    this.lastSavedAt = new Date().toISOString();
  }
}

export { commandLabels };
