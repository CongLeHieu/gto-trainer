// Vietnamese text for errors coming back from the Web Worker (QA B-3 T-3): failed chunk loads (offline, or a new
// deployment replaced the hashed files) come from the browser in English; the solvers' own validation errors are
// already Vietnamese.

/** Message of a failed chunk / module load (also used by the error boundary for lazy UI chunks). */
export const LOAD_FAILED = /dynamically imported module|failed to fetch|importing a module script failed|error loading|load failed|networkerror|chunkloaderror/i;

/**
 * User-facing message for a failed worker request, always with what to do next: `action` is the label of the button
 * that retries in the view showing the message (QA B-4 T-2: the Nash chart view has "Tính chart" / "Tải lại chart").
 */
export function workerErrorMessage(message: string, action = 'Solve'): string {
  if (LOAD_FAILED.test(message)) {
    return `Không tải được dữ liệu của solver (mất mạng, hoặc trang vừa được cập nhật). Kiểm tra kết nối rồi bấm ${action} để thử lại; nếu vẫn lỗi, tải lại trang.`;
  }
  return `Lỗi khi giải: ${message || 'không rõ nguyên nhân'}. Bấm ${action} để thử lại.`;
}
