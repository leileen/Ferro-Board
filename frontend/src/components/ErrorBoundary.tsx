import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Ferro Board UI error:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center"
          style={{
            background: 'var(--fb-bg)',
            color: 'var(--fb-on-surface)',
          }}
        >
          <h1 className="m-0 text-lg font-semibold">Something went wrong</h1>
          <p
            className="m-0 max-w-lg text-xs font-mono"
            style={{ color: 'var(--fb-error)' }}
          >
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="fb-btn cursor-pointer px-4 py-2 text-xs font-medium"
            style={{
              background: 'var(--fb-primary)',
              color: 'var(--fb-on-primary)',
              border: '1px solid transparent',
            }}
          >
            Try Again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
