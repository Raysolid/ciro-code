/** 同轮或下一轮注入模型的文案前缀（不落盘为用户气泡） */
export const BACKGROUND_SHELL_RESULT_MARKER = 'Background shell result:';

export interface BackgroundShellResultPayload {
  shellId: string;
  command: string;
  status: 'completed' | 'failed' | 'stopped';
  exitCode: number | null;
  reason?: string;
  output?: string;
}

export function formatBackgroundShellResultUserMessage(
  payload: BackgroundShellResultPayload,
): string {
  return [
    BACKGROUND_SHELL_RESULT_MARKER,
    '```json',
    JSON.stringify(payload),
    '```',
    'A background shell command has finished. Continue the user request using this output. Do not start the same command again unless it failed and a retry is required.',
  ].join('\n');
}

export function isBackgroundShellResultUserMessage(text: string): boolean {
  return text.trimStart().startsWith(BACKGROUND_SHELL_RESULT_MARKER);
}

/** 从 bash 后台返回文本解析 shellId（`shellId: <uuid>`） */
export function parseShellIdFromText(text: string): string | undefined {
  const m = /shellId:\s*([0-9a-f-]{8,})/i.exec(text);
  return m?.[1];
}

export function textLooksLikeBackgroundShell(text: string): boolean {
  return /\[background\]/i.test(text) && /shellId:\s*[0-9a-f-]/i.test(text);
}

/** 时间线 / 右栏 / 落盘 tool_result 共用的 bash 输出预览上限 */
export const SHELL_OUTPUT_PREVIEW_MAX = 16_384;

/** 去掉后台启动元数据 / exit / stdout|stderr 标签后的正文 */
export function stripShellCardMeta(preview: string): string {
  let text = preview.replace(/\r\n/g, '\n');
  text = text.replace(
    /^(?:\[timed out\]|\[background\]|\[stopped\]|\[background time limit\]|exit \S+)\s*/gim,
    '',
  );
  text = text.replace(/^shellId:\s*\S+\s*/gim, '');
  text = text.replace(/^(?:stdout|stderr):\s*/gim, '');
  return text.replace(/^\n+|\n+$/g, '');
}

/** preview 是否仅为后台快照元数据（无真实 stdout/stderr） */
export function isShellMetaPreview(preview: string | undefined): boolean {
  if (!preview?.trim()) return true;
  return stripShellCardMeta(preview).length === 0;
}

/** tool_result / clip 预览长度：AskQuestion 与 bash 放宽，其余短预览 */
export function toolResultPreviewCap(toolName: string | undefined): number {
  if (toolName === 'AskQuestion') return 4000;
  if (toolName === 'bash' || toolName === 'AwaitShell') return SHELL_OUTPUT_PREVIEW_MAX;
  return 300;
}
