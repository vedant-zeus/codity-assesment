import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Zap, Eye, EyeOff } from 'lucide-react';
import api from '../lib/api';
import { useStore } from '../store';

export default function Login() {
  const navigate = useNavigate();
  const { setAuth } = useStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const body = mode === 'login' ? { email, password } : { email, password, name };
      const { data } = await api.post(endpoint, body);
      setAuth(data.data.user, data.data.accessToken, data.data.refreshToken);
      navigate('/');
    } catch (err: unknown) {
      const e = err as { response?: { data?: { error?: { message?: string } } } };
      setError(e.response?.data?.error?.message ?? 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-50 flex items-center justify-center p-4">
      {/* Background glow */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-96 h-96 bg-brand-600/10 rounded-full blur-3xl" />
      </div>

      <div className="w-full max-w-md relative">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-24 h-24 flex items-center justify-center mx-auto mb-2">
            <img src="/logoo2.png" alt="JobQ Logo" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-3xl font-bold text-surface-900">JobQ</h1>
          <p className="text-surface-800 mt-1">Distributed Job Scheduling Platform</p>
        </div>

        {/* Card */}
        <div className="card border border-surface-300 border-2 shadow-2xl">
          {/* Mode toggle */}
          <div className="flex bg-surface-100 rounded-lg p-1 mb-6">
            <button
              onClick={() => setMode('login')}
              className={`flex-1 py-2 text-base font-medium rounded-md transition-all ${mode === 'login' ? 'bg-brand-600 text-white' : 'text-surface-800 hover:text-surface-900'}`}
            >
              Sign In
            </button>
            <button
              onClick={() => setMode('register')}
              className={`flex-1 py-2 text-base font-medium rounded-md transition-all ${mode === 'register' ? 'bg-brand-600 text-white' : 'text-surface-800 hover:text-surface-900'}`}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-base font-medium text-surface-800 mb-1.5">Full Name</label>
                <input className="input" type="text" placeholder="Jane Smith" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
            )}
            <div>
              <label className="block text-base font-medium text-surface-800 mb-1.5">Email</label>
              <input className="input" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div>
              <label className="block text-base font-medium text-surface-800 mb-1.5">Password</label>
              <div className="relative">
                <input
                  className="input !pr-10"
                  type={showPass ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                />
                <button type="button" onClick={() => setShowPass(!showPass)} className="absolute right-3 top-1/2 -translate-y-1/2 text-surface-800 hover:text-surface-900">
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="bg-red-950/40 border border-red-800/50 text-red-300 text-base rounded-lg px-4 py-3">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full py-3 text-base">
              {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          {/* Demo credentials */}
          <div className="mt-6 pt-4 border-t-2 border-surface-200">
            <p className="text-base text-surface-800 mb-2 font-medium">Demo credentials:</p>
            <button
              onClick={() => { setEmail('admin@jobflow.dev'); setPassword('admin123!'); }}
              className="text-base text-brand-400 hover:text-brand-300 font-mono transition-colors"
            >
              admin@jobflow.dev / admin123!
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
