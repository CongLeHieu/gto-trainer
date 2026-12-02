import { Component, ErrorInfo, ReactNode } from 'react';
import { LOAD_FAILED } from '../lib/workerError';
import { retryFailedLoads } from './lazyRetry';

interface Props {
  children: ReactNode;
  onReset?: () => void;
}

/** User-facing text of a caught error: a failed chunk load (lazyRetry) says what to do; else the message. */
const errorText = (e: Error): string => (LOAD_FAILED.test(e.message)
  ? 'Không tải được phần này của trang (mất mạng, hoặc trang vừa được cập nhật). Kiểm tra kết nối rồi bấm Thử lại; nếu vẫn lỗi, tải lại trang.'
  : `Đã xảy ra lỗi: ${e.message}`);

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
        <button onClick={this.reset}>Thử lại</button>
      </div>
    );
  }
}
