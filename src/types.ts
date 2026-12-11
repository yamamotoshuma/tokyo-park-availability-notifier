export interface TokyoParksDateSpecificParkSearch {
  isoDate: string;
  additionalParkNames: string[];
}

export interface TokyoParksConfig {
  baseUrl: string;
  purposeValue: string;
  purposeLabel: string;
  parkName: string;
  parkValue: string | null;
  facilityName: string | null;
  targetSaturdayOccurrences: number[];
  includeNextMonthFromDay: number;
  includePastDates: boolean;
  excludeStartingAtOrAfter: string | null;
  additionalParkNames: string[];
  extraSearchDates: string[];
  privateNotificationDates: string[];
  dateSpecificParkSearches: TokyoParksDateSpecificParkSearch[];
  headless: boolean;
  navigationTimeoutMs: number;
  settleMs: number;
}

export interface ItabashiConfig {
  enabled: boolean;
  extraSearchDates?: string[];
  facilityByDate?: Record<string, string>;
  additionalFacilitiesByDate?: Record<string, Array<{ facilityName: string; facilityGroupLabel: string }>>;
  baseUrl: string;
  facilityTypeLabel: string;
  facilityGroupLabel: string;
  facilityName: string;
  purposeLabel: string;
  targetSaturdayOccurrences: number[];
  includePastDates: boolean;
  bookingReleaseMonthsBefore: number;
  bookingReleaseDay: number;
  januaryBookingReleaseDay: number;
  bookingReleaseHour: number;
  excludeStartingAtOrAfter: string | null;
  headless: boolean;
  navigationTimeoutMs: number;
  settleMs: number;
}

export type SkytreeLeagueListingStatus = "openWithGround" | "openWithoutGround";

export interface SkytreeLeagueConfig {
  enabled: boolean;
  loginUrl: string;
  scheduleUrl: string;
  targetSaturdayOccurrences: number[];
  includeNextMonthWhenRemainingTargetDatesAtMost: number;
  includePastDates: boolean;
  targetAreas: string[];
  competitionTypes: string[];
  excludeWithinDays: number;
  excludeStartingAtOrAfter: string | null;
  excludedHostTeams: string[];
  ownTeamNames: string[];
  excludeDatesWithOwnTeamActivity: boolean;
  listingStatuses: SkytreeLeagueListingStatus[];
  excludeDeadlineLabels: string[];
  headless: boolean;
  navigationTimeoutMs: number;
  settleMs: number;
}

export interface StorageConfig {
  notifiedPath: string;
}

export interface NotificationConfig {
  dryRun: boolean;
  privateParkLatestEndTime?: string | null;
  focusedParkSearchDate?: string;
  focusedParkSearchUntil?: string;
}

export interface AppConfig {
  tokyoParks: TokyoParksConfig;
  itabashi: ItabashiConfig;
  skytreeLeague: SkytreeLeagueConfig;
  storage: StorageConfig;
  notifications: NotificationConfig;
}

export interface DiscordNotificationSecrets {
  webhookUrl: string;
}

export interface SkytreeLeagueSecrets {
  userId: string;
  password: string;
}

export interface TargetDate {
  ymd: string;
  isoDate: string;
  year: number;
  month: number;
  day: number;
  occurrence: number;
}

export interface NotifiableItem {
  key: string;
  ymd: string;
}

export interface AvailabilitySlot extends NotifiableItem {
  date: string;
  weekday: string;
  parkName: string;
  facilityName: string;
  purposeLabel: string;
  startTime: string;
  endTime: string;
  availableCount: number | null;
  rawReserveValue: string | null;
  pageUrl: string;
  detectedAt: string;
}

export interface SkytreeLeagueMatchListing extends NotifiableItem {
  id: string;
  date: string;
  weekday: string;
  startTime: string;
  endTime: string;
  competitionType: string;
  listingStatus: SkytreeLeagueListingStatus;
  listingStatusLabel: string;
  area: string;
  groundName: string;
  hostTeam: string;
  hostTeamUrl: string | null;
  className: string;
  applicantTeam: string | null;
  note: string;
  deadlineText: string;
  detailUrl: string;
  detectedAt: string;
}

export interface SkytreeLeagueSearchResult {
  listings: SkytreeLeagueMatchListing[];
  ownTeamOccupiedYmds: string[];
}

export type NotificationItem = AvailabilitySlot | SkytreeLeagueMatchListing;

export interface NotifiedRecord<T extends NotifiableItem = NotifiableItem> {
  key: string;
  firstNotifiedAt: string;
  lastSeenAt: string;
  item?: T;
  slot?: AvailabilitySlot;
}

export interface NotifiedState<T extends NotifiableItem = NotifiableItem> {
  lastRunAt: string | null;
  notified: NotifiedRecord<T>[];
}
