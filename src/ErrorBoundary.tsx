import React, {Component, type ErrorInfo, type ReactNode} from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = {hasError: false, message: ''};

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Portfolio error boundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0a0a0b] text-[#f4f1ea] flex items-center justify-center p-6 font-['Inter_Tight',system-ui,sans-serif]">
          <div className="max-w-md w-full rounded-xl border border-[rgba(244,241,234,0.16)] bg-[#111114] p-6 space-y-4">
            <h1 className="text-lg font-medium tracking-tight">Something went wrong</h1>
            <p className="text-xs text-[#8d8b86] font-['IBM_Plex_Mono',monospace] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center h-9 px-4 rounded-full bg-[#f4f1ea] text-[#0a0a0b] text-xs font-semibold tracking-wider hover:bg-white transition-colors"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
