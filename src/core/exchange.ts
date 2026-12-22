/**
 * Trade Frontier v1.0 — Pure Item-for-Item Fixed-Ratio Barter Exchange.
 *
 * Strictly goods-for-goods (`0%` variance via `ITEM_DEFINITIONS[id].tradePoints`),
 * tier-gated by `townHallLevel >= unlockTownHallLevel` (`EXCHANGE_UNLOCK_TH_LEVEL = 2`).
 */

import {
  ALL_SEED_IDS,
  ALL_STORABLE_ITEM_IDS,
  ITEM_DEFINITIONS,
  SEED_DEFINITIONS,
  isItemUnlockedForTownHall,
  isSeedUnlockedForTownHall,
  isValidSeedItemId,
  isValidStorableItemId,
  type SeedItemId,
  type TradableItemId,
} from './items';
import type { RequestableItemId } from './apiTypes';

/** Mayors Directory, Visiting, "Looking For" & Neighbor Care work from TH1; Barter Exchange unlocks at Town Hall Lv.2 (`TH2`). */
export const EXCHANGE_UNLOCK_TH_LEVEL = 2;
export const EXCHANGE_UNLOCK_TOWN_HALL_LEVEL = EXCHANGE_UNLOCK_TH_LEVEL;
export const MAX_OPEN_EXCHANGE_OFFERS = 5;

/** Neighbor Care Package fair-gifting limits & mutual helper rewards (`TH1+`). */
export const NEIGHBOR_CARE_UNLOCK_TH_LEVEL = 1;
export const NEIGHBOR_CARE_DAILY_SEND_LIMIT = 5;
export const NEIGHBOR_CARE_HELPER_APPETITE_BONUS = 18;
export const NEIGHBOR_CARE_HELPER_BONUS_SEEDS = 2;

const NEIGHBOR_CARE_MAX_TP_BY_TH: readonly number[] = [
  0, 120, 160, 210, 260, 320, 380, 450, 520, 600, 700,
];

export const ALL_TRADABLE_ITEMS: readonly TradableItemId[] = ALL_STORABLE_ITEM_IDS;

