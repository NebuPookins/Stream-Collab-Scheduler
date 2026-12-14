import { DateFormatOption } from '../types';
import { formatDistanceToNow } from 'date-fns';
import { DAY_MS } from './storeUtils';

export function formatDate(date: Date, format: DateFormatOption): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1; // getMonth() is zero-based
  const day = date.getDate();

  const pad = (num: number) => num.toString().padStart(2, '0');

  switch (format) {
    case "YYYY-MM-DD":
      return `${year}-${pad(month)}-${pad(day)}`;
    case "MM/DD/YYYY":
      return `${pad(month)}/${pad(day)}/${year}`;
    case "DD/MM/YYYY":
      return `${pad(day)}/${pad(month)}/${year}`;
    case "Month Day, Year":
      return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    default:
      // Fallback to ISO format if something unexpected is passed
      return `${year}-${pad(month)}-${pad(day)}`;
  }
}

/** The abbreviated English weekday, e.g. "Fri". */
export function formatWeekday(date: Date): string {
  return date.toLocaleDateString('en-US', { weekday: 'short' });
}

/** The local time of day, e.g. "6:00 PM". */
export function formatTimeOfDay(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** The date in the given format followed by the time of day. */
export function formatDateTime(date: Date, format: DateFormatOption): string {
  return `${formatDate(date, format)} ${formatTimeOfDay(date)}`;
}

export function getDatePickerFormat(format: DateFormatOption): string {
  switch (format) {
    case "YYYY-MM-DD":
      return "yyyy-MM-dd";
    case "MM/DD/YYYY":
      return "MM/dd/yyyy";
    case "DD/MM/YYYY":
      return "dd/MM/yyyy";
    case "Month Day, Year":
      return "MMMM d, yyyy";
    default:
      return "yyyy-MM-dd"; // Default fallback
  }
}

export function formatScheduledTimes(scheduledTimes: Date[] | undefined, dateFormat: DateFormatOption): string {
  if (!scheduledTimes || scheduledTimes.length === 0) {
    return '';
  } else if (scheduledTimes.length === 1) {
    return `${formatDate(scheduledTimes[0], dateFormat)} (${formatDistanceToNow(scheduledTimes[0], { addSuffix: true })})`;
  } else {
    const maxDate = new Date(Math.max(...scheduledTimes.map(d => d.getTime())));
    return `${scheduledTimes.length} scheduled times, latest: ${formatDate(maxDate, dateFormat)} (${formatDistanceToNow(maxDate, { addSuffix: true })})`;
  }
}

export function getEffectiveDeadline(game: { deadline?: Date; scheduledTimes?: Date[] }): Date | undefined {
  const deadline = game.deadline;
  const scheduledTimes = game.scheduledTimes || [];
  if (scheduledTimes.length === 0) return deadline;
  const maxScheduledDate = new Date(Math.max(...scheduledTimes.map(d => d.getTime())));
  if (!deadline) return maxScheduledDate;
  return deadline < maxScheduledDate ? deadline : maxScheduledDate;
}


/**
 * Whether the game's effective deadline is less than `warningDays` days after `now`,
 * including deadlines that have already passed. A game with no effective deadline
 * is never approaching.
 */
export function isDeadlineApproaching(
  game: { deadline?: Date; scheduledTimes?: Date[] },
  now: Date,
  warningDays: number,
): boolean {
  const effectiveDeadline = getEffectiveDeadline(game);
  return effectiveDeadline !== undefined && effectiveDeadline.getTime() - now.getTime() < warningDays * DAY_MS;
}
