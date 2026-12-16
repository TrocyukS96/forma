import type { UserRole } from '@/entities/user';

export const FEATURE_KEYS = [
  'dashboard',
  'goals',
  'projects',
  'tasks',
  'time_tracker',
  'journal',
  'habits',
  'ascent',
  'finance',
  'tables',
  'energy',
  'gamification',
  'analytics',
  'ai_assistant',
  'profile',
  'admin_panel',
  'admin_feature_settings',
  'admin_manage_admins',
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export type FeatureCategory = 'core' | 'premium' | 'admin';

export interface FeatureDefinition {
  key: FeatureKey;
  category: FeatureCategory;
  /** Minimum role required to access the feature */
  minRole: UserRole;
  /** If true, only users with active subscription (or granted access) can use it */
  requiresSubscription: boolean;
  /** If true, admins can globally hide this feature for regular users */
  adminToggleable: boolean;
  /** Default visibility when no DB flag exists yet */
  defaultEnabled: boolean;
}

export const FEATURES: Record<FeatureKey, FeatureDefinition> = {
  dashboard: {
    key: 'dashboard',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  goals: {
    key: 'goals',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  projects: {
    key: 'projects',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  tasks: {
    key: 'tasks',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  time_tracker: {
    key: 'time_tracker',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  journal: {
    key: 'journal',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  habits: {
    key: 'habits',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  ascent: {
    key: 'ascent',
    category: 'core',
    minRole: 'USER',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: false,
  },
  finance: {
    key: 'finance',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  tables: {
    key: 'tables',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: false,
  },
  energy: {
    key: 'energy',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: false,
    defaultEnabled: true,
  },
  gamification: {
    key: 'gamification',
    category: 'core',
    minRole: 'GUEST',
    requiresSubscription: false,
    adminToggleable: true,
    defaultEnabled: true,
  },
  analytics: {
    key: 'analytics',
    category: 'premium',
    minRole: 'USER',
    requiresSubscription: true,
    adminToggleable: true,
    defaultEnabled: false,
  },
  ai_assistant: {
    key: 'ai_assistant',
    category: 'premium',
    minRole: 'USER',
    requiresSubscription: true,
    adminToggleable: true,
    defaultEnabled: false,
  },
  profile: {
    key: 'profile',
    category: 'core',
    minRole: 'USER',
    requiresSubscription: false,
    adminToggleable: false,
    defaultEnabled: true,
  },
  admin_panel: {
    key: 'admin_panel',
    category: 'admin',
    minRole: 'ADMIN',
    requiresSubscription: false,
    adminToggleable: false,
    defaultEnabled: true,
  },
  admin_feature_settings: {
    key: 'admin_feature_settings',
    category: 'admin',
    minRole: 'ADMIN',
    requiresSubscription: false,
    adminToggleable: false,
    defaultEnabled: true,
  },
  admin_manage_admins: {
    key: 'admin_manage_admins',
    category: 'admin',
    minRole: 'SUPER_ADMIN',
    requiresSubscription: false,
    adminToggleable: false,
    defaultEnabled: true,
  },
};

export const NAV_FEATURE_KEYS: FeatureKey[] = [
  'dashboard',
  'goals',
  'projects',
  'tasks',
  'time_tracker',
  'journal',
  'habits',
  'ascent',
  'finance',
];

/** Features hidden from navigation and direct page access (code kept for later). */
export const UI_HIDDEN_FEATURES: ReadonlySet<FeatureKey> = new Set(['tables', 'gamification']);

/**
 * Sidebar-only visibility. Direct routes, APIs, and server checks stay unchanged.
 * Remove `ascent` from this set to show Восхождение / Ascent in the sidebar again.
 * Setting: `NAV_HIDDEN_FEATURES` in `shared/config/features.ts`.
 */
export const NAV_HIDDEN_FEATURES: ReadonlySet<FeatureKey> = new Set(['ascent']);

/**
 * Ascent stays off in production until the stored flag is enabled.
 * `next dev` opens it locally without writing that flag to the database.
 */
export function resolveFeatureEnabled(
  feature: FeatureKey,
  stored: boolean,
  nodeEnv: string | undefined
): boolean {
  if (feature === 'ascent' && nodeEnv === 'development') return true;
  return stored;
}

export function getDefaultFeatureFlags(): Record<FeatureKey, boolean> {
  return Object.fromEntries(
    FEATURE_KEYS.map((key) => [key, FEATURES[key].defaultEnabled])
  ) as Record<FeatureKey, boolean>;
}

export function getFeatureListByCategory(category: FeatureCategory): FeatureDefinition[] {
  return FEATURE_KEYS.map((key) => FEATURES[key]).filter(
    (feature) => feature.category === category
  );
}

export function getAdminToggleableFeatures(): FeatureDefinition[] {
  return FEATURE_KEYS.map((key) => FEATURES[key]).filter(
    (feature) => feature.adminToggleable
  );
}
