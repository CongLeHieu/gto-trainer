import { Component, ErrorInfo, ReactNode, Suspense } from 'react';
import { LOAD_FAILED } from '../lib/workerError';
import { retryFailedLoads } from './lazyRetry';

interface Props {
  children: ReactNode;
  onReset?: () => void;
  /** A second action next to "Thử lại" that removes the broken panel (e.g. "Đóng báo cáo", QA T-A R-3). */
  close?: { label: string; onClick: () => void };
}

/** A lazy chunk did not load: what to do (also DrillTab's "Bàn của tôi" chunk, QA B-58 R-4). */
export const LOAD_FAILED_TEXT = 'Không tải được phần này của trang (mất mạng, hoặc trang vừa được cập nhật). Kiểm tra kết nối rồi bấm Thử lại; nếu vẫn lỗi, tải lại trang.';
/** User-facing text of a caught error: a failed chunk load (lazyRetry) says what to do; else the message. */
const errorText = (e: Error): string => (LOAD_FAILED.test(e.message) ? LOAD_FAILED_TEXT : `Đã xảy ra lỗi: ${e.message}`);

/** Catches render errors so one broken panel does not unmount the whole app. "Thử lại" renders the children again (failed lazy chunks load again). */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI error', error, info.componentStack);
  }

  reset = () => {
    retryFailedLoads();
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="panel error" role="alert">
        <p>{errorText(this.state.error)}</p>
        <div className="row">
          <button onClick={this.reset}>Thử lại</button>
          {this.props.close && <button onClick={this.props.close.onClick}>{this.props.close.label}</button>}
        </div>
      </div>
    );
  }
}

/**
 * A lazy (lazyRetry) panel in its own error boundary and Suspense: a failed chunk load or render error stays in the slot
 * ("Thử lại" loads it again; `close`: a second action that removes the panel). Give it a `key` to start over with a
 * fresh boundary (e.g. one per opened report, QA T-A R-3).
 */
export function LazySlot({ children, fallback = null, close }: { children: ReactNode; fallback?: ReactNode; close?: Props['close'] }) {
  return (
    <ErrorBoundary close={close}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </ErrorBoundary>
  );
}
