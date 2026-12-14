import { AskRecord, Game } from '../src/types';
import { getAnswer, setAnswer, retimeAnswers, tallyTimes, isCommitted, committedAsks, hasReplied } from '../src/helpers/availability';

const t1 = new Date(2025, 6, 1, 18, 0);
const t1Later = new Date(2025, 6, 1, 20, 0);
const t2 = new Date(2025, 6, 2, 18, 0);
const t3 = new Date(2025, 6, 3, 18, 0);

const ask = (overrides: Partial<AskRecord> = {}): AskRecord => ({
  partnerId: 'p',
  askedOn: new Date(2025, 5, 1),
  confirmed: null,
  ...overrides,
});

describe('getAnswer', () => {
  it('is null when the ask has no availability at all', () => {
    expect(getAnswer(ask(), t1)).toBeNull();
  });

  it('returns the recorded answer, matching by timestamp', () => {
    const a = ask({ availability: [{ time: new Date(t1.getTime()), available: false }, { time: t2, available: true }] });
    expect(getAnswer(a, t1)).toBe(false);
    expect(getAnswer(a, t2)).toBe(true);
    expect(getAnswer(a, t3)).toBeNull();
  });
});

describe('setAnswer', () => {
  it('records and replaces answers', () => {
    const yes = setAnswer(ask({ confirmed: false }), t1, true, [t1, t2]);
    expect(getAnswer(yes, t1)).toBe(true);
    expect(getAnswer(setAnswer(yes, t1, false, [t1, t2]), t1)).toBe(false);
  });

  it('removes the answer when given null, leaving others', () => {
    const a = setAnswer(setAnswer(ask({ confirmed: false }), t1, true, [t1, t2]), t2, false, [t1, t2]);
    const cleared = setAnswer(a, t1, null, [t1, t2]);
    expect(getAnswer(cleared, t1)).toBeNull();
    expect(getAnswer(cleared, t2)).toBe(false);
  });

  it('does not mutate its input', () => {
    const a = ask();
    setAnswer(a, t1, true, [t1, t2]);
    expect(a).toEqual(ask());
  });

  it('confirms an unconfirmed ask on its first yes', () => {
    expect(setAnswer(ask(), t1, true, [t1, t2]).confirmed).toBe(true);
  });

  it('does not confirm on a second yes after confirmation was cleared', () => {
    const a = ask({ availability: [{ time: t1, available: true }] });
    expect(setAnswer(a, t2, true, [t1, t2]).confirmed).toBeNull();
  });

  it('confirms on a yes when the only other yes is for a time no longer scheduled', () => {
    const a = ask({ availability: [{ time: t3, available: true }] });
    expect(setAnswer(a, t2, true, [t1, t2]).confirmed).toBe(true);
  });

  it('confirms on a yes when the only other answers are no', () => {
    const a = ask({ availability: [{ time: t1, available: false }] });
    expect(setAnswer(a, t2, true, [t1, t2]).confirmed).toBe(true);
  });

  it('never sets confirmed to false', () => {
    expect(setAnswer(ask(), t1, false, [t1, t2]).confirmed).toBeNull();
  });

  it('never changes a non-null confirmed', () => {
    expect(setAnswer(ask({ confirmed: false }), t1, true, [t1, t2]).confirmed).toBe(false);
    expect(setAnswer(ask({ confirmed: true }), t1, false, [t1, t2]).confirmed).toBe(true);
    expect(setAnswer(ask({ confirmed: true }), t1, null, [t1, t2]).confirmed).toBe(true);
  });
});

describe('retimeAnswers', () => {
  const asks = [ask({ availability: [{ time: t1, available: true }, { time: t2, available: false }] }), ask({ partnerId: 'q' })];

  it('moves answers to the new time when it is on the same day', () => {
    const result = retimeAnswers(asks, t1, t1Later);
    expect(getAnswer(result[0], t1Later)).toBe(true);
    expect(getAnswer(result[0], t1)).toBeNull();
    expect(getAnswer(result[0], t2)).toBe(false);
    expect(getAnswer(result[1], t1Later)).toBeNull();
  });

  it('keeps an answer already stored for the new time and leaves the old-time answer in place', () => {
    const withExisting = [ask({ availability: [{ time: t1Later, available: false }, { time: t1, available: true }] })];
    const result = retimeAnswers(withExisting, t1, t1Later);
    expect(getAnswer(result[0], t1Later)).toBe(false);
    expect(getAnswer(result[0], t1)).toBe(true);
  });

  it('does not carry answers to a different day', () => {
    const result = retimeAnswers(asks, t1, t3);
    expect(getAnswer(result[0], t3)).toBeNull();
    expect(getAnswer(result[0], t1)).toBe(true);
  });
});

