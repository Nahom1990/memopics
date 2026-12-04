export const photoStates = ["uploading", "processing", "ready", "warning", "failed"] as const;
export type PhotoState = (typeof photoStates)[number];

const transitions: Record<PhotoState, readonly PhotoState[]> = {
  uploading: ["processing", "failed"],
  processing: ["ready", "warning", "failed"],
  ready: ["warning", "failed"],
  warning: ["ready", "failed"],
  failed: ["processing"],
};

export function canTransitionPhoto(from: PhotoState, to: PhotoState): boolean {
  return from === to || transitions[from].includes(to);
}

export function isReadyState(state: PhotoState): boolean {
  return state === "ready" || state === "warning";
}

export function countsTowardMinimum(state: PhotoState): boolean {
  return isReadyState(state);
}

export function nextStateForPipeline(input: {
  warnings: string[];
  failure?: string | undefined;
}): PhotoState {
  if (input.failure) return "failed";
  return input.warnings.length > 0 ? "warning" : "ready";
}

export function transitionPhoto(from: PhotoState, to: PhotoState): PhotoState {
  if (!canTransitionPhoto(from, to)) {
    throw new Error(`Invalid photo transition: ${from} -> ${to}`);
  }
  return to;
}
