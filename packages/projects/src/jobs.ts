export const PHOTO_QUEUE = "luma-photo";
export const CLEANUP_QUEUE = "luma-cleanup";

export interface PhotoJobData {
  photoId: string;
  projectId: string;
}

export interface CleanupJobData {
  kind: "project" | "abandoned" | "retention";
  projectId?: string;
}

export type CleanupJobName = "project-cleanup" | "sweep";
