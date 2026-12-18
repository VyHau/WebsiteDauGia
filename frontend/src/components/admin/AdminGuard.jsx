import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import client from '../../api/client';

export default function AdminGuard() {
  const location = useLocation();
  const [state, setState] = useState('loading');

  useEffect(() => {
    let alive = true;
    if (!localStorage.getItem('token')) {
      setState('denied');
      return () => { alive = false; };
    }
    client.get('/auth/me')
      .then(({ data }) => alive && setState(data.is_admin ? 'allowed' : 'denied'))
      .catch(() => alive && setState('denied'));
    return () => { alive = false; };
  }, []);

  if (state === 'loading') return <div className="min-h-screen bg-parchment flex items-center justify-center text-sm text-muted">Đang kiểm tra quyền quản trị…</div>;
  if (state === 'denied') return <Navigate to="/login" replace state={{ from: location, adminRequired: true }} />;
  return <Outlet />;
}
