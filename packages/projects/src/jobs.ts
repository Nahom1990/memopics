export const PHOTO_QUEUE = "luma-photo";
export const CLEANUP_QUEUE = "luma-cleanup";
export const TEMPLATE_ASSET_QUEUE = "luma-template-asset";
export const PROJECT_DUPLICATE_QUEUE = "luma-project-duplicate";

export interface PhotoJobData {
  photoId: string;
  projectId: string;
}

export interface TemplateAssetJobData {
  assetId: string;
  version: number;
}

export interface CleanupJobData {
  kind: "project" | "abandoned" | "retention";
  projectId?: string;
}

export type CleanupJobName = "project-cleanup" | "sweep";

export interface ProjectDuplicateJobData {
  projectId: string;
  sourceProjectId: string;
}
