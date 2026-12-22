// src/helpers/storeUtils.ts

/**
 * Extracts the Steam Application ID from a Steam store page URL.
 * @param storeUrl The URL of the store page.
 * @returns The Steam App ID if found, otherwise undefined.
 */
export function getSteamAppIdFromUrl(storeUrl: string): string | undefined {
  if (!storeUrl) {
    return undefined;
  }
  const match = storeUrl.match(/store.steampowered.com\/app\/(\d+)/);
  if (match && match[1]) {
    return match[1];
  }
  return undefined;
}

/**
 * Constructs the Steam cover image URL from a Steam Application ID.
 * @param steamAppId The Steam App ID.
 * @returns The URL of the cover image, or undefined if no app ID is provided.
 */
export function getSteamCoverUrl(steamAppId: string | undefined): string | undefined {
  if (!steamAppId) {
    return undefined;
  }
  return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/header.jpg`;
}

import { Partner, Game, AskRecord } from '../types';
import { committedAsks, hasReplied, isCommitted } from './availability';

export interface PartnerGameStates {
  plannedStreams: Game[];
  pendingAsks: Game[];
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether an ask is still waiting for a response that could matter: the game is active,
 * the partner hasn't replied (no 👍/👎 and no per-date answer for a current candidate time), the game still needs partners, the deadline hasn't passed,
 * the game isn't stale (see `isStale`: once every scheduled time has passed, a reply can't
 * matter), and the ask was made within the last `unansweredAskExpiryDays` days. An ask with an
 * invalid askedOn date is treated as expired.
 */
export function isAskPending(game: Game, ask: AskRecord, now: Date, unansweredAskExpiryDays: number): boolean {
  if (!needsPartners(game, now) || hasReplied(ask, game.scheduledTimes ?? [])) {
    return false;
  }
  const deadlinePassed = game.deadline !== undefined && new Date(game.deadline) < now;
  const askedOnMs = new Date(ask.askedOn).getTime();
  if (Number.isNaN(askedOnMs)) {
    console.warn('isAskPending: ask has an invalid askedOn date; treating it as expired', {
      gameId: game.id,
      gameName: game.name,
      partnerId: ask.partnerId,
      askedOn: ask.askedOn,
    });
  }
  const askExpired = Number.isNaN(askedOnMs) || now.getTime() - askedOnMs > unansweredAskExpiryDays * DAY_MS;
  return !deadlinePassed && !askExpired;
}

/**
 * A game is stale when it is still open (not done, not trashed) but every one of its
 * scheduled times has already passed, so the user should mark it done or trash it.
 * A game with no scheduled times is never stale.
 */
export function isStale(game: Game, now: Date): boolean {
  const times = game.scheduledTimes ?? [];
  return !game.done
    && !game.trashed
    && times.length > 0
    && times.every(t => new Date(t).getTime() <= now.getTime());
}

export function getPartnerGameStates(
  partner: Partner,
  allGames: Game[],
  unansweredAskExpiryDays: number,
  excludeGameId?: string,
  now: Date = new Date()
): PartnerGameStates {
  const partnerAsks = allGames
    .filter(game => !game.trashed && !game.done && game.id !== excludeGameId)
    .flatMap(game => {
      const ask = game.asks.find(a => a.partnerId === partner.id);
      return ask ? [{ game, ask }] : [];
    });

  return {
    plannedStreams: partnerAsks
      .filter(({ game, ask }) => isCommitted(ask, game.scheduledTimes ?? []) && !isStale(game, now))
      .map(({ game }) => game),
    pendingAsks: partnerAsks
      .filter(({ game, ask }) => isAskPending(game, ask, now, unansweredAskExpiryDays))
      .map(({ game }) => game),
  };
}

/**
 * Whether the game is open (not done, trashed or stale; see `isStale`) and still has
 * fewer committed partners (see `committedAsks`) than `desiredPartners`.
 */
export function needsPartners(game: Game, now: Date): boolean {
  return !game.done
    && !game.trashed
    && !isStale(game, now)
    && committedAsks(game).length < game.desiredPartners;
}

/**
 * Whether the game is worth asking the partner about: it `needsPartners` and the
 * partner hasn't been asked about it yet.
 */
export function canAskPartnerAbout(game: Game, partnerId: string, now: Date): boolean {
  return !game.asks.some(ask => ask.partnerId === partnerId) && needsPartners(game, now);
}
