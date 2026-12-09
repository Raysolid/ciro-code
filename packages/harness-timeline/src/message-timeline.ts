import type { ChatMessage } from './chat-message.js';
import type {
  HarnessMode,
  PlanQuestionAnswer,
  PlanQuestionItem,
  PlanTodoItem,
  SubagentType,
} from '@ciro-code/harness-shared';
import {
  parseShellIdFromText,
  textLooksLikeBackgroundShell,
} from '@ciro-code/harness-shared';
import type {
  TimelineItem,
  TextTimelineItem,
  ThoughtTimelineItem,
  ToolTimelineItem,
  ModeSuggestTimelineItem,
  AskQuestionTimelineItem,
  PlanTimelineItem,
} from './types.js';
import {
  planCardOverview,
  parseAskQuestionPreview,
  planTitleFromMarkdown,
  resolvePlanTitle,
} from './types.js';
import { isShellMetaPreview, SHELL_OUTPUT_PREVIEW_MAX } from '@ciro-code/harness-shared';
import { shellToolTitle } from './shell-highlight.js';
import { isShellTool } from './tool-label.js';

export function updateMessage(
  prev: ChatMessage[],
  messageId: string,
  updater: (m: ChatMessage) => ChatMessage,
): ChatMessage[] {
  return prev.map((m) => (m.id === messageId ? updater(m) : m));
}

export function contentFromTimeline(timeline: TimelineItem[] | undefined): string {
  if (!timeline?.length) return '';
  return timeline
    .filter((i): i is TextTimelineItem => i.kind === 'text')
    .map((i) => i.text)
    .join('');
}

export function patchTimeline(
  prev: ChatMessage[],
  messageId: string,
  patch: (timeline: TimelineItem[]) => TimelineItem[],
  opts?: { syncContent?: boolean },
): ChatMessage[] {
  return updateMessage(prev, messageId, (m) => {
    const timeline = patch(m.timeline ? [...m.timeline] : []);
    if (opts?.syncContent) {
      return { ...m, timeline, content: contentFromTimeline(timeline) };
    }
    return { ...m, timeline };
  });
}

export function appendTimelineItem(
  prev: ChatMessage[],
  messageId: string,
  item: TimelineItem,
): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) => [...tl, item]);
}

/** tool / thinking / diff 到来时封闭当前 text 分段 */
export function endActiveText(prev: ChatMessage[], messageId: string): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) =>
    tl.map((item) => {
      if (item.kind !== 'text' || item.ended) return item;
      return { ...item, ended: true };
    }),
  );
}

export function upsertThoughtDelta(
  prev: ChatMessage[],
  messageId: string,
  delta: string,
  now = Date.now(),
): ChatMessage[] {
  let next = endActiveText(prev, messageId);
  return patchTimeline(next, messageId, (tl) => {
    const idx = tl.findIndex((i) => i.kind === 'thought' && !i.ended);
    if (idx >= 0) {
      const cur = tl[idx] as ThoughtTimelineItem;
      const copy = [...tl];
      copy[idx] = { ...cur, text: cur.text + delta };
      return copy;
    }
    const thought: ThoughtTimelineItem = {
      kind: 'thought',
      id: `thought-${messageId}-${now}`,
      text: delta,
      startedAt: now,
    };
    return [...tl, thought];
  });
}

function closeThoughtItem(item: ThoughtTimelineItem, now: number): ThoughtTimelineItem {
  if (item.ended) return item;
  return {
    ...item,
    ended: true,
    durationSec: Math.max(1, Math.round((now - item.startedAt) / 1000)),
  };
}

/** token / tool / complete 时冻结 Thought 时长 */
export function endActiveThought(
  prev: ChatMessage[],
  messageId: string,
  now = Date.now(),
): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) =>
    tl.map((item) => (item.kind === 'thought' ? closeThoughtItem(item, now) : item)),
  );
}

