export type WarningMinutes = 15 | 30 | 45 | 60;
export type RetentionDays = 0 | 30 | 90 | 180 | 365;

export const warningMinuteOptions: WarningMinutes[] = [15, 30, 45, 60];
export const retentionDayOptions: RetentionDays[] = [30, 90, 180, 365, 0];

export interface StoreScreenPublicSettings {
  warningMinutes: WarningMinutes;
  showNotes: boolean;
  screenTitle: string;
  requireProofForShipping: boolean;
  proofRetentionDays: RetentionDays;
}

export interface StoreScreenAdminSettings extends StoreScreenPublicSettings {
  hasCustomPasscode: boolean;
  hasEnvPasscode: boolean;
  tableReady: boolean;
}

export const defaultStoreScreenSettings: StoreScreenPublicSettings = {
  warningMinutes: 30,
  showNotes: false,
  screenTitle: "",
  requireProofForShipping: false,
  proofRetentionDays: 180,
};

export function normalizeWarningMinutes(value: unknown): WarningMinutes {
  const num = Number(value);
  if (num === 15 || num === 30 || num === 45 || num === 60) return num;
  return 30;
}

export function normalizeRetentionDays(value: unknown): RetentionDays {
  const num = Number(value);
  if (num === 0 || num === 30 || num === 90 || num === 180 || num === 365) return num;
  return 180;
}