const game = (overrides: Partial<Game>): Game => ({ id: 'g', name: 'Game', desiredPartners: 2, asks: [], ...overrides });

describe('isCommitted', () => {
  const yes = ask({ confirmed: true });
  const yesButNoOnT1 = ask({ confirmed: true, availability: [{ time: t1, available: false }] });

  it('is false unless confirmed is true', () => {
    expect(isCommitted(ask({ confirmed: null }), [t1])).toBe(false);
    expect(isCommitted(ask({ confirmed: false }), [t1])).toBe(false);
  });

  it('is true for a thumbs-up with no scheduled times or no answer for the single time', () => {
    expect(isCommitted(yes, [])).toBe(true);
    expect(isCommitted(yes, [t1])).toBe(true);
  });

  it('is false for a thumbs-up answered no for the only candidate time', () => {
    expect(isCommitted(yesButNoOnT1, [t1])).toBe(false);
  });

  it('treats duplicate timestamps as one candidate time', () => {
    expect(isCommitted(yesButNoOnT1, [t1, new Date(t1.getTime())])).toBe(false);
  });

  it('is true for a thumbs-up answered yes for the only candidate time', () => {
    expect(isCommitted(ask({ confirmed: true, availability: [{ time: t1, available: true }] }), [t1])).toBe(true);
  });

  it('ignores a no for a time that is not the only candidate', () => {
    expect(isCommitted(yesButNoOnT1, [t2])).toBe(true);
  });

  it('is just confirmed === true with two or more candidate times', () => {
    expect(isCommitted(yesButNoOnT1, [t1, t2])).toBe(true);
  });
});

describe('committedAsks', () => {
  it('lists the committed asks of a game', () => {
    const a = ask({ partnerId: 'a', confirmed: true });
    const b = ask({ partnerId: 'b', confirmed: true, availability: [{ time: t1, available: false }] });
    const c = ask({ partnerId: 'c', confirmed: null });
    expect(committedAsks(game({ asks: [a, b, c], scheduledTimes: [t1] })).map(x => x.partnerId)).toEqual(['a']);
    expect(committedAsks(game({ asks: [a, b, c] })).map(x => x.partnerId)).toEqual(['a', 'b']);
  });
});

describe('hasReplied', () => {
  it('is true when confirmed is set either way', () => {
    expect(hasReplied(ask({ confirmed: true }), [])).toBe(true);
    expect(hasReplied(ask({ confirmed: false }), [])).toBe(true);
  });

  it('is false with no confirmation and no answers', () => {
    expect(hasReplied(ask(), [t1])).toBe(false);
  });

  it('is true when a current candidate time is answered, even with no', () => {
    expect(hasReplied(ask({ availability: [{ time: t1, available: false }] }), [t1, t2])).toBe(true);
  });

  it('ignores answers for times that are no longer scheduled', () => {
    expect(hasReplied(ask({ availability: [{ time: t3, available: false }] }), [t1, t2])).toBe(false);
  });
});

const bestTimes = (asks: AskRecord[], times: Date[]): Date[] =>
  tallyTimes(asks, times).filter(t => t.isBest).map(t => t.time);

describe('tallyTimes', () => {
  const asks = [
    ask({ partnerId: 'a', availability: [{ time: t1, available: true }, { time: t2, available: true }] }),
    ask({ partnerId: 'b', availability: [{ time: t1, available: true }, { time: t2, available: false }] }),
    ask({ partnerId: 'c' }),
    ask({ partnerId: 'd', confirmed: false, availability: [{ time: t1, available: true }] }),
  ];

  it('counts who can make each time and who has not answered, excluding declined asks', () => {
    expect(tallyTimes(asks, [t1, t2, t3])).toEqual([
      { time: t1, canMake: 2, noAnswer: 1, isBest: true },
      { time: t2, canMake: 1, noAnswer: 1, isBest: false },
      { time: t3, canMake: 0, noAnswer: 3, isBest: false },
    ]);
  });

  it('picks the time with the most yes answers', () => {
    expect(bestTimes(asks, [t1, t2, t3])).toEqual([t1]);
  });

  it('returns all tied best times', () => {
    const tied = [ask({ availability: [{ time: t1, available: true }, { time: t2, available: true }] })];
    expect(bestTimes(tied, [t1, t2, t3])).toEqual([t1, t2]);
  });

  it('returns none when nobody can make any time', () => {
    expect(bestTimes([ask()], [t1, t2])).toEqual([]);
    expect(bestTimes([], [t1, t2])).toEqual([]);
  });
});
