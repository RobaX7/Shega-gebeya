import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

interface Props {
  children: ReactNode;
  /** Optional compact title, e.g. for a single screen. */
  title?: string;
}

interface State {
  error: Error | null;
}

/**
 * Last line of defence: if a screen throws while rendering, show a calm,
 * readable screen with a way out instead of a blank white page. The rest of
 * the app keeps working; nothing here touches data or business logic.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep the real error in the console for debugging.
    console.error('MelaSeek screen error:', error, info);
  }

  private reload = () => {
    try { window.location.reload(); } catch { /* ignore */ }
  };

  private backHome = () => {
    this.setState({ error: null });
    try { window.location.href = '/'; } catch { /* ignore */ }
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="min-h-[70dvh] w-full bg-canvas px-5 py-16 text-fg">
        <div className="mx-auto flex max-w-[520px] flex-col items-center text-center desk:rounded-[24px] desk:border desk:border-edge desk:bg-surface desk:px-10 desk:py-12 desk:shadow-soft">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-accent/10 text-accent">
            <AlertTriangle size={26} strokeWidth={2} />
          </span>
          <h1 className="mt-5 text-[24px] font-bold tracking-tight text-fg desk:text-[28px]">
            {this.props.title || 'This page could not load'}
          </h1>
          <p className="mt-2 max-w-[380px] text-[15px] leading-relaxed text-muted">
            Something went wrong while showing this screen. Your account and orders are safe.
            Try again, or go back to the home page.
          </p>

          <div className="mt-7 flex w-full flex-col gap-2.5 desk:flex-row desk:justify-center">
            <button
              type="button"
              onClick={this.reload}
              className="d-btn d-btn-primary h-12 px-6 text-[15px]"
            >
              <RefreshCw size={16} />
              Try again
            </button>
            <button
              type="button"
              onClick={this.backHome}
              className="d-btn d-btn-outline h-12 px-6 text-[15px]"
            >
              <Home size={16} />
              Back home
            </button>
          </div>

          <Link to="/" onClick={() => this.setState({ error: null })} className="mt-5 text-[13px] font-medium text-muted hover:text-fg">
            Or open the catalog
          </Link>

          {import.meta.env.DEV && (
            <pre className="mt-6 max-h-[140px] w-full overflow-auto rounded-[12px] bg-surface2 p-3 text-left text-[11px] leading-relaxed text-muted">
              {String(this.state.error?.message || this.state.error)}
            </pre>
          )}
        </div>
      </div>
    );
  }
}