/** 仅 abort/settle：封口思考与正文，收掉 running 工具，跳过未答提问 */
export function abortInFlightTimeline(
  timeline: TimelineItem[] | undefined,
  now = Date.now(),
): TimelineItem[] | undefined {
  if (!timeline?.length) return timeline;
  return timeline.map((item) => {
    if (item.kind === 'thought') return closeThoughtItem(item, now);
    if (item.kind === 'text' && !item.ended) return { ...item, ended: true };
    // 后台 bash / run_in_background 子代理不随回合收口；等 settle 回调或轮询收尾
    if (item.kind === 'tool' && item.status === 'running') {
      if (item.background) return item;
      return { ...item, status: 'done' };
    }
    if (item.kind === 'subagent' && item.status === 'running') {
      if (item.background) return item;
      return { ...item, status: 'stopped' };
    }
    if (item.kind === 'ask_question' && item.status === 'pending') {
      return { ...item, status: 'skipped' };
    }
    if (item.kind === 'mode_suggest' && item.status === 'pending') {
      return { ...item, status: 'skipped' };
    }
    return item;
  });
}

/** 流式 token → text part；同步 message.content */
export function upsertTextDelta(
  prev: ChatMessage[],
  messageId: string,
  delta: string,
  now = Date.now(),
): ChatMessage[] {
  let next = endActiveThought(prev, messageId, now);
  return patchTimeline(
    next,
    messageId,
    (tl) => {
      const idx = tl.findIndex((i) => i.kind === 'text' && !i.ended);
      if (idx >= 0) {
        const cur = tl[idx] as TextTimelineItem;
        const copy = [...tl];
        copy[idx] = { ...cur, text: cur.text + delta };
        return copy;
      }
      const textItem: TextTimelineItem = {
        kind: 'text',
        id: `text-${messageId}-${now}`,
        text: delta,
      };
      return [...tl, textItem];
    },
    { syncContent: true },
  );
}

export function upsertToolStart(
  prev: ChatMessage[],
  messageId: string,
  tool: {
    toolCallId: string;
    toolName: string;
    toolLabel?: string;
    toolInput?: Record<string, unknown>;
  },
): ChatMessage[] {
  let next = endActiveText(prev, messageId);
  next = endActiveThought(next, messageId);
  return patchTimeline(next, messageId, (tl) => {
    const existing = tl.findIndex((i) => i.kind === 'tool' && i.id === tool.toolCallId);
    const item: ToolTimelineItem = {
      kind: 'tool',
      id: tool.toolCallId,
      toolName: tool.toolName,
      ...(tool.toolLabel?.trim() ? { toolLabel: tool.toolLabel.trim() } : {}),
      status: 'running',
      toolInput: tool.toolInput,
    };
    if (existing >= 0) {
      const copy = [...tl];
      const prevItem = tl[existing] as ToolTimelineItem;
      copy[existing] = {
        ...item,
        preview: prevItem.preview,
        toolLabel: item.toolLabel ?? prevItem.toolLabel,
      };
      return copy;
    }
    return [...tl, item];
  });
}

export function upsertToolResult(
  prev: ChatMessage[],
  messageId: string,
  tool: {
    toolCallId: string;
    toolName?: string;
    resultPreview?: string;
    isError?: boolean;
    background?: boolean;
    shellId?: string;
    startedAt?: number;
  },
): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) => {
    const idx = tl.findIndex((i) => i.kind === 'tool' && i.id === tool.toolCallId);
    const background = tool.background === true;
    if (idx < 0) {
      const item: ToolTimelineItem = {
        kind: 'tool',
        id: tool.toolCallId,
        toolName: tool.toolName ?? 'tool',
        status: background ? 'running' : tool.isError ? 'error' : 'done',
        preview: tool.resultPreview,
        background: background || undefined,
        shellId: tool.shellId,
        startedAt: background ? tool.startedAt : undefined,
      };
      return [...tl, item];
    }
    const cur = tl[idx] as ToolTimelineItem;
    const copy = [...tl];
    // 已在后台 running 时，二次 result 若仍是后台快照（或空预览），勿降级成 done
    if (!background && cur.background && cur.status === 'running') {
      const incoming = tool.resultPreview ?? '';
      if (!incoming || /\[background\]/i.test(incoming)) {
        copy[idx] = {
          ...cur,
          preview: incoming || cur.preview,
          toolName: tool.toolName ?? cur.toolName,
          shellId: tool.shellId ?? cur.shellId,
        };
        return copy;
      }
    }
    copy[idx] = {
      ...cur,
      status: background ? 'running' : tool.isError ? 'error' : 'done',
      preview: tool.resultPreview ?? cur.preview,
      toolName: tool.toolName ?? cur.toolName,
      background: background ? true : undefined,
      shellId: tool.shellId ?? cur.shellId,
      startedAt: background ? cur.startedAt ?? tool.startedAt : cur.startedAt,
    };
    return copy;
  });
}

