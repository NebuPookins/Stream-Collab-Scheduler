import { isEqual, isSameDay } from 'date-fns';
import { AskRecord, Game, TimeAnswer } from '../types';

/**
 * The ask's answer for a time: true = can make it, false = can't, null = no answer yet.
 */
export function getAnswer(ask: AskRecord, time: Date): boolean | null {
  return (ask.availability ?? []).find(answer => isEqual(answer.time, time))?.available ?? null;
}

const answersExcept = (ask: AskRecord, ...times: Date[]): TimeAnswer[] =>
  (ask.availability ?? []).filter(answer => !times.some(time => isEqual(answer.time, time)));

/**
 * Returns a copy of the ask with its answer for `time` set to `answer`; null
 * removes the answer. Answering true on an ask whose `confirmed` is still null,
 * and which had no "yes" answer for another of the `candidates` (the game's current
 * candidate times; yeses for times no longer scheduled are ignored), also sets
 * `confirmed` to true. `confirmed` is never set to false, and a non-null
 * `confirmed` is never changed.
 */
export function setAnswer(ask: AskRecord, time: Date, answer: boolean | null, candidates: Date[]): AskRecord {
  const others = answersExcept(ask, time);
  const availability: TimeAnswer[] = answer === null ? others : [...others, { time, available: answer }];
  const otherYes = others.some(a => a.available && candidates.some(c => isEqual(c, a.time)));
  const firstYes = answer === true && !otherYes;
  return {
    ...ask,
    availability,
    confirmed: firstYes && ask.confirmed === null ? true : ask.confirmed,
  };
}

/**
 * Moves each ask's answer from `oldTime` to `newTime` when both are on the same
 * local calendar day. Otherwise the asks are returned unchanged. An ask that
 * already has an answer for `newTime` keeps it, and its answer for `oldTime`
 * stays where it is.
 */
export function retimeAnswers(asks: AskRecord[], oldTime: Date, newTime: Date): AskRecord[] {
  if (!isSameDay(oldTime, newTime)) return asks;
  return asks.map(ask => {
    const available = getAnswer(ask, oldTime);
    return available === null || getAnswer(ask, newTime) !== null
      ? ask
      : { ...ask, availability: [...answersExcept(ask, oldTime), { time: newTime, available }] };
  });
}

export interface TimeTally {
  time: Date;
  /** Number of asks that can make this time. */
  canMake: number;
  /** Number of asks with no answer for this time yet. */
  noAnswer: number;
  /** Whether this time is tied for the highest `canMake`; never true when that is 0. */
  isBest: boolean;
}

/**
 * For each candidate time, how many asks can make it and how many have not
 * answered. Asks with `confirmed === false` are excluded from both counts.
 */
export function tallyTimes(asks: AskRecord[], times: Date[]): TimeTally[] {
  const active = asks.filter(ask => ask.confirmed !== false);
  const counts = times.map(time => {
    const answers = active.map(ask => getAnswer(ask, time));
    return {
      time,
      canMake: answers.filter(a => a === true).length,
      noAnswer: answers.filter(a => a === null).length,
    };
  });
  const max = Math.max(0, ...counts.map(c => c.canMake));
  return counts.map(c => ({ ...c, isBest: max > 0 && c.canMake === max }));
}

/**
 * The game's candidate times: its scheduled times de-duplicated by timestamp, chronological.
 */
export function candidateTimes(scheduledTimes: Date[]): Date[] {
  const byTimestamp = new Map(scheduledTimes.map(t => [t.getTime(), t] as const));
  return [...byTimestamp.values()].sort((a, b) => a.getTime() - b.getTime());
}

/**
 * Whether per-time availability columns are worth showing: with 2 or more
 * candidate times, or with exactly 1 when some ask has recorded an answer for it.
 */
export function shouldShowAvailability(candidates: Date[], asks: AskRecord[]): boolean {
  return candidates.length >= 2 || asks.some(ask => candidates.some(time => getAnswer(ask, time) !== null));
}

/**
 * Whether the partner is committed to the game: `confirmed` is true, unless the game
 * has exactly one candidate time (`scheduledTimes` de-duplicated by timestamp) and the
 * ask is answered false for it. With 0 or 2+ candidate times, or no answer for the
 * single one, it is just `confirmed === true`.
 */
export function isCommitted(ask: AskRecord, scheduledTimes: Date[]): boolean {
  if (ask.confirmed !== true) return false;
  const candidates = candidateTimes(scheduledTimes);
  return !(candidates.length === 1 && getAnswer(ask, candidates[0]) === false);
}

/** The game's asks whose partner is committed to it; see `isCommitted`. */
export function committedAsks(game: Game): AskRecord[] {
  const times = game.scheduledTimes ?? [];
  return game.asks.filter(ask => isCommitted(ask, times));
}

/**
 * Whether the partner has replied: `confirmed` is set, or the ask has an answer
 * (yes or no) for one of the current candidate times of `scheduledTimes`.
 */
export function hasReplied(ask: AskRecord, scheduledTimes: Date[]): boolean {
  return ask.confirmed !== null || candidateTimes(scheduledTimes).some(time => getAnswer(ask, time) !== null);
}
