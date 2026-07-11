import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface Project {
  id: string;
  name: string;
  orgId: string;
}

interface AppState {
  user: User | null;
  accessToken: string | null;
  selectedProject: Project | null;
  sidebarCollapsed: boolean;

  setAuth: (user: User, accessToken: string, refreshToken: string) => void;
  clearAuth: () => void;
  setSelectedProject: (project: Project | null) => void;
  toggleSidebar: () => void;
}

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      selectedProject: null,
      sidebarCollapsed: false,

      setAuth: (user, accessToken, refreshToken) => {
        localStorage.setItem('accessToken', accessToken);
        localStorage.setItem('refreshToken', refreshToken);
        set({ user, accessToken });
      },

      clearAuth: () => {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        set({ user: null, accessToken: null, selectedProject: null });
      },

      setSelectedProject: (project) => set({ selectedProject: project }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    }),
    {
      name: 'jobflow-store',
      partialize: (s) => ({ user: s.user, selectedProject: s.selectedProject }),
    },
  ),
);
