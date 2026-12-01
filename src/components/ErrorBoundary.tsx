import { Component, ErrorInfo, ReactNode } from 'react';

/** Catches render errors so one broken panel does not unmount the whole app. */
export class ErrorBoundary extends Component<{ children: ReactNode; onReset?: () => void }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI error', error, info.componentStack);
  }

  reset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="panel error" role="alert">
        <p>Đã xảy ra lỗi: {this.state.error.message}</p>
        <button onClick={this.reset}>Thử lại</button>
      </div>
    );
  }
}
