import { z } from 'zod';

export const ResourceTypeSchema = z.enum(['link', 'file']);
export type ResourceType = z.infer<typeof ResourceTypeSchema>;

export const CategorySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  sortOrder: z.number().int(),
});
export type Category = z.infer<typeof CategorySchema>;

export const SubcategorySchema = z.object({
  id: z.string(),
  categoryId: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  sortOrder: z.number().int(),
});
export type Subcategory = z.infer<typeof SubcategorySchema>;

export const LinkPreviewSchema = z.object({
  title: z.string().nullable(),
  description: z.string().nullable(),
  image: z.string().nullable(),
  siteName: z.string().nullable(),
  favicon: z.string().nullable(),
  fetchedAt: z.string().nullable(),
});
export type LinkPreview = z.infer<typeof LinkPreviewSchema>;

export const ResourceSchema = z.object({
  id: z.string(),
  slug: z.string().nullable().optional(),
  categoryId: z.string(),
  subcategoryId: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  type: ResourceTypeSchema,
  url: z.string().nullable(),
  fileName: z.string().nullable(),
  fileSize: z.number().int().nullable(),
  mimeType: z.string().nullable(),
  thumbnailUrl: z.string().nullable().optional(),
  isPinned: z.boolean(),
  accessCount: z.number().int().nonnegative().optional().default(0),
  sortOrder: z.number().int(),
  updatedAt: z.string(),
  linkPreview: LinkPreviewSchema.nullable().optional(),
});
export type Resource = z.infer<typeof ResourceSchema>;

export const SchoolSettingsSchema = z.object({
  schoolName: z.string(),
  tagline: z.string(),
  announcement: z.string(),
  logoUrl: z.string().nullable(),
  updatedAt: z.string(),
});
export type SchoolSettings = z.infer<typeof SchoolSettingsSchema>;

export const PortalPayloadSchema = z.object({
  settings: SchoolSettingsSchema,
  categories: z.array(CategorySchema),
  subcategories: z.array(SubcategorySchema),
  resources: z.array(ResourceSchema),
});
export type PortalPayload = z.infer<typeof PortalPayloadSchema>;

export const UpdateSettingsInputSchema = z.object({
  schoolName: z.string().trim().min(2, 'School name must be at least 2 characters.').max(120),
  tagline: z.string().trim().max(200).optional().default(''),
  announcement: z.string().trim().max(400).optional().default(''),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsInputSchema>;

export const LoginInputSchema = z.object({
  username: z.string().trim().min(1, 'Username is required.').max(64),
  password: z.string().min(1, 'Password is required.').max(128),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const ChangePasswordInputSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordInputSchema>;

export const SafeHttpUrlSchema = z
  .string()
  .trim()
  .url('Please enter a valid web address starting with https:// or http://.')
  .refine(
    (val) => val.startsWith('https://') || val.startsWith('http://'),
    'Link must start with https:// or http://.'
  );

export const CreateLinkResourceInputSchema = z.object({
  categoryId: z.string().min(1, 'Please choose a category.'),
  subcategoryId: z.string().trim().nullable().optional(),
  title: z.string().trim().min(2, 'Title must be at least 2 characters.').max(140),
  description: z.string().trim().max(300).optional().default(''),
  url: SafeHttpUrlSchema,
  isPinned: z.boolean().optional().default(false),
});
export type CreateLinkResourceInput = z.infer<typeof CreateLinkResourceInputSchema>;

export const UpdateResourceInputSchema = z.object({
  categoryId: z.string().min(1).optional(),
  subcategoryId: z.string().trim().nullable().optional(),
  title: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(300).optional(),
  url: SafeHttpUrlSchema.optional(),
  isPinned: z.boolean().optional(),
});
export type UpdateResourceInput = z.infer<typeof UpdateResourceInputSchema>;

export const CreateCategoryInputSchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters.').max(60),
  description: z.string().trim().max(200).optional().default(''),
});
export type CreateCategoryInput = z.infer<typeof CreateCategoryInputSchema>;

export const UpdateCategoryInputSchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters.').max(60),
  description: z.string().trim().max(200).optional(),
});
export type UpdateCategoryInput = z.infer<typeof UpdateCategoryInputSchema>;