export function upsertDiffItem(
  prev: ChatMessage[],
  messageId: string,
  item: Extract<TimelineItem, { kind: 'diff' }>,
): ChatMessage[] {
  let next = endActiveText(prev, messageId);
  next = endActiveThought(next, messageId);
  return patchTimeline(next, messageId, (tl) => {
    // 仅按 toolCallId / id 更新；禁止按 path 覆盖——同轮多次 write/edit 同文件时
    // 后一次小 diff 会吃掉前一次完整改动（TUI/Web 只剩 +0 -1 之类）。
    const idx =
      item.toolCallId != null
        ? tl.findIndex((i) => i.kind === 'diff' && i.toolCallId === item.toolCallId)
        : tl.findIndex((i) => i.kind === 'diff' && i.id === item.id);
    if (idx >= 0) {
      const copy = [...tl];
      copy[idx] = item;
      return copy;
    }
    return [...tl, item];
  });
}

export function setWorkedFor(
  prev: ChatMessage[],
  messageId: string,
  workedMs: number,
  stopped = false,
): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) => {
    const without = tl.filter((i) => i.kind !== 'worked');
    return [
      ...without,
      { kind: 'worked', id: `worked-${messageId}`, workedMs, stopped },
    ];
  });
}

export function upsertModeSuggest(
  prev: ChatMessage[],
  messageId: string,
  payload: {
    suggestId: string;
    suggestedMode: HarnessMode;
    currentMode: HarnessMode;
    reason: string;
  },
  now = Date.now(),
): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) => {
    if (tl.some((i) => i.kind === 'mode_suggest' && i.id === payload.suggestId)) return tl;
    const item: ModeSuggestTimelineItem = {
      kind: 'mode_suggest',
      id: payload.suggestId,
      suggestedMode: payload.suggestedMode,
      currentMode: payload.currentMode,
      reason: payload.reason,
      status: 'pending',
      startedAt: now,
    };
    return [...tl, item];
  });
}

export function resolveModeSuggest(
  prev: ChatMessage[],
  messageId: string,
  suggestId: string,
  status: 'skipped' | 'switched',
): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) =>
    tl.map((item) => {
      if (item.kind !== 'mode_suggest' || item.id !== suggestId) return item;
      if (item.status !== 'pending') return item;
      return { ...item, status };
    }),
  );
}

export function upsertAskQuestion(
  prev: ChatMessage[],
  messageId: string,
  payload: { questionId: string; questions: PlanQuestionItem[] },
): ChatMessage[] {
  const already = prev
    .find((m) => m.id === messageId)
    ?.timeline?.some((i) => i.kind === 'ask_question' && i.id === payload.questionId);
  if (already) return prev;
  let next = endActiveText(prev, messageId);
  next = endActiveThought(next, messageId);
  return patchTimeline(next, messageId, (tl) => [
    ...tl,
    {
      kind: 'ask_question',
      id: payload.questionId,
      questions: payload.questions,
      status: 'pending',
    },
  ]);
}

export function resolveAskQuestion(
  prev: ChatMessage[],
  messageId: string,
  questionId: string,
  status: 'answered' | 'skipped',
  answers?: PlanQuestionAnswer[],
): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) => {
    let idx = tl.findIndex((i) => i.kind === 'ask_question' && i.id === questionId);
    if (idx < 0) {
      for (let i = tl.length - 1; i >= 0; i -= 1) {
        const it = tl[i]!;
        if (it.kind === 'ask_question' && it.status === 'pending') {
          idx = i;
          break;
        }
      }
    }
    if (idx < 0) return tl;
    const item = tl[idx] as AskQuestionTimelineItem;
    const copy = [...tl];
    copy[idx] = { ...item, status, answers: answers ?? item.answers };
    return copy;
  });
}

