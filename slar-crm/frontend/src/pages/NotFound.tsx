import { Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

export default function NotFound() {
  const { pathname } = useLocation();
  const signedIn = useAuthStore((s) => !!s.accessToken);
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#F5F5F7] dark:bg-[#0B0B0D]">
      <h1 className="text-[22px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">Page not found</h1>
      <p className="text-[14px] text-[#6E6E73] max-w-sm m-0">
        There is no page at <span className="font-mono break-all">{pathname}</span>. The address may be mistyped, or the link may be out of date.
      </p>
      <Link
        to="/"
        replace
        className="mt-2 inline-flex items-center h-10 px-4 rounded-[8px] bg-[#0071E3] hover:bg-[#0077ED] !text-white text-[14px] font-medium no-underline"
      >
        {signedIn ? 'Go to My Dashboard' : 'Go to Sign In'}
      </Link>
    </div>
  );
}