export const CreateSubcategoryInputSchema = z.object({
  categoryId: z.string().min(1, 'Please choose a parent category.'),
  name: z.string().trim().min(2, 'Subcategory name must be at least 2 characters.').max(60),
  description: z.string().trim().max(200).optional().default(''),
});
export type CreateSubcategoryInput = z.infer<typeof CreateSubcategoryInputSchema>;

export const UpdateSubcategoryInputSchema = z.object({
  name: z.string().trim().min(2, 'Subcategory name must be at least 2 characters.').max(60),
  description: z.string().trim().max(200).optional(),
});
export type UpdateSubcategoryInput = z.infer<typeof UpdateSubcategoryInputSchema>;

export const ReorderCategoriesInputSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'At least one category ID is required.'),
});
export type ReorderCategoriesInput = z.infer<typeof ReorderCategoriesInputSchema>;

export const ReorderSubcategoriesInputSchema = z.object({
  categoryId: z.string().min(1, 'Parent category ID is required.'),
  ids: z.array(z.string().min(1)).min(1, 'At least one subcategory ID is required.'),
});
export type ReorderSubcategoriesInput = z.infer<typeof ReorderSubcategoriesInputSchema>;

export const DailyAccessPointSchema = z.object({
  date: z.string(),
  downloads: z.number().int().nonnegative(),
  linkVisits: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type DailyAccessPoint = z.infer<typeof DailyAccessPointSchema>;

export const AdminAnalyticsSchema = z.object({
  days: z.number().int().positive(),
  generatedAt: z.string(),
  summary: z.object({
    totalAccesses: z.number().int().nonnegative(),
    totalDownloads: z.number().int().nonnegative(),
    totalLinkVisits: z.number().int().nonnegative(),
    last7DaysAccesses: z.number().int().nonnegative(),
    todayAccesses: z.number().int().nonnegative(),
    totalResources: z.number().int().nonnegative(),
    fileCount: z.number().int().nonnegative(),
    linkCount: z.number().int().nonnegative(),
    totalStorageBytes: z.number().int().nonnegative(),
    zeroAccessCount: z.number().int().nonnegative(),
  }),
  daily: z.array(DailyAccessPointSchema),
});
export type AdminAnalytics = z.infer<typeof AdminAnalyticsSchema>;

// E-Class Record (ECR) cloud submission schemas
const OptionalNullableNumber = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return null;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}, z.number().nullable());

const NonNegIntField = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return 0;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}, z.number().int().nonnegative());

export const EcrConfigSchema = z.object({
  submissionKey: z.string(),
  submissionsOpen: z.boolean(),
  updatedAt: z.string(),
});
export type EcrConfig = z.infer<typeof EcrConfigSchema>;

export const UpdateEcrConfigInputSchema = z.object({
  submissionKey: z.string().trim().min(4, 'Submission key must be at least 4 characters.').max(100),
  submissionsOpen: z.boolean(),
});
export type UpdateEcrConfigInput = z.infer<typeof UpdateEcrConfigInputSchema>;