export function applyAskQuestionToolPreview(
  prev: ChatMessage[],
  messageId: string,
  preview?: string,
): ChatMessage[] {
  const parsed = parseAskQuestionPreview(preview);
  return patchTimeline(prev, messageId, (tl) => {
    let pending = -1;
    let any = -1;
    for (let i = tl.length - 1; i >= 0; i -= 1) {
      const it = tl[i]!;
      if (it.kind !== 'ask_question') continue;
      if (any < 0) any = i;
      if (pending < 0 && it.status === 'pending') pending = i;
      if (pending >= 0 && any >= 0) break;
    }
    const idx = pending >= 0 ? pending : any;
    if (idx < 0) return tl;
    const item = tl[idx] as AskQuestionTimelineItem;
    if (parsed.skipped) {
      const copy = [...tl];
      copy[idx] = { ...item, status: 'skipped' };
      return copy;
    }
    if (!parsed.answers?.length) return tl;
    const copy = [...tl];
    copy[idx] = { ...item, status: 'answered', answers: parsed.answers };
    return copy;
  });
}

export function upsertPlanItem(
  prev: ChatMessage[],
  messageId: string,
  payload: {
    planId: string;
    title: string;
    markdown: string;
    confirmedAt?: number;
    todos?: PlanTodoItem[];
  },
): ChatMessage[] {
  const hostId =
    prev.find((m) => m.timeline?.some((i) => i.kind === 'plan' && i.planId === payload.planId))
      ?.id ?? messageId;
  return patchTimeline(prev, hostId, (tl) => {
    const overview = planCardOverview(payload.markdown);
    const todos = payload.todos;
    const status: PlanTimelineItem['status'] = payload.confirmedAt ? 'confirmed' : 'pending';
    const resolvedTitle = resolvePlanTitle(
      payload.title,
      planTitleFromMarkdown(payload.markdown),
    );
    const existing = tl.findIndex((i) => i.kind === 'plan' && i.planId === payload.planId);
    if (existing >= 0) {
      return tl.map((item, idx) => {
        if (idx !== existing || item.kind !== 'plan') return item;
        return {
          ...item,
          title: resolvePlanTitle(payload.title, planTitleFromMarkdown(payload.markdown), item.title),
          overview: overview || item.overview,
          ...(todos != null ? { todos } : {}),
          status: status === 'confirmed' ? 'confirmed' : item.status,
        };
      });
    }
    const item: PlanTimelineItem = {
      kind: 'plan',
      id: `plan-${payload.planId}`,
      planId: payload.planId,
      title: resolvedTitle,
      overview,
      ...(todos != null && todos.length > 0 ? { todos } : {}),
      status,
    };
    return [...tl, item];
  });
}

/** 按 planId 标记所有消息中的计划卡片为已确认 */
export function confirmPlanInMessages(prev: ChatMessage[], planId: string): ChatMessage[] {
  return prev.map((m) => {
    if (!m.timeline?.some((i) => i.kind === 'plan' && i.planId === planId)) return m;
    return {
      ...m,
      timeline: m.timeline.map((item) =>
        item.kind === 'plan' && item.planId === planId
          ? { ...item, status: 'confirmed' as const }
          : item,
      ),
    };
  });
}

export function upsertSubagentItem(
  prev: ChatMessage[],
  messageId: string,
  payload: {
    taskId: string;
    title?: string;
    subagentType?: SubagentType;
    status: 'running' | 'completed' | 'failed' | 'stopped';
    progressText?: string;
    reason?: string;
    error?: string;
    background?: boolean;
  },
): ChatMessage[] {
  return patchTimeline(prev, messageId, (tl) => {
    const existing = tl.findIndex(
      (i) => i.kind === 'subagent' && i.taskId === payload.taskId,
    );
    if (existing >= 0) {
      return tl.map((item, idx) => {
        if (idx !== existing || item.kind !== 'subagent') return item;
        const terminal =
          payload.status === 'completed' ||
          payload.status === 'failed' ||
          payload.status === 'stopped';
        return {
          ...item,
          title: payload.title ?? item.title,
          status: payload.status,
          progressText: payload.progressText ?? item.progressText,
          reason: payload.reason ?? item.reason,
          error: payload.error ?? item.error,
          // 终态清掉 background，避免任务列表/卡片仍当“进行中”
          background: terminal
            ? undefined
            : (payload.background ?? item.background),
        };
      });
    }
    const item: import('./types.js').SubagentTimelineItem = {
      kind: 'subagent',
      id: `subagent-${payload.taskId}`,
      taskId: payload.taskId,
      title: payload.title || 'Explore',
      subagentType: payload.subagentType ?? 'explore',
      status: payload.status,
      progressText: payload.progressText,
      reason: payload.reason,
      error: payload.error,
      ...(payload.background ? { background: true } : {}),
    };
    return [...tl, item];
  });
}