export function tradePointsForItem(id: TradableItemId): number {
  return ITEM_DEFINITIONS[id].tradePoints;
}

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.floor(a));
  let y = Math.abs(Math.floor(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0 ? 1 : x;
}

export function exchangeStepForPair(
  offerGood: TradableItemId,
  wantGood: TradableItemId,
): { readonly offerStep: number; readonly wantStep: number } {
  const po = ITEM_DEFINITIONS[offerGood].tradePoints;
  const pw = ITEM_DEFINITIONS[wantGood].tradePoints;
  const g = gcd(po, pw);
  return {
    offerStep: pw / g,
    wantStep: po / g,
  };
}

export function computeAuthorizedWantQty(
  offerGood: TradableItemId,
  wantGood: TradableItemId,
  offerQty: number,
): number | null {
  if (offerGood === wantGood) return null;
  if (!Number.isSafeInteger(offerQty) || offerQty <= 0) return null;
  const { offerStep, wantStep } = exchangeStepForPair(offerGood, wantGood);
  if (offerQty % offerStep !== 0) return null;
  const want = (offerQty / offerStep) * wantStep;
  return Number.isSafeInteger(want) && want > 0 ? want : null;
}

export function isGoodUnlockedForExchange(
  good: unknown,
  townHallLevel: number,
): good is TradableItemId {
  if (!isValidStorableItemId(good)) return false;
  if (Math.floor(townHallLevel) < EXCHANGE_UNLOCK_TH_LEVEL) return false;
  return isItemUnlockedForTownHall(good, townHallLevel);
}

export function maxOpenOffersForTownHall(townHallLevel: number): number {
  return Math.floor(townHallLevel) >= EXCHANGE_UNLOCK_TH_LEVEL
    ? MAX_OPEN_EXCHANGE_OFFERS
    : 0;
}

export type ExchangeValidationCode =
  | 'EXCHANGE_LOCKED'
  | 'INVALID_GOOD'
  | 'SAME_GOOD'
  | 'GOOD_TIER_LOCKED'
  | 'INVALID_QUANTITY'
  | 'NON_AUTHORIZED_RATIO'
  | 'OPEN_OFFER_LIMIT_REACHED';

export interface ExchangeOfferValidationOk {
  readonly ok: true;
  readonly offerGood: TradableItemId;
  readonly wantGood: TradableItemId;
  readonly offerQty: number;
  readonly wantQty: number;
}

export interface ExchangeOfferValidationError {
  readonly ok: false;
  readonly code: ExchangeValidationCode;
  readonly message: string;
}

export type ExchangeOfferValidation =
  | ExchangeOfferValidationOk
  | ExchangeOfferValidationError;

export function validateCreateTradeOffer(params: {
  readonly sellerTownHallLevel: number;
  readonly currentOpenOffers: number;
  readonly offerGood: string;
  readonly wantGood: string;
  readonly offerQty: number;
  readonly wantQty?: number;
}): ExchangeOfferValidation {
  const {
    sellerTownHallLevel,
    currentOpenOffers,
    offerGood,
    wantGood,
    offerQty,
    wantQty,
  } = params;

  if (sellerTownHallLevel < EXCHANGE_UNLOCK_TH_LEVEL) {
    return {
      ok: false,
      code: 'EXCHANGE_LOCKED',
      message: `Barter Exchange unlocks at Town Hall Lv.${EXCHANGE_UNLOCK_TH_LEVEL}.`,
    };
  }
  if (!isValidStorableItemId(offerGood) || !isValidStorableItemId(wantGood)) {
    return {
      ok: false,
      code: 'INVALID_GOOD',
      message: 'Only valid storable goods can be bartered.',
    };
  }
  if (offerGood === wantGood) {
    return {
      ok: false,
      code: 'SAME_GOOD',
      message: 'Choose two different goods to barter.',
    };
  }
  if (
    !isGoodUnlockedForExchange(offerGood, sellerTownHallLevel) ||
    !isGoodUnlockedForExchange(wantGood, sellerTownHallLevel)
  ) {
    return {
      ok: false,
      code: 'GOOD_TIER_LOCKED',
      message: 'Both traded goods must be unlocked at your current Town Hall level.',
    };
  }
  if (currentOpenOffers >= MAX_OPEN_EXCHANGE_OFFERS) {
    return {
      ok: false,
      code: 'OPEN_OFFER_LIMIT_REACHED',
      message: `You can have at most ${MAX_OPEN_EXCHANGE_OFFERS} open offers at once.`,
    };
  }
  if (!Number.isSafeInteger(offerQty) || offerQty <= 0) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      message: 'Offer quantity must be a positive whole number.',
    };
  }

  const expectedWant = computeAuthorizedWantQty(offerGood, wantGood, offerQty);
  if (expectedWant === null || (wantQty !== undefined && wantQty !== expectedWant)) {
    const { offerStep, wantStep } = exchangeStepForPair(offerGood, wantGood);
    return {
      ok: false,
      code: 'NON_AUTHORIZED_RATIO',
      message: `Trades must match the fixed ratio ${offerStep} ${ITEM_DEFINITIONS[offerGood].displayName} = ${wantStep} ${ITEM_DEFINITIONS[wantGood].displayName}.`,
    };
  }

  return {
    ok: true,
    offerGood,
    wantGood,
    offerQty,
    wantQty: expectedWant,
  };
}

export function validateAcceptTradeOffer(params: {
  readonly buyerTownHallLevel: number;
  readonly offerGood: string;
  readonly wantGood: string;
  readonly offerQty: number;
  readonly wantQty: number;
}): ExchangeOfferValidation {
  const { buyerTownHallLevel, offerGood, wantGood, offerQty, wantQty } = params;
  if (buyerTownHallLevel < EXCHANGE_UNLOCK_TH_LEVEL) {
    return {
      ok: false,
      code: 'EXCHANGE_LOCKED',
      message: `Barter Exchange unlocks at Town Hall Lv.${EXCHANGE_UNLOCK_TH_LEVEL}.`,
    };
  }
  if (!isValidStorableItemId(offerGood) || !isValidStorableItemId(wantGood)) {
    return {
      ok: false,
      code: 'INVALID_GOOD',
      message: 'That offer contains an unrecognized item.',
    };
  }
  if (
    !isGoodUnlockedForExchange(offerGood, buyerTownHallLevel) ||
    !isGoodUnlockedForExchange(wantGood, buyerTownHallLevel)
  ) {
    return {
      ok: false,
      code: 'GOOD_TIER_LOCKED',
      message: 'Reach the required Town Hall level to unlock both goods before accepting.',
    };
  }
  const expectedWant = computeAuthorizedWantQty(offerGood, wantGood, offerQty);
  if (expectedWant === null || expectedWant !== wantQty) {
    return {
      ok: false,
      code: 'NON_AUTHORIZED_RATIO',
      message: 'Offer does not match the authorized fixed barter rate.',
    };
  }
  return {
    ok: true,
    offerGood,
    wantGood,
    offerQty,
    wantQty,
  };
}

