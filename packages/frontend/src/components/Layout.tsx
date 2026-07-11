import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Layers, Briefcase, Users, AlertTriangle,
  ChevronDown, Zap, Menu, LogOut, Settings, Wifi, WifiOff,
} from 'lucide-react';
import { useStore } from '../store';
import api from '../lib/api';

const NAV_ITEMS = [
  { to: '/',          icon: LayoutDashboard,  label: 'Overview' },
  { to: '/queues',    icon: Layers,            label: 'Queues' },
  { to: '/jobs',      icon: Briefcase,         label: 'Job Explorer' },
  { to: '/workers',   icon: Users,             label: 'Workers' },
  { to: '/dlq',       icon: AlertTriangle,     label: 'Dead Letter Queue' },
];

interface LayoutProps {
  children: React.ReactNode;
  wsConnected?: boolean;
}

export function Layout({ children, wsConnected = false }: LayoutProps) {
  const { user, selectedProject, clearAuth, toggleSidebar, sidebarCollapsed, setSelectedProject } = useStore();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Array<{ id: string; name: string; orgId: string }>>([]);
  const [projectOpen, setProjectOpen] = useState(false);

  useEffect(() => {
    api.get('/projects').then(({ data }) => {
      setProjects(data.data);
      if (!selectedProject && data.data.length > 0) {
        setSelectedProject(data.data[0]);
      }
    }).catch(() => {});
  }, []);

  const handleLogout = () => {
    clearAuth();
    navigate('/login');
  };

  return (
    <div className="flex h-screen overflow-hidden bg-surface-50">
      {/* ─── Sidebar ────────────────────────────────────────────────────────── */}
      <aside className={`${sidebarCollapsed ? 'w-16' : 'w-60'} flex-shrink-0 bg-surface-50 border-r-2 border-surface-200 flex flex-col transition-all duration-300`}>
        {/* Logo */}
        <div className="h-16 flex items-center px-4 border-b-2 border-surface-200">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 flex items-center justify-center flex-shrink-0">
              <img src="/logoo2.png" alt="JobQ Logo" className="w-full h-full object-contain" />
            </div>
            {!sidebarCollapsed && (
              <span className="font-bold text-surface-900 text-lg tracking-tight">JobQ</span>
            )}
          </div>
        </div>

        {/* Project Switcher */}
        {!sidebarCollapsed && (
          <div className="px-3 py-3 border-b-2 border-surface-200">
            <button
              onClick={() => setProjectOpen(!projectOpen)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-surface-100 hover:bg-surface-200 transition-colors text-base text-surface-900"
            >
              <span className="truncate font-medium">{selectedProject?.name ?? 'Select Project'}</span>
              <ChevronDown size={14} className={`flex-shrink-0 transition-transform ${projectOpen ? 'rotate-180' : ''}`} />
            </button>
            {projectOpen && (
              <div className="mt-1 bg-surface-100 border border-surface-300 border-2 rounded-lg overflow-hidden animate-fade-in">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => { setSelectedProject(p); setProjectOpen(false); }}
                    className={`w-full text-left px-3 py-2 text-base hover:bg-surface-200 transition-colors ${selectedProject?.id === p.id ? 'text-brand-300' : 'text-surface-900'}`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              title={sidebarCollapsed ? label : undefined}
            >
              <Icon size={18} className="flex-shrink-0" />
              {!sidebarCollapsed && <span>{label}</span>}
            </NavLink>
          ))}
        </nav>

        {/* Footer */}
        <div className="px-3 py-3 border-t-2 border-surface-200 space-y-1">
          {!sidebarCollapsed && (
            <div className="px-3 py-2 text-base text-surface-800 flex items-center gap-2">
              {wsConnected
                ? <><Wifi size={12} className="text-green-400" /> Live</>
                : <><WifiOff size={12} className="text-surface-800/70" /> Polling</>}
            </div>
          )}
          <button
            onClick={handleLogout}
            className="nav-link w-full text-red-400 hover:text-red-300 hover:bg-red-950/30"
          >
            <LogOut size={18} />
            {!sidebarCollapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* ─── Main Content ──────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Topbar */}
        <header className="h-16 flex items-center justify-between px-6 border-b-2 border-surface-200 bg-surface-50 backdrop-blur-sm flex-shrink-0">
          <button onClick={toggleSidebar} className="text-surface-800 hover:text-surface-900 transition-colors">
            <Menu size={20} />
          </button>
          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <p className="text-base font-medium text-surface-900">{user?.name}</p>
              <p className="text-base text-surface-800">{user?.email}</p>
            </div>
            <div className="w-8 h-8 bg-gradient-to-br from-brand-600 to-purple-600 rounded-full flex items-center justify-center text-white text-base font-bold">
              {user?.name?.[0]?.toUpperCase() ?? 'U'}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
