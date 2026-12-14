/**
 * A partner's answer about one candidate time of a game.
 */
export interface TimeAnswer {
  /**
   * The candidate time this answers, matched against the game's scheduledTimes by exact timestamp.
   */
  time: Date;
  /**
   * true = the partner can make it, false = they can't.
   */
  available: boolean;
}

export interface AskRecord {
  partnerId: string;
  askedOn: Date;
  /**
   * This is a bit of a misnomer; it's used as notes about the response, not the response itself.
   */
  response?: string;
  /**
   * The partner's response. true = yes, false = no, null = no response yet.
   */
  confirmed: boolean | null;
  /**
   * Which of the game's candidate times the partner can make. A time with no
   * entry has not been answered yet. Entries are kept even when their time is
   * no longer one of the game's scheduledTimes, so re-adding the time restores
   * the answer. Absent in data saved before this field existed.
   */
  availability?: TimeAnswer[];
}

export interface Game {
  id: string;
  name: string;
  deadline?: Date;
  storeUrl?: string;
  manualMetadata?: { coverUrl?: string; [key: string]: any };
  desiredPartners: number;
  asks: AskRecord[];
  tags?: string[];
  notes?: string;
  done?: {
    date: Date;
    streamingNotes: string;
  };
  trashed?: boolean;
  scheduledTimes?: Date[];
}

export interface Partner {
  id: string;
  name: string;
  lastStreamedWith?: Date;
  schedule?: string;
  busyUntil?: Date;
  genrePreferences?: string[];
  lovesTags?: string[];
  hatesTags?: string[];
}

export type DateFormatOption = "MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD" | "Month Day, Year";

export interface Settings {
  greyThresholdDays: number;
  /**
   * An unanswered ask older than this many days is treated as an implicit "no".
   */
  unansweredAskExpiryDays: number;
  /**
   * Games still needing partners whose effective deadline is less than this many
   * days away (or already passed) are highlighted in the games list.
   */
  deadlineWarningDays: number;
  dateFormat: DateFormatOption;
  darkMode?: boolean;
  /**
   * Default hour (0-23) for new scheduled times (e.g., 18 for 6PM)
   */
  defaultScheduledHour?: number;
  /**
   * Default minute (0-59) for new scheduled times (e.g., 0 for on the hour)
   */
  defaultScheduledMinute?: number;
}

export interface Store {
  games: Game[];
  partners: Partner[];
  settings: Settings;
}