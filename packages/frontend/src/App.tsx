import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useStore } from './store';
import { Layout } from './components/Layout';
import Login from './pages/Login';
import Overview from './pages/Overview';
import Queues from './pages/Queues';
import JobExplorer from './pages/JobExplorer';
import Workers from './pages/Workers';
import DeadLetterQueue from './pages/DeadLetterQueue';
import { useSocket } from './hooks/useSocket';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user } = useStore();
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { selectedProject } = useStore();
  const { connected } = useSocket({ projectId: selectedProject?.id });
  return <Layout wsConnected={connected}>{children}</Layout>;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route path="/" element={
          <ProtectedRoute>
            <DashboardLayout><Overview /></DashboardLayout>
          </ProtectedRoute>
        } />
        <Route path="/queues" element={
          <ProtectedRoute>
            <DashboardLayout><Queues /></DashboardLayout>
          </ProtectedRoute>
        } />
        <Route path="/jobs" element={
          <ProtectedRoute>
            <DashboardLayout><JobExplorer /></DashboardLayout>
          </ProtectedRoute>
        } />
        <Route path="/workers" element={
          <ProtectedRoute>
            <DashboardLayout><Workers /></DashboardLayout>
          </ProtectedRoute>
        } />
        <Route path="/dlq" element={
          <ProtectedRoute>
            <DashboardLayout><DeadLetterQueue /></DashboardLayout>
          </ProtectedRoute>
        } />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
