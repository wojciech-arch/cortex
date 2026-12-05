import { Component, type ReactNode } from 'react';

interface Props { fallback: (error: Error) => ReactNode; children: ReactNode }
interface State { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error): void { console.error('[app error]', error); }
  render(): ReactNode { return this.state.error ? this.props.fallback(this.state.error) : this.props.children; }
}
