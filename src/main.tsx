import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/app.css';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: Error) { return { error: error.message }; }
  render() {
    return this.state.error ? (
      <div className="loading-screen">
        <h1>Let's try that again.</h1>
        <p>{this.state.error}</p>
        <div className="loading-actions">
          <button type="button" onClick={() => window.location.reload()}>Reload My Space</button>
          <button type="button" onClick={() => window.space.window('quit')}>Exit</button>
        </div>
      </div>
    ) : this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(<ErrorBoundary><App /></ErrorBoundary>);