export interface PartialAcceptValidationOk {
  readonly ok: true;
  readonly offerGood: TradableItemId;
  readonly wantGood: TradableItemId;
  readonly fillOfferQty: number;
  readonly fillWantQty: number;
  readonly remainingOfferQty: number;
  readonly remainingWantQty: number;
  readonly isFullFill: boolean;
}

export type PartialAcceptValidation =
  | PartialAcceptValidationOk
  | ExchangeOfferValidationError;

/**
 * Validates either a full fill (`requestedOfferQty === undefined` or `=== offerQty`)
 * or a partial unit-lot fill (`requestedOfferQty` is a positive multiple of `offerStep` `< offerQty`).
 */
export function validatePartialAcceptTradeOffer(params: {
  readonly buyerTownHallLevel: number;
  readonly offerGood: string;
  readonly wantGood: string;
  readonly offerQty: number;
  readonly wantQty: number;
  readonly requestedOfferQty?: number;
}): PartialAcceptValidation {
  const base = validateAcceptTradeOffer(params);
  if (!base.ok) return base;

  const fillOfferQty =
    params.requestedOfferQty === undefined ? base.offerQty : params.requestedOfferQty;
  if (
    !Number.isSafeInteger(fillOfferQty) ||
    fillOfferQty <= 0 ||
    fillOfferQty > base.offerQty
  ) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      message: `Fill quantity must be between 1 and ${base.offerQty}.`,
    };
  }

  const fillWantQty = computeAuthorizedWantQty(
    base.offerGood,
    base.wantGood,
    fillOfferQty,
  );
  if (fillWantQty === null || fillWantQty <= 0 || fillWantQty > base.wantQty) {
    const { offerStep, wantStep } = exchangeStepForPair(base.offerGood, base.wantGood);
    return {
      ok: false,
      code: 'NON_AUTHORIZED_RATIO',
      message: `Partial fills must step in lots of ${offerStep} ${ITEM_DEFINITIONS[base.offerGood].displayName} (${wantStep} ${ITEM_DEFINITIONS[base.wantGood].displayName}).`,
    };
  }

  const remainingOfferQty = base.offerQty - fillOfferQty;
  const remainingWantQty = base.wantQty - fillWantQty;
  return {
    ok: true,
    offerGood: base.offerGood,
    wantGood: base.wantGood,
    fillOfferQty,
    fillWantQty,
    remainingOfferQty,
    remainingWantQty,
    isFullFill: remainingOfferQty === 0,
  };
}

// ---------------------------------------------------------------------------
// Neighbor "Looking For" & Daily Care Package Pure Helpers (`TH1+`)
// ---------------------------------------------------------------------------

export function isRequestableItemId(value: unknown): value is RequestableItemId {
  return isValidStorableItemId(value) || isValidSeedItemId(value);
}

export function isRequestableItemSeed(itemId: RequestableItemId): itemId is SeedItemId {
  return isValidSeedItemId(itemId);
}

export function requestableItemDisplayName(itemId: RequestableItemId): string {
  if (isValidSeedItemId(itemId)) {
    return SEED_DEFINITIONS[itemId].displayName;
  }
  return ITEM_DEFINITIONS[itemId].displayName;
}

export function requestableItemTradePoints(itemId: RequestableItemId): number {
  if (isValidSeedItemId(itemId)) {
    return Math.max(1, SEED_DEFINITIONS[itemId].seedTradePoints);
  }
  return Math.max(1, ITEM_DEFINITIONS[itemId].tradePoints);
}

export function isRequestableItemUnlockedForTownHall(
  itemId: unknown,
  townHallLevel: number,
): itemId is RequestableItemId {
  const th = Math.max(1, Math.floor(townHallLevel));
  if (isValidSeedItemId(itemId)) {
    return isSeedUnlockedForTownHall(itemId, th);
  }
  if (isValidStorableItemId(itemId)) {
    return isItemUnlockedForTownHall(itemId, th);
  }
  return false;
}

