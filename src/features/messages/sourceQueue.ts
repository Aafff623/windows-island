import type { MessageSource } from "./messagePreview";

/** How one source looks right now; the queue only needs these three facts. */
export type SourceActivity = {
  running: boolean;
  pending: boolean;
  latestNotificationAt?: number | null;
};

export type SourceQueueEntry = {
  source: MessageSource;
  activity: SourceActivity;
  priority: 0 | 1 | 2;
};

/** The live sources, without the retired plugin-market placeholder. */
export const LIVE_SOURCES: readonly MessageSource[] = [
  "wechat", "qq", "qqMail", "gmail", "mail", "telegram", "dingtalk", "feishu", "wecom",
];

export function isLiveSource(source: MessageSource): boolean {
  return source !== "plugin";
}

/**
 * 0: running with something unread, 1: running quietly, 2: offline. A source we know
 * nothing about counts as offline rather than disappearing, so every live source stays
 * on the page and only its brightness changes.
 */
export function sourcePriority(activity: SourceActivity): 0 | 1 | 2 {
  if (!activity.running) return 2;
  return activity.pending ? 0 : 1;
}

/**
 * `baseOrder` is the user's stable order. Sorting happens inside that order: sources of the
 * same tier keep their relative places, and a source moving to another tier does not rewrite
 * the saved order.
 */
export function queueMessageSources(
  baseOrder: readonly MessageSource[],
  activity: Partial<Record<MessageSource, SourceActivity>>,
): SourceQueueEntry[] {
  const fallback: SourceActivity = { running: false, pending: false };
  return baseOrder
    .filter(isLiveSource)
    .map((source, index) => {
      const state = activity[source] ?? fallback;
      return { source, activity: state, priority: sourcePriority(state), index };
    })
    .sort((a, b) => a.priority - b.priority || a.index - b.index)
    .map(({ source, activity: state, priority }) => ({ source, activity: state, priority }));
}
