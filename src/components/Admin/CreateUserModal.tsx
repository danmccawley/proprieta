import { useState } from 'react';
import { X } from 'lucide-react';
import { ADMIN_CREATABLE_ROLES, ROLE_DEFINITIONS, type PlatformRole } from '../../lib/roles';
import { runUserLifecycle } from '../../lib/userLifecycle';

type Props = {
  onClose: () => void;
  onSuccess: () => void;
};

export function CreateUserModal({ onClose, onSuccess }: Props) {
  const [form, setForm] = useState({
    fullName: '', email: '', phoneNumber: '', password: '', role: 'buyer' as PlatformRole,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const role = ROLE_DEFINITIONS[form.role];

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');

    try {
      if (form.password && form.password.length < 12) {
        throw new Error('Temporary passwords must contain at least 12 characters');
      }
      await runUserLifecycle({
        action: 'create',
        fullName: form.fullName,
        email: form.email,
        phoneNumber: form.phoneNumber || undefined,
        password: form.password || undefined,
        role: form.role,
      });
      onSuccess();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to create the user');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="create-user-title">
      <div className="w-full max-w-lg rounded-xl bg-white shadow-xl">
        <div className="flex items-start justify-between border-b p-6">
          <div>
            <h2 id="create-user-title" className="text-2xl font-bold text-gray-900">Create user</h2>
            <p className="mt-1 text-sm text-gray-600">Create any stakeholder with an empty, role-specific account.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="Close">
            <X size={22} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 p-6">
          <div>
            <label htmlFor="new-user-role" className="mb-1 block text-sm font-medium text-gray-700">User type</label>
            <select id="new-user-role" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as PlatformRole })} className="w-full rounded-md border border-gray-300 px-3 py-2 focus:border-blue-500 focus:ring-2 focus:ring-blue-500">
              {ADMIN_CREATABLE_ROLES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>

          <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
            <p className="font-medium text-blue-900">{role.dashboardTitle}</p>
            <p className="mt-1 text-sm text-blue-800">Dashboard: {role.dashboardFocus.join(' · ')}</p>
          </div>

          <div>
            <label htmlFor="new-user-name" className="mb-1 block text-sm font-medium text-gray-700">Full name</label>
            <input id="new-user-name" required value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} className="w-full rounded-md border border-gray-300 px-3 py-2 focus:border-blue-500 focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label htmlFor="new-user-email" className="mb-1 block text-sm font-medium text-gray-700">Email</label>
            <input id="new-user-email" type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="w-full rounded-md border border-gray-300 px-3 py-2 focus:border-blue-500 focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label htmlFor="new-user-phone" className="mb-1 block text-sm font-medium text-gray-700">Phone <span className="text-gray-400">(optional)</span></label>
            <input id="new-user-phone" type="tel" value={form.phoneNumber} onChange={(event) => setForm({ ...form, phoneNumber: event.target.value })} className="w-full rounded-md border border-gray-300 px-3 py-2 focus:border-blue-500 focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label htmlFor="new-user-password" className="mb-1 block text-sm font-medium text-gray-700">Temporary password <span className="text-gray-400">(optional)</span></label>
            <input id="new-user-password" type="password" minLength={12} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} className="w-full rounded-md border border-gray-300 px-3 py-2 focus:border-blue-500 focus:ring-2 focus:ring-blue-500" />
            <p className="mt-1 text-xs text-gray-500">Leave blank to send an invitation. Enter 12+ characters to allow immediate login.</p>
          </div>

          {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</div>}

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} disabled={loading} className="flex-1 rounded-md border border-gray-300 px-4 py-2 text-gray-700 hover:bg-gray-50 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={loading} className="flex-1 rounded-md bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50">{loading ? 'Creating…' : form.password ? 'Create user' : 'Send invitation'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