export function unlockedRequestableItemsForTownHall(
  townHallLevel: number,
): readonly RequestableItemId[] {
  const th = Math.max(1, Math.floor(townHallLevel));
  const seeds = ALL_SEED_IDS.filter((id) => isSeedUnlockedForTownHall(id, th));
  const goods = ALL_STORABLE_ITEM_IDS.filter((id) => isItemUnlockedForTownHall(id, th));
  return [...seeds, ...goods];
}

export function maxNeighborCareTradePointsForTownHall(townHallLevel: number): number {
  const th = Math.max(1, Math.min(10, Math.floor(townHallLevel)));
  return NEIGHBOR_CARE_MAX_TP_BY_TH[th] ?? 120;
}

/**
 * Maximum single daily Care Package quantity of `itemId` between two neighbors
 * (calibrated to the lower of sender/recipient TH level so alt accounts cannot dump
 * massive late-game stockpiles into a brand-new TH1 village, while still guaranteeing
 * at least `1` unit for any unlocked item/dish).
 */
export function maxNeighborCareQuantityForItem(
  itemId: RequestableItemId,
  senderTownHallLevel: number,
  recipientTownHallLevel: number,
): number {
  const effectiveTh = Math.max(
    1,
    Math.min(Math.floor(senderTownHallLevel), Math.floor(recipientTownHallLevel)),
  );
  const maxTp = maxNeighborCareTradePointsForTownHall(effectiveTh);
  const unitTp = requestableItemTradePoints(itemId);
  const rawMax = Math.max(1, Math.floor(maxTp / unitTp));
  if (isValidSeedItemId(itemId)) {
    return Math.min(12, rawMax);
  }
  return Math.min(100, rawMax);
}

export type NeighborCareValidationCode =
  | 'INVALID_ITEM'
  | 'ITEM_TIER_LOCKED'
  | 'INVALID_QUANTITY'
  | 'QUANTITY_EXCEEDS_CARE_CAP'
  | 'SELF_CARE_FORBIDDEN';

export type NeighborCareValidation =
  | {
      readonly ok: true;
      readonly itemId: RequestableItemId;
      readonly isSeed: boolean;
      readonly quantity: number;
      readonly maxQuantity: number;
    }
  | {
      readonly ok: false;
      readonly code: NeighborCareValidationCode;
      readonly message: string;
    };

export function validateNeighborCarePackage(params: {
  readonly senderAccountId: string;
  readonly recipientAccountId: string;
  readonly senderTownHallLevel: number;
  readonly recipientTownHallLevel: number;
  readonly itemId: unknown;
  readonly quantity: number;
}): NeighborCareValidation {
  if (params.senderAccountId === params.recipientAccountId) {
    return {
      ok: false,
      code: 'SELF_CARE_FORBIDDEN',
      message: 'You cannot send a care package to your own town.',
    };
  }
  if (!isRequestableItemId(params.itemId)) {
    return {
      ok: false,
      code: 'INVALID_ITEM',
      message: 'Select a valid homestead resource, dish, or seed pouch.',
    };
  }
  if (
    !isRequestableItemUnlockedForTownHall(params.itemId, params.senderTownHallLevel) ||
    !isRequestableItemUnlockedForTownHall(params.itemId, params.recipientTownHallLevel)
  ) {
    return {
      ok: false,
      code: 'ITEM_TIER_LOCKED',
      message: 'Both towns must have unlocked this item at their current Town Hall level.',
    };
  }
  if (!Number.isSafeInteger(params.quantity) || params.quantity <= 0) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      message: 'Care package quantity must be a positive whole number.',
    };
  }
  const maxQuantity = maxNeighborCareQuantityForItem(
    params.itemId,
    params.senderTownHallLevel,
    params.recipientTownHallLevel,
  );
  if (params.quantity > maxQuantity) {
    return {
      ok: false,
      code: 'QUANTITY_EXCEEDS_CARE_CAP',
      message: `Daily care packages can send at most ${maxQuantity} ${requestableItemDisplayName(params.itemId)}.`,
    };
  }
  return {
    ok: true,
    itemId: params.itemId,
    isSeed: isValidSeedItemId(params.itemId),
    quantity: params.quantity,
    maxQuantity,
  };
}
