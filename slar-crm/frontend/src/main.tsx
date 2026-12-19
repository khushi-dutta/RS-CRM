import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from './store/authStore';
import { useNotificationStore } from './store/notificationStore';
import App from './App.tsx';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Asking again does not help when the server has clearly refused; anything else may pass
      retry: (failures, error: any) => {
        const status = error?.response?.status;
        return failures < 2 && !(status >= 400 && status < 500 && status !== 408 && status !== 429);
      },
    },
  },
});

// Nothing the previous user loaded may show to the next one who signs in on this browser
useAuthStore.subscribe((state, previous) => {
  if (state.user?.id === previous.user?.id) return;
  queryClient.clear();
  useNotificationStore.setState({ notifications: [], unreadCount: 0, total: 0, pageSize: 30 });
});

class ErrorBoundary extends React.Component<{children: React.ReactNode}, {hasError: boolean}> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: any, errorInfo: any) {
    console.error('Error details:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center bg-white dark:bg-black">
          <h1 className="text-[20px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">This page stopped working</h1>
          <p className="text-[14px] text-[#6E6E73] max-w-sm m-0">
            Please load it again. If it keeps happening, tell your admin which page you were on.
          </p>
          <div className="flex flex-wrap justify-center gap-2 mt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-9 px-4 rounded-[8px] border-0 bg-[#0071E3] text-white text-[14px] font-medium cursor-pointer"
            >
              Load Again
            </button>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="h-9 px-4 rounded-[8px] border border-solid border-[rgba(0,0,0,0.16)] dark:border-white/20 bg-transparent text-[#1D1D1F] dark:text-[#F5F5F7] text-[14px] font-medium cursor-pointer"
            >
              Go to Start Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');

if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </ErrorBoundary>
    </React.StrictMode>,
  );
} else {
  console.error('Root element not found!');
  document.body.innerHTML = '<div style="padding: 20px; color: red;">Error: Root element not found!</div>';
}
