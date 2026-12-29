import { BadRequestException } from '@nestjs/common';
import { evenKeys, keyBetween } from './fractional-index';

export interface Sibling {
  id: string;
  position: string;
}

export interface PositionPlan {
  position: string;
  /** Present only when siblings had to be re-keyed first (two items shared a position). */
  rebalanced: Sibling[];
}

// Same tie-break everywhere: position first, then id, so every client agrees on the order
// even if two concurrent moves produced the same key.
export const ORDER = [{ position: 'asc' as const }, { id: 'asc' as const }];

/**
 * Where does an item go? `siblings` are the other items of the list, already sorted.
 * `afterId` puts it right after that sibling, `beforeId` right before it, neither means "at the end".
 */
export function planPosition(
  siblings: Sibling[],
  anchor: { beforeId?: string; afterId?: string },
): PositionPlan {
  if (anchor.beforeId && anchor.afterId) {
    throw new BadRequestException('Send beforeId or afterId, not both');
  }
  const anchorId = anchor.beforeId ?? anchor.afterId;
  const place = (list: Sibling[]) => {
    if (!anchorId) return { prev: list.length ? list[list.length - 1] : null, next: null };
    const i = list.findIndex((s) => s.id === anchorId);
    if (i === -1) throw new BadRequestException('beforeId/afterId must be an item in the same list');
    return anchor.afterId
      ? { prev: list[i], next: list[i + 1] ?? null }
      : { prev: list[i - 1] ?? null, next: list[i] };
  };

  let list = siblings;
  let rebalanced: Sibling[] = [];
  let { prev, next } = place(list);
  if (prev && next && prev.position >= next.position) {
    // Equal (or inverted) neighbours: re-key the whole list once, then retry.
    const keys = evenKeys(list.length);
    list = list.map((s, i) => ({ id: s.id, position: keys[i] }));
    rebalanced = list.filter((s, i) => s.position !== siblings[i].position);
    ({ prev, next } = place(list));
  }
  return { position: keyBetween(prev?.position ?? null, next?.position ?? null), rebalanced };
}