export const EcrSubmitInputSchema = z.object({
  submission_key: z.string().trim().optional(),
  school_id: z.string().trim().max(40).optional().default(''),
  school_year: z.string().trim().min(4, 'School Year is required.').max(30),
  term: z.enum(['TERM1', 'TERM2', 'TERM3']),
  grade_section: z.string().trim().min(1, 'Grade & Section is required.').max(80),
  track: z.string().trim().max(120).optional().default(''),
  subject_type: z.string().trim().max(120).optional().default(''),
  subject: z.string().trim().min(1, 'Subject is required.').max(160),
  teacher: z.string().trim().max(120).optional().default(''),
  dept_head: z.string().trim().max(120).optional().default(''),
  ecr_version: z.string().trim().max(40).optional().default(''),
  exam_hps: OptionalNullableNumber.optional().default(null),
  exam_adv_m: NonNegIntField.optional().default(0),
  exam_adv_f: NonNegIntField.optional().default(0),
  exam_adv_tot: NonNegIntField.optional().default(0),
  exam_bench_m: NonNegIntField.optional().default(0),
  exam_bench_f: NonNegIntField.optional().default(0),
  exam_bench_tot: NonNegIntField.optional().default(0),
  exam_conn_m: NonNegIntField.optional().default(0),
  exam_conn_f: NonNegIntField.optional().default(0),
  exam_conn_tot: NonNegIntField.optional().default(0),
  exam_dev_m: NonNegIntField.optional().default(0),
  exam_dev_f: NonNegIntField.optional().default(0),
  exam_dev_tot: NonNegIntField.optional().default(0),
  exam_emg_m: NonNegIntField.optional().default(0),
  exam_emg_f: NonNegIntField.optional().default(0),
  exam_emg_tot: NonNegIntField.optional().default(0),
  exam_tot_m: NonNegIntField.optional().default(0),
  exam_tot_f: NonNegIntField.optional().default(0),
  exam_tot_all: NonNegIntField.optional().default(0),
  exam_mean: OptionalNullableNumber.optional().default(null),
  exam_mps: OptionalNullableNumber.optional().default(null),
  exam_stdev: OptionalNullableNumber.optional().default(null),
  grade_adv_m: NonNegIntField.optional().default(0),
  grade_adv_f: NonNegIntField.optional().default(0),
  grade_adv_tot: NonNegIntField.optional().default(0),
  grade_bench_m: NonNegIntField.optional().default(0),
  grade_bench_f: NonNegIntField.optional().default(0),
  grade_bench_tot: NonNegIntField.optional().default(0),
  grade_conn_m: NonNegIntField.optional().default(0),
  grade_conn_f: NonNegIntField.optional().default(0),
  grade_conn_tot: NonNegIntField.optional().default(0),
  grade_dev_m: NonNegIntField.optional().default(0),
  grade_dev_f: NonNegIntField.optional().default(0),
  grade_dev_tot: NonNegIntField.optional().default(0),
  grade_emg_m: NonNegIntField.optional().default(0),
  grade_emg_f: NonNegIntField.optional().default(0),
  grade_emg_tot: NonNegIntField.optional().default(0),
  grade_tot_m: NonNegIntField.optional().default(0),
  grade_tot_f: NonNegIntField.optional().default(0),
  grade_tot_all: NonNegIntField.optional().default(0),
  passed_total: NonNegIntField.optional().default(0),
  failed_total: NonNegIntField.optional().default(0),
});
export type EcrSubmitInput = z.infer<typeof EcrSubmitInputSchema>;

export const EcrSubmissionSchema = EcrSubmitInputSchema.omit({ submission_key: true }).extend({
  id: z.string(),
  submitted_at: z.string(),
  updated_at: z.string(),
});
export type EcrSubmission = z.infer<typeof EcrSubmissionSchema>;

// Coordinator account provisioning schemas
export const CoordinatorAccountSchema = z.object({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  role: z.literal('coordinator'),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CoordinatorAccount = z.infer<typeof CoordinatorAccountSchema>;

export const CreateCoordinatorInputSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(48, 'Username must be 48 characters or fewer.')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username may only contain letters, numbers, dots, underscores, and hyphens.'),
  displayName: z.string().trim().max(80).optional().default(''),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
});
export type CreateCoordinatorInput = z.infer<typeof CreateCoordinatorInputSchema>;

export const ResetCoordinatorPasswordInputSchema = z.object({
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
});
export type ResetCoordinatorPasswordInput = z.infer<typeof ResetCoordinatorPasswordInputSchema>;

// Consolidator subject notes / remarks
export const EcrSubjectNoteSchema = z.object({
  school_year: z.string(),
  term: z.string(),
  subject: z.string(),
  notes: z.string(),
  updated_by: z.string(),
  updated_at: z.string(),
});
export type EcrSubjectNote = z.infer<typeof EcrSubjectNoteSchema>;

export const UpsertEcrSubjectNoteInputSchema = z.object({
  school_year: z.string().trim().min(1).max(32),
  term: z.enum(['TERM1', 'TERM2', 'TERM3']),
  subject: z.string().trim().min(1).max(200),
  notes: z.string().max(4000).default(''),
});
export type UpsertEcrSubjectNoteInput = z.infer<typeof UpsertEcrSubjectNoteInputSchema>;
