import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToastProvider } from '@/components/ui/Toast'
import { AuthProvider } from '@/modules/auth/AuthProvider'
import { AppRouter } from '@/app/router'
import { AppUpdatePrompt } from '@/app/AppUpdatePrompt'
import { ForegroundSync } from '@/app/ForegroundSync'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 1,
    },
  },
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <ForegroundSync />
            <AppRouter />
            {import.meta.env.PROD && <AppUpdatePrompt currentVersion={__ONEHUB_BUILD_VERSION__} />}
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  )
}
