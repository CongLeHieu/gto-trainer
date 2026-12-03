// Vietnamese text for errors coming back from the Web Worker (QA B-3 T-3): failed chunk loads (offline, or a new
// deployment replaced the hashed files) come from the browser in English; the solvers' own validation errors are
// already Vietnamese.

/** Message of a failed chunk / module load (also used by the error boundary for lazy UI chunks). */
export const LOAD_FAILED = /dynamically imported module|failed to fetch|importing a module script failed|error loading|load failed|networkerror|chunkloaderror/i;

/**
 * User-facing message for a failed worker request, always with what to do next: `action` is the label of the button
 * that retries in the view showing the message (QA B-4 T-2: the Nash chart view has "Tính chart" / "Tải lại chart").
 * One form for every label, the button name quoted (QA B-6 T-2: no "Bấm Thử lại để thử lại").
 */
export function workerErrorMessage(message: string, action = 'Solve'): string {
  const button = `"${action}"`;
  if (LOAD_FAILED.test(message)) {
    return `Không tải được dữ liệu của solver (mất mạng, hoặc trang vừa được cập nhật). Kiểm tra kết nối rồi bấm ${button}; nếu vẫn lỗi, tải lại trang.`;
  }
  // QA B-6 T-2: messages that end with their own period do not get a second one.
  const text = message.replace(/[\s.]+$/, '');
  return `Lỗi khi giải: ${text || 'không rõ nguyên nhân'}. Bấm ${button}.`;
}