/**
 * Resume：把 listSubagents meta 回填到已有 Task→subagent 占位（保持时间线顺序）。
 * 无占位时丢弃未匹配 meta（不做挂尾兜底）。
 */
export function mergeSubagentMetasOnResume(
  messages: ChatMessage[],
  metas: Array<{
    taskId: string;
    title: string;
    subagentType?: SubagentType;
    status: 'running' | 'completed' | 'failed' | 'stopped';
    createdAt: number;
    error?: string;
    reason?: string;
    background?: boolean;
  }>,
): ChatMessage[] {
  if (metas.length === 0) return messages;

  type Slot = { msgIdx: number; itemIdx: number; title: string; taskId: string };
  const slots: Slot[] = [];
  messages.forEach((m, msgIdx) => {
    m.timeline?.forEach((item, itemIdx) => {
      if (item.kind === 'subagent') {
        slots.push({ msgIdx, itemIdx, title: item.title, taskId: item.taskId });
      }
    });
  });

  const sorted = [...metas].sort((a, b) => a.createdAt - b.createdAt);
  const remaining = [...sorted];
  const next = messages.map((m) => ({
    ...m,
    timeline: m.timeline ? [...m.timeline] : undefined,
  }));

  const takeMeta = (slot: Slot) => {
    const byId = remaining.findIndex((m) => m.taskId === slot.taskId);
    if (byId >= 0) return remaining.splice(byId, 1)[0]!;
    const byTitle = remaining.findIndex((m) => m.title === slot.title);
    if (byTitle >= 0) return remaining.splice(byTitle, 1)[0]!;
    return remaining.shift();
  };

  for (const slot of slots) {
    const meta = takeMeta(slot);
    if (!meta) continue;
    const tl = next[slot.msgIdx]!.timeline;
    if (!tl) continue;
    const item = tl[slot.itemIdx];
    if (!item || item.kind !== 'subagent') continue;
    tl[slot.itemIdx] = {
      ...item,
      id: `subagent-${meta.taskId}`,
      taskId: meta.taskId,
      title: meta.title || item.title,
      subagentType: meta.subagentType ?? item.subagentType,
      status: meta.status,
      error: meta.error ?? item.error,
      reason: meta.reason ?? item.reason,
      background: meta.background ?? item.background,
    };
  }

  // 仅回填已有 Task→subagent 占位；无 slot 时丢弃未匹配 meta（不做挂尾兜底）
  return next;
}

export function messageHasTimelineContent(m: ChatMessage): boolean {
  return Boolean(m.content.trim() || (m.timeline && m.timeline.length > 0));
}

export interface BackgroundTaskRow {
  id: string;
  kind: 'shell' | 'subagent';
  label: string;
}

function shellIdFromToolItem(item: ToolTimelineItem): string | undefined {
  if (item.shellId) return item.shellId;
  return parseShellIdFromText(item.preview ?? '');
}

function shellOutputPreview(
  snap: { stdout?: string; stderr?: string },
  maxChars = SHELL_OUTPUT_PREVIEW_MAX,
): string {
  const raw = [snap.stdout, snap.stderr].filter(Boolean).join('\n');
  if (raw.length <= maxChars) return raw;
  return raw.slice(raw.length - maxChars);
}

/**
 * 用 registry 快照对齐时间线（含 running live preview）：
 * - 仍 running → 回写 preview；仅已是后台 / 已有 shellId / 误收口恢复时设 background
 * - 已结束 → done/error 并清 background
 * 无变化时返回原数组。
 */
