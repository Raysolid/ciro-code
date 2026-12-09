import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './chat-message.js';
import {
  applySettledBackgroundShells,
  contentFromTimeline,
  listRunningBackgroundTasks,
  upsertAskQuestion,
  upsertSubagentItem,
  upsertTextDelta,
  upsertThoughtDelta,
  upsertToolResult,
  upsertToolStart,
} from './message-timeline.js';

function assistant(id = 'a1'): ChatMessage[] {
  return [{ id, role: 'assistant', content: '', status: 'streaming', timeline: [] }];
}

describe('message-timeline interleaved parts', () => {
  it('thinking → token → tool → token → tool → token keeps order and content', () => {
    const id = 'a1';
    let msgs = assistant(id);
    msgs = upsertThoughtDelta(msgs, id, 'plan…', 1000);
    msgs = upsertTextDelta(msgs, id, '先看结构。', 2000);
    msgs = upsertToolStart(msgs, id, {
      toolCallId: 't1',
      toolName: 'read',
      toolInput: { path: 'README.md' },
    });
    msgs = upsertToolResult(msgs, id, { toolCallId: 't1', resultPreview: 'ok' });
    msgs = upsertTextDelta(msgs, id, '再看源码。', 3000);
    msgs = upsertToolStart(msgs, id, {
      toolCallId: 't2',
      toolName: 'list_files',
      toolInput: { path: 'src' },
    });
    msgs = upsertToolResult(msgs, id, { toolCallId: 't2' });
    msgs = upsertTextDelta(msgs, id, '完成简介。', 4000);

    const m = msgs[0]!;
    const kinds = (m.timeline ?? []).map((i) => i.kind);
    expect(kinds).toEqual(['thought', 'text', 'tool', 'text', 'tool', 'text']);
    expect(m.content).toBe('先看结构。再看源码。完成简介。');
    expect(contentFromTimeline(m.timeline)).toBe(m.content);

    const texts = (m.timeline ?? []).filter((i) => i.kind === 'text');
    expect(texts).toHaveLength(3);
    expect(texts[0]).toMatchObject({ text: '先看结构。', ended: true });
    expect(texts[1]).toMatchObject({ text: '再看源码。', ended: true });
    expect(texts[2]).toMatchObject({ text: '完成简介。' });
    expect((texts[2] as { ended?: boolean }).ended).toBeFalsy();
  });

  it('continues open text segment across token deltas', () => {
    const id = 'a1';
    let msgs = assistant(id);
    msgs = upsertTextDelta(msgs, id, 'Hello', 1);
    msgs = upsertTextDelta(msgs, id, ' world', 2);
    const m = msgs[0]!;
    expect(m.timeline).toHaveLength(1);
    expect(m.timeline![0]).toMatchObject({ kind: 'text', text: 'Hello world' });
    expect(m.content).toBe('Hello world');
  });

  it('keeps other message object identity when upserting one assistant (O2)', () => {
    const user: ChatMessage = {
      id: 'u1',
      role: 'user',
      content: 'hi',
      status: 'completed',
    };
    const hist: ChatMessage = {
      id: 'a0',
      role: 'assistant',
      content: 'old',
      status: 'completed',
      timeline: [{ kind: 'text', id: 't0', text: 'old', ended: true }],
    };
    const live: ChatMessage = {
      id: 'a1',
      role: 'assistant',
      content: '',
      status: 'streaming',
      timeline: [],
    };
    let msgs = [user, hist, live];
    msgs = upsertTextDelta(msgs, 'a1', 'x', 1);
    expect(msgs[0]).toBe(user);
    expect(msgs[1]).toBe(hist);
    expect(msgs[2]).not.toBe(live);
    expect(msgs[2]!.content).toBe('x');
  });

  it('AskQuestion closes prior text so later tokens stay after the card', () => {
    const id = 'a1';
    let msgs = assistant(id);
    msgs = upsertTextDelta(msgs, id, '先确认一个关键点：', 1);
    msgs = upsertAskQuestion(msgs, id, {
      questionId: 'q1',
      questions: [{ id: 'q-a', prompt: '范围？', options: [] }],
    });
    msgs = upsertTextDelta(msgs, id, '已确认需求。', 2);
    const kinds = (msgs[0]!.timeline ?? []).map((i) => i.kind);
    expect(kinds).toEqual(['text', 'ask_question', 'text']);
    const texts = (msgs[0]!.timeline ?? []).filter((i) => i.kind === 'text');
    expect(texts[0]).toMatchObject({ text: '先确认一个关键点：', ended: true });
    expect(texts[1]).toMatchObject({ text: '已确认需求。' });
  });

  it('duplicate AskQuestion does not close text after the card', () => {
    const id = 'a1';
    const q = { questionId: 'q1', questions: [{ id: 'q-a', prompt: '范围？' }] };
    let msgs = assistant(id);
    msgs = upsertTextDelta(msgs, id, '先确认。', 1);
    msgs = upsertAskQuestion(msgs, id, q);
    msgs = upsertTextDelta(msgs, id, '已确认。', 2);
    msgs = upsertAskQuestion(msgs, id, q);
    const texts = (msgs[0]!.timeline ?? []).filter((i) => i.kind === 'text');
    expect(texts).toHaveLength(2);
    expect(texts[1]).toMatchObject({ text: '已确认。' });
    expect((texts[1] as { ended?: boolean }).ended).toBeFalsy();
  });

  it('keeps a background bash running until a later result or a settled snapshot', () => {
    const id = 'a1';
    let msgs = upsertToolStart(assistant(id), id, {
      toolCallId: 't1',
      toolName: 'bash',
      toolInput: {
        command: 'sleep 5',
        description: 'Start long-lived node timer in background',
      },
    });
    msgs = upsertToolResult(msgs, id, {
      toolCallId: 't1',
      toolName: 'bash',
      background: true,
      shellId: 'sh1',
      isError: false,
      startedAt: 10,
    });
    const running = msgs[0]!.timeline?.find((item) => item.kind === 'tool');
    expect(running).toMatchObject({ status: 'running', background: true, shellId: 'sh1' });
    expect(listRunningBackgroundTasks(msgs)).toEqual([
      expect.objectContaining({
        id: 'sh1',
        kind: 'shell',
        label: 'Start long-lived node timer in background',
      }),
    ]);

    const still = applySettledBackgroundShells(msgs, [
      { shellId: 'sh1', status: 'running', stdout: '' },
    ]);
    expect(still).toBe(msgs);

    const withMeta = applySettledBackgroundShells(
      upsertToolResult(msgs, id, {
        toolCallId: 't1',
        background: true,
        shellId: 'sh1',
        resultPreview: '[background]\nshellId: sh1',
      }),
      [{ shellId: 'sh1', status: 'running', stdout: '' }],
    );
    expect(withMeta[0]!.timeline?.[0]).toMatchObject({
      status: 'running',
      background: true,
      shellId: 'sh1',
      preview: undefined,
    });

    const live = applySettledBackgroundShells(msgs, [
      { shellId: 'sh1', status: 'running', stdout: 'tick 1\n' },
    ]);
    expect(live[0]!.timeline?.[0]).toMatchObject({
      status: 'running',
      background: true,
      shellId: 'sh1',
      preview: 'tick 1\n',
    });
    expect(listRunningBackgroundTasks(live)).toEqual([
      expect.objectContaining({ id: 'sh1', kind: 'shell' }),
    ]);

    // 回合误清后：registry 仍 running 时应回写 background
    const cleared = upsertToolResult(msgs, id, {
      toolCallId: 't1',
      resultPreview: 'exit 0',
      isError: false,
    });
    expect(listRunningBackgroundTasks(cleared)).toEqual([]);
    const restored = applySettledBackgroundShells(cleared, [
      { shellId: 'sh1', status: 'running', toolCallId: 't1' },
    ]);
    expect(listRunningBackgroundTasks(restored)).toEqual([
      expect.objectContaining({ id: 'sh1', kind: 'shell' }),
    ]);

    const settled = applySettledBackgroundShells(msgs, [
      { shellId: 'sh1', status: 'completed', stdout: 'done' },
    ]);
    expect(settled[0]!.timeline?.[0]).toMatchObject({ status: 'done', preview: 'done' });
    expect(listRunningBackgroundTasks(settled)).toEqual([]);

    msgs = upsertToolStart(assistant(id), id, {
      toolCallId: 't2',
      toolName: 'bash',
      toolInput: { command: 'npm test' },
    });
    msgs = upsertToolResult(msgs, id, {
      toolCallId: 't2',
      background: true,
      shellId: 'sh2',
    });
    msgs = upsertToolResult(msgs, id, {
      toolCallId: 't2',
      resultPreview: 'exit 0',
      isError: false,
    });
    expect(msgs[0]!.timeline?.find((item) => item.kind === 'tool')).toMatchObject({
      status: 'done',
      preview: 'exit 0',
    });
    expect(listRunningBackgroundTasks(msgs)).toEqual([]);
  });

  it('writes live preview for foreground block_until without entering task list', () => {
    const id = 'a1';
    const msgs = upsertToolStart(assistant(id), id, {
      toolCallId: 't-fg',
      toolName: 'bash',
      toolInput: { command: 'npm test' },
    });
    expect(listRunningBackgroundTasks(msgs)).toEqual([]);

    const live = applySettledBackgroundShells(msgs, [
      {
        shellId: 'sh-fg',
        status: 'running',
        toolCallId: 't-fg',
        stdout: 'PASS src/a.test.ts\n',
      },
    ]);
    expect(live[0]!.timeline?.[0]).toMatchObject({
      status: 'running',
      shellId: 'sh-fg',
      preview: 'PASS src/a.test.ts\n',
    });
    expect(live[0]!.timeline?.[0]).not.toMatchObject({ background: true });
    expect(listRunningBackgroundTasks(live)).toEqual([]);
  });

  it('does not demote a background running tool on a duplicate background snapshot result', () => {
    const id = 'a1';
    let msgs = upsertToolStart(assistant(id), id, {
      toolCallId: 't1',
      toolName: 'bash',
      toolInput: { command: 'sleep 5', description: 'long' },
    });
    msgs = upsertToolResult(msgs, id, {
      toolCallId: 't1',
      background: true,
      shellId: 'sh1',
      resultPreview: '[background]\nshellId: sh1',
    });
    msgs = upsertToolResult(msgs, id, {
      toolCallId: 't1',
      resultPreview: '[background]\nshellId: sh1',
      isError: false,
    });
    expect(listRunningBackgroundTasks(msgs)).toEqual([
      expect.objectContaining({ id: 'sh1', kind: 'shell' }),
    ]);
  });

  it('clears subagent background on terminal status', () => {
    const id = 'a1';
    let msgs = upsertSubagentItem(assistant(id), id, {
      taskId: 't1',
      title: 'Explore',
      status: 'running',
      background: true,
    });
    expect(listRunningBackgroundTasks(msgs)).toEqual([
      expect.objectContaining({ id: 't1', kind: 'subagent' }),
    ]);
    msgs = upsertSubagentItem(msgs, id, {
      taskId: 't1',
      status: 'stopped',
      error: 'Explore stopped',
    });
    expect(listRunningBackgroundTasks(msgs)).toEqual([]);
    expect(msgs[0]!.timeline?.[0]).toMatchObject({
      kind: 'subagent',
      status: 'stopped',
      background: undefined,
    });
  });
});
