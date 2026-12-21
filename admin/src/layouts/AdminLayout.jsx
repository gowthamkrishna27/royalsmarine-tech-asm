import { Outlet, useLocation } from 'react-router-dom';
import AdminSidebar from './AdminSidebar';
import TopBar from './TopBar';

/**
 * AdminLayout — Desktop-first layout for Admin / Super Admin / Management / Backend Ops.
 * Full sidebar navigation, desktop-oriented TopBar, no mobile FAB.
 */
export default function AdminLayout() {
  const { pathname } = useLocation();

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-gray-50">
      <AdminSidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        <TopBar variant="admin" />
        <main
          className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-[clamp(0.75rem,1.6vw,1.5rem)] scrollbar-hide"
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
          <div key={pathname} className="admin-page-flow">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