export function applySettledBackgroundShells(
  messages: ChatMessage[],
  shells: Array<{
    shellId: string;
    status: string;
    stdout?: string;
    stderr?: string;
    toolCallId?: string;
    command?: string;
  }>,
): ChatMessage[] {
  if (shells.length === 0) return messages;
  const byId = new Map(shells.map((shell) => [shell.shellId, shell]));
  const byToolCall = new Map(
    shells.filter((s) => s.toolCallId).map((s) => [s.toolCallId!, s]),
  );
  let changed = false;
  const next = messages.map((message) => {
    if (!message.timeline) return message;
    let timelineChanged = false;
    const timeline = message.timeline.map((item) => {
      if (item.kind !== 'tool') return item;
      const shellId = shellIdFromToolItem(item);
      const snap =
        (shellId ? byId.get(shellId) : undefined) ?? byToolCall.get(item.id);
      if (!snap) return item;
      if (snap.status === 'running') {
        const live = shellOutputPreview(snap);
        // 前台 block_until 等待：可挂 shellId + preview，但不进「任务 N」
        const asBackground =
          item.background === true ||
          item.shellId != null ||
          item.status !== 'running';
        // 有真实输出用 live；否则丢掉 [background]/shellId 元数据，让命令卡显示 …
        const nextPreview = live
          ? live
          : isShellMetaPreview(item.preview)
            ? ''
            : (item.preview ?? '');
        if (
          item.status === 'running' &&
          item.shellId === snap.shellId &&
          Boolean(item.background) === asBackground &&
          (item.preview ?? '') === nextPreview
        ) {
          return item;
        }
        changed = true;
        timelineChanged = true;
        return {
          ...item,
          status: 'running' as const,
          shellId: snap.shellId,
          background: asBackground ? true : undefined,
          preview: nextPreview || undefined,
        };
      }
      // 已结束：只收口明确关联该 shell、或仍标着 background/running 的卡
      const linked =
        item.shellId === snap.shellId ||
        shellId === snap.shellId ||
        item.background === true ||
        item.status === 'running';
      if (!linked) return item;
      const settledPreview = shellOutputPreview(snap) || item.preview;
      if (
        item.status !== 'running' &&
        !item.background &&
        item.shellId === snap.shellId &&
        item.preview === settledPreview
      ) {
        return item;
      }
      changed = true;
      timelineChanged = true;
      return {
        ...item,
        status: snap.status === 'completed' ? ('done' as const) : ('error' as const),
        background: undefined,
        shellId: snap.shellId,
        preview: settledPreview,
      };
    });
    return timelineChanged ? { ...message, timeline } : message;
  });
  return changed ? next : messages;
}

/** 消息里是否出现过后台 shell（含仅 preview 带 shellId 的情况），供轮询门闩。 */
export function messagesMayHaveBackgroundShells(messages: ChatMessage[]): boolean {
  for (const message of messages) {
    for (const item of message.timeline ?? []) {
      if (item.kind !== 'tool') continue;
      if (item.background || item.shellId) return true;
      if (typeof item.preview === 'string' && textLooksLikeBackgroundShell(item.preview)) {
        return true;
      }
      if (item.status === 'running' && isShellTool(item.toolName)) return true;
    }
  }
  return false;
}

/** 乐观停止：立刻从「任务 N」列表拿掉，不等 API/轮询。 */
export function markBackgroundTaskStopped(
  messages: ChatMessage[],
  task: { id: string; kind: 'shell' | 'subagent' },
): ChatMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    if (!message.timeline) return message;
    let timelineChanged = false;
    const timeline = message.timeline.map((item) => {
      if (task.kind === 'shell' && item.kind === 'tool' && item.shellId === task.id) {
        changed = true;
        timelineChanged = true;
        return {
          ...item,
          status: 'done' as const,
          background: undefined,
        };
      }
      if (task.kind === 'subagent' && item.kind === 'subagent' && item.taskId === task.id) {
        changed = true;
        timelineChanged = true;
        return {
          ...item,
          status: 'stopped' as const,
          background: undefined,
        };
      }
      return item;
    });
    return timelineChanged ? { ...message, timeline } : message;
  });
  return changed ? next : messages;
}

/** 仍在后台、且不挡住当前回合的 bash 与子代理。 */
export function listRunningBackgroundTasks(messages: ChatMessage[]): BackgroundTaskRow[] {
  const rows: BackgroundTaskRow[] = [];
  for (const message of messages) {
    for (const item of message.timeline ?? []) {
      if (item.kind === 'tool' && item.status === 'running' && item.background && item.shellId) {
        rows.push({
          id: item.shellId,
          kind: 'shell',
          label: shellToolTitle(item.toolInput, item.toolName),
        });
      } else if (item.kind === 'subagent' && item.background && item.status === 'running') {
        rows.push({
          id: item.taskId,
          kind: 'subagent',
          label: item.title.trim() || item.subagentType,
        });
      }
    }
  }
  return rows;
}
