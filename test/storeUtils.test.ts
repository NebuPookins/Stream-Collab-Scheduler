import { AskRecord, Game, Partner } from '../src/types';
import { DAY_MS, canAskPartnerAbout, getPartnerGameStates, isAskPending, isStale } from '../src/helpers/storeUtils';

const EXPIRY_DAYS = 10;
const now = new Date('2026-11-02T12:00:00Z');
const daysAgo = (days: number): Date => new Date(now.getTime() - days * DAY_MS);

const ask = (askedOn: Date, confirmed: boolean | null = null): AskRecord => ({
  partnerId: 'A',
  askedOn,
  confirmed,
});

const t1 = new Date('2026-11-10T18:00:00Z');
const t2 = new Date('2026-11-11T18:00:00Z');
const past = new Date('2026-11-01T18:00:00Z');

const game = (overrides: Partial<Game>): Game => ({
  id: 'g',
  name: 'Game',
  desiredPartners: 5,
  asks: [],
  ...overrides,
});

describe('isAskPending', () => {
  it('treats a recent unanswered ask as pending', () => {
    const a = ask(daysAgo(EXPIRY_DAYS - 1));
    expect(isAskPending(game({ asks: [a] }), a, now, EXPIRY_DAYS)).toBe(true);
  });

  it('treats an unanswered ask older than the expiry threshold as not pending', () => {
    const a = ask(daysAgo(EXPIRY_DAYS + 1));
    expect(isAskPending(game({ asks: [a] }), a, now, EXPIRY_DAYS)).toBe(false);
  });
});

describe('isAskPending and per-date answers', () => {
  it('is not pending once the partner answered a current candidate time, even with no confirmation', () => {
    const a: AskRecord = { ...ask(daysAgo(1)), availability: [{ time: t1, available: false }] };
    expect(isAskPending(game({ asks: [a], scheduledTimes: [t1, t2] }), a, now, EXPIRY_DAYS)).toBe(false);
  });

  it('is still pending when the only answer is for a time no longer scheduled', () => {
    const a: AskRecord = { ...ask(daysAgo(1)), availability: [{ time: t2, available: false }] };
    expect(isAskPending(game({ asks: [a], scheduledTimes: [t1] }), a, now, EXPIRY_DAYS)).toBe(true);
  });

  it('does not count a thumbs-up declined for the only date toward the needed partners', () => {
    const pending = { ...ask(daysAgo(1)), partnerId: 'B' };
    const declined: AskRecord = { ...ask(daysAgo(2), true), partnerId: 'C', availability: [{ time: t1, available: false }] };
    const g = game({ desiredPartners: 1, asks: [pending, declined], scheduledTimes: [t1] });
    expect(isAskPending(g, pending, now, EXPIRY_DAYS)).toBe(true);
  });
});

