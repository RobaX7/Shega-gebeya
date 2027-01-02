import { useEffect, useState } from 'react';
import { Save, Loader2, AlertTriangle, Smartphone } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { APP_VERSION, compareVersions } from '@/lib/version';

export default function AdminAppConfig() {
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [minimum, setMinimum] = useState('');
  const [latest, setLatest] = useState('');
  const [updateUrl, setUpdateUrl] = useState('');
  const [message, setMessage] = useState('');

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('app_config')
      .select('*')
      .eq('id', 'main')
      .maybeSingle();
    if (!error && data) {
      setMinimum(data.minimum_version || '1.0.0');
      setLatest(data.latest_version || '1.0.0');
      setUpdateUrl(data.update_url || '');
      setMessage(data.update_message || '');
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    if (!minimum.trim() || !latest.trim()) {
      return push('Both version fields are required', 'error');
    }
    if (!/^\d+(\.\d+)*$/.test(minimum.trim())) {
      return push('Minimum version must be like 1.0.0', 'error');
    }
    if (!/^\d+(\.\d+)*$/.test(latest.trim())) {
      return push('Latest version must be like 1.0.0', 'error');
    }
    if (compareVersions(minimum.trim(), latest.trim()) > 0) {
      return push('Minimum cannot be higher than latest', 'error');
    }

    setSaving(true);
    const { error } = await supabase
      .from('app_config')
      .update({
        minimum_version: minimum.trim(),
        latest_version: latest.trim(),
        update_url: updateUrl.trim() || null,
        update_message: message.trim() || null,
        updated_at: new Date().toISOString()
      })
      .eq('id', 'main');
    setSaving(false);
    if (error) return push(error.message, 'error');
    push('App config saved', 'success');
    load();
  };

  const releaseNotes = () => {
    const cur = APP_VERSION;
    const min = minimum || '0.0.0';
    const lat = latest || '0.0.0';

    const lines: string[] = [];
    lines.push(`Your current app version: v${cur}`);

    if (compareVersions(cur, lat) >= 0) {
      lines.push('✓ Users on your version see no update prompt');
    } else if (compareVersions(cur, min) >= 0) {
      lines.push('⚠ Users on your version see the soft "update available" banner');
    } else {
      lines.push('🛑 Users on your version are BLOCKED until they update');
    }

    lines.push('');
    lines.push('Effect on users:');
    lines.push(`• below v${min} → blocked, forced to update`);
    lines.push(`• v${min} to v${lat} → soft banner, can dismiss`);
    lines.push(`• v${lat} or newer → no prompt`);
    return lines;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 size={20} className="animate-spin text-brand-600" />
      </div>
    );
  }

  return (
    <div>
      <h2 className="font-bold">App update control</h2>
      <p className="text-[11px] text-ink-500 mt-1">
        Decide which app versions are forced to update.
      </p>

      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card">
        <div className="flex items-center gap-2">
          <Smartphone size={14} className="text-brand-600" />
          <p className="text-[12px] font-bold uppercase tracking-wide text-ink-600">
            Live effect
          </p>
        </div>
        <div className="mt-2 space-y-1">
          {releaseNotes().map((line, i) => (
            <p key={i} className="text-[12px] text-ink-700 font-mono">
              {line}
            </p>
          ))}
        </div>
      </div>

      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">
            Minimum version (users below this are BLOCKED)
          </span>
          <input
            value={minimum}
            onChange={(e) => setMinimum(e.target.value)}
            placeholder="1.0.0"
            className="inp font-mono"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">
            Latest version (users below this see soft banner)
          </span>
          <input
            value={latest}
            onChange={(e) => setLatest(e.target.value)}
            placeholder="1.0.0"
            className="inp font-mono"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">
            Update URL (where the "Update now" button goes)
          </span>
          <input
            value={updateUrl}
            onChange={(e) => setUpdateUrl(e.target.value)}
            placeholder="https://t.me/Shegagebeyasupport"
            className="inp font-mono text-xs"
          />
          <p className="text-[10px] text-ink-500 mt-1">
            Defaults to your Telegram support channel if empty.
          </p>
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">
            Custom message on the force-update screen (optional)
          </span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={2}
            placeholder="A newer version is available. Please update to continue."
            className="inp"
            maxLength={200}
          />
        </label>

        <button
          disabled={saving}
          onClick={save}
          className="w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
        >
          {saving ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Saving…
            </>
          ) : (
            <>
              <Save size={16} /> Save config
            </>
          )}
        </button>
      </div>

      <div className="mt-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2">
        <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
        <div className="text-[11px] text-amber-900 leading-relaxed">
          <p className="font-bold">Be careful with the minimum version.</p>
          <p className="mt-0.5">
            Users below minimum can't open the app at all. Only raise it after
            the new APK is already available for them.
          </p>
        </div>
      </div>
    </div>
  );
}
