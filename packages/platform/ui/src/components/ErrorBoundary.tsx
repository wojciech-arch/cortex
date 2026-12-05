import { Component, type ReactNode } from 'react';

interface Props { fallback: (error: Error) => ReactNode; children: ReactNode; resetKey?: unknown }
interface State { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error): void { console.error('[app error]', error); }
  componentDidUpdate(prev: Props): void {
    if (this.state.error && !Object.is(prev.resetKey, this.props.resetKey)) this.setState({ error: null });
  }
  render(): ReactNode { return this.state.error ? this.props.fallback(this.state.error) : this.props.children; }
}