describe('isAskPending with a custom expiry', () => {
  it('uses the given number of days as the threshold', () => {
    const a = ask(daysAgo(5));
    expect(isAskPending(game({ asks: [a] }), a, now, 3)).toBe(false);
    expect(isAskPending(game({ asks: [a] }), a, now, 7)).toBe(true);
  });

  it('treats an ask with an invalid askedOn date as expired and warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = ask(new Date('not a date'));
    expect(isAskPending(game({ asks: [a] }), a, now, EXPIRY_DAYS)).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('getPartnerGameStates', () => {
  const partner: Partner = { id: 'A', name: 'A' };

  it('omits games whose unanswered ask to the partner has expired', () => {
    const games = [
      game({ id: 'old', asks: [ask(daysAgo(EXPIRY_DAYS + 1))] }),
      game({ id: 'recent', asks: [ask(daysAgo(1))] }),
    ];
    expect(getPartnerGameStates(partner, games, EXPIRY_DAYS, undefined, now).pendingAsks.map(g => g.id)).toEqual(['recent']);
  });

  it('still reports confirmed streams regardless of when they were asked', () => {
    const games = [game({ id: 'old', asks: [ask(daysAgo(30), true)] })];
    expect(getPartnerGameStates(partner, games, EXPIRY_DAYS, undefined, now).plannedStreams.map(g => g.id)).toEqual(['old']);
  });

  it('omits a game whose only date the partner declined despite a thumbs-up', () => {
    const declined: AskRecord = { ...ask(daysAgo(1), true), availability: [{ time: t1, available: false }] };
    const games = [game({ id: 'x', asks: [declined], scheduledTimes: [t1] })];
    expect(getPartnerGameStates(partner, games, EXPIRY_DAYS, undefined, now).plannedStreams).toEqual([]);
  });
});

describe('isStale', () => {
  const future = new Date('2026-11-10T18:00:00Z');

  it('is true when every scheduled time has passed', () => {
    expect(isStale(game({ scheduledTimes: [past, new Date('2026-10-01T00:00:00Z')] }), now)).toBe(true);
  });

  it('is false when at least one scheduled time is in the future', () => {
    expect(isStale(game({ scheduledTimes: [past, future] }), now)).toBe(false);
  });

  it('is false when there are no scheduled times', () => {
    expect(isStale(game({}), now)).toBe(false);
    expect(isStale(game({ scheduledTimes: [] }), now)).toBe(false);
  });

  it('is false when the game is done', () => {
    expect(isStale(game({ scheduledTimes: [past], done: { date: past, streamingNotes: '' } }), now)).toBe(false);
  });

  it('is false when the game is trashed', () => {
    expect(isStale(game({ scheduledTimes: [past], trashed: true }), now)).toBe(false);
  });
});

describe('getPartnerGameStates and stale games', () => {
  const partnerA: Partner = { id: 'A', name: 'A' };

  it('excludes a committed game whose scheduled times have all passed from plannedStreams', () => {
    const g = game({ asks: [ask(daysAgo(20), true)], scheduledTimes: [new Date('2026-11-01T18:00:00Z')] });
    expect(getPartnerGameStates(partnerA, [g], EXPIRY_DAYS, undefined, now).plannedStreams).toEqual([]);
  });

  it('still includes a committed game with no scheduled times', () => {
    const g = game({ asks: [ask(daysAgo(1), true)] });
    expect(getPartnerGameStates(partnerA, [g], EXPIRY_DAYS, undefined, now).plannedStreams).toEqual([g]);
  });

  it('excludes a game whose scheduled times have all passed from pendingAsks', () => {
    const stale = game({ id: 'stale', asks: [ask(daysAgo(3))], scheduledTimes: [past] });
    const open = game({ id: 'open', asks: [ask(daysAgo(3))], scheduledTimes: [past, t1] });
    expect(getPartnerGameStates(partnerA, [stale, open], EXPIRY_DAYS, undefined, now).pendingAsks.map(g => g.id)).toEqual(['open']);
  });
});

describe('canAskPartnerAbout', () => {
  const B = 'B';

  it('allows an open game that needs partners and has not asked the partner', () => {
    expect(canAskPartnerAbout(game({ scheduledTimes: [t1] }), B, now)).toBe(true);
  });

  it('allows a game with no scheduled times', () => {
    expect(canAskPartnerAbout(game({}), B, now)).toBe(true);
  });

  it('allows a game with at least one scheduled time still ahead', () => {
    expect(canAskPartnerAbout(game({ scheduledTimes: [past, t1] }), B, now)).toBe(true);
  });

  it('rejects a stale game whose scheduled times have all passed', () => {
    expect(canAskPartnerAbout(game({ scheduledTimes: [past] }), B, now)).toBe(false);
  });

  it('rejects done and trashed games', () => {
    expect(canAskPartnerAbout(game({ done: { date: past, streamingNotes: '' } }), B, now)).toBe(false);
    expect(canAskPartnerAbout(game({ trashed: true }), B, now)).toBe(false);
  });

  it('rejects a game that already has enough committed partners', () => {
    const full = game({ desiredPartners: 1, asks: [ask(daysAgo(1), true)] });
    expect(canAskPartnerAbout(full, B, now)).toBe(false);
  });

  it('rejects a game where the partner was already asked', () => {
    expect(canAskPartnerAbout(game({ asks: [{ ...ask(daysAgo(1)), partnerId: B }] }), B, now)).toBe(false);
  });
});
