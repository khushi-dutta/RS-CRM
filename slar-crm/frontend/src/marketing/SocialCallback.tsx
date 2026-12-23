import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

// Landing page of the provider sign-in. It moves the answer out of the address at once, so that the one-time code
// does not stay in the browser history. Only the server decides whether the answer is genuine.
export default function SocialCallback() {
  const { search } = useLocation();
  const role = useAuthStore(s => s.user?.role);
  const query = new URLSearchParams(search);
  const base = role === 'ADMIN' ? '/admin' : role === 'DEALER_ADMIN' ? '/dealer' : null;
  if (!base) return <Navigate to="/" replace />;
  const [state, code, error] = ['state','code','error'].map(key => query.get(key) ?? undefined);
  return <Navigate to={base + '/marketing/social-posts'} replace state={{ socialSignIn: { state, code, error: code ? undefined : error?.slice(0, 200) ?? 'missing' } }} />;
}
