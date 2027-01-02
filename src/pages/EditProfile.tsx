import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera, Check, Copy, ImagePlus, Loader2, Trash2, UserRound, X, AlertCircle, RefreshCw
} from 'lucide-react';
import { Screen, TopBar } from '@/components/ui/Screen';
import Avatar from '@/components/ui/Avatar';
import ImageCropper from '@/components/ui/ImageCropper';
import Sheet from '@/components/ui/Sheet';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { cn, formatMemberId, usernameError } from '@/lib/utils';
import { resizeSquareBlob, validateImageFile, verifyImageUrl } from '@/lib/image';
import { humanUploadError, uploadBlobToR2 } from '@/lib/imageUpload';
import { hapticSuccess, hapticTap } from '@/lib/haptics';

type Availability = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

/**
 * Full Edit profile screen (replaces the old MelaSeek ID sheet).
 *
 * The "@" is a fixed prefix outside the input, so it can never sit on top of
 * the first letter. Username rules and the 30-day change window are validated
 * on the server; this screen only gives immediate feedback.
 */
export default function EditProfile() {
  const nav = useNavigate();
  const { profile, user, refreshProfile, avatarUrl, applyAvatar } = useAuth();
  const { push } = useToast();

  const initial = useMemo(() => ({
    name: profile?.full_name || '',
    username: profile?.username || '',
    bio: profile?.bio || '',
    phone: (profile as any)?.phone || ''
  }), [profile?.full_name, profile?.username, profile?.bio, (profile as any)?.phone]);

  const [name, setName] = useState(initial.name);
  const [username, setUsername] = useState(initial.username);
  const [bio, setBio] = useState(initial.bio);
  const [phone, setPhone] = useState(initial.phone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [availability, setAvailability] = useState<Availability>('idle');
  const [checkMessage, setCheckMessage] = useState<string | null>(null);

  const [photoMenu, setPhotoMenu] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState<{ message: string; retry: (() => void) | null } | null>(null);
  const [copied, setCopied] = useState(false);

  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const usernameLockedUntil = useMemo(() => {
    if (!profile?.username || !profile.username_changed_at) return null;
    const at = new Date(profile.username_changed_at).getTime() + THIRTY_DAYS;
    return at > Date.now() ? new Date(at) : null;
  }, [profile?.username, profile?.username_changed_at]);

  const nameError = name.trim().length > 0 && (name.trim().length < 2 || name.trim().length > 40)
    ? 'Use 2 to 40 characters'
    : null;

  const usernameInvalid = username ? usernameError(username.toLowerCase()) : null;
  const usernameChanged = username.toLowerCase() !== initial.username.toLowerCase();
  const nameChanged = name.trim() !== initial.name.trim();
  const bioChanged = bio.trim() !== initial.bio.trim();
  const phoneDigits = phone.replace(/[^0-9]/g, '');
  const phoneError = phoneDigits.length > 0 && (phoneDigits.length < 7 || phoneDigits.length > 15)
    ? 'Use 7 to 15 digits'
    : null;
  const phoneChanged = phone.replace(/\s+/g, '') !== initial.phone.replace(/\s+/g, '');
  const dirty = nameChanged || usernameChanged || bioChanged || phoneChanged;
  const canSave = dirty && !saving && !nameError && !phoneError && (!usernameChanged || (usernameInvalid === null && availability === 'available'));

  // Debounced availability check, with inline states.
  useEffect(() => {
    if (!usernameChanged) { setAvailability('idle'); setCheckMessage(null); return; }
    const value = username.toLowerCase();
    const invalid = usernameError(value);
    if (invalid) { setAvailability('invalid'); setCheckMessage(invalid); return; }

    let alive = true;
    setAvailability('checking');
    setCheckMessage(null);
    const t = window.setTimeout(async () => {
      const { data, error: rpcError } = await supabase.rpc('check_username_available', { p_username: value });
      if (!alive) return;
      if (rpcError) {
        setAvailability('idle');
        setCheckMessage('Could not check that username. Try again.');
        return;
      }
      const res = data as { available?: boolean; error?: string } | null;
      if (res?.available) { setAvailability('available'); setCheckMessage(null); }
      else { setAvailability('taken'); setCheckMessage('That MelaSeek ID is taken'); }
    }, 420);

    return () => { alive = false; window.clearTimeout(t); };
  }, [username, usernameChanged]);

  const pickFile = (file: File) => {
    const invalid = validateImageFile(file);
    if (invalid) { push(invalid, 'error'); return; }
    setPhotoMenu(false);
    setCropFile(file);
  };

  const saveAvatar = async ({ full }: { full: Blob }) => {
    if (!user) return;
    // Close the cropper first: the progress lives on the avatar itself, and a
    // retry has to be tappable.
    setCropFile(null);
    setPhotoError(null);
    setUploading(true);
    try {
      // 512×512 WebP made in the browser: small to send, crisp at every avatar
      // size the app draws.
      const square = await resizeSquareBlob(full, 512);
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await square.arrayBuffer())).slice(0, 6))
        .map((b) => b.toString(16).padStart(2, '0')).join('');
      // Every upload gets its own object name, so an old failed URL/cache can
      // never be reused for a new picture.
      const version = Date.now().toString(36);
      const base = `${user.id}/avatar-${hash}-${version}`;

      const uploaded = await uploadBlobToR2(square, `${base}-512.webp`, 'image/webp');

      // A 128px thumbnail for the header and lists. Best effort: if it fails,
      // the 512px object is still a valid fallback.
      let thumbUrl: string | null = null;
      try {
        const thumb = await resizeSquareBlob(square, 128);
        const uploadedThumb = await uploadBlobToR2(thumb, `${base}-128.webp`, 'image/webp');
        thumbUrl = uploadedThumb.publicUrl;
      } catch (e) {
        console.warn('[avatar] thumbnail upload skipped', e);
      }

      const publicUrl = thumbUrl || uploaded.publicUrl;
      if (!publicUrl) {
        throw new Error('Photo storage needs a public R2 domain. Set R2_PUBLIC_BASE_URL on the upload function, then retry.');
      }

      // Never show success for a URL the browser cannot actually load. A
      // private storage endpoint can return 403 even though the PUT succeeded.
      const loads = await verifyImageUrl(publicUrl);
      if (!loads) {
        throw new Error('The photo uploaded, but its public URL did not load. Check the R2 public domain and try again.');
      }

      console.info('[avatar] saving public URL', publicUrl);
      const { error: dbError } = await supabase
        .from('profiles')
        .update({ avatar_url: publicUrl })
        .eq('id', user.id);
      if (dbError) {
        console.error('[avatar] saving the public URL failed', dbError);
        throw new Error('Your photo uploaded but could not be saved. Try again.');
      }

      // Publish it immediately: header, chat lists, thread and profile all read
      // the same permanent public URL from the auth store.
      applyAvatar(publicUrl, publicUrl);
      await refreshProfile();
      hapticSuccess();
      push('Profile picture updated', 'success');
    } catch (e: any) {
      // The real error always goes to the console; the UI gets plain words.
      console.error('[avatar] upload failed', e);
      const message = /uploaded but could not be saved/i.test(e?.message || '')
        ? e.message
        : humanUploadError(e);
      setPhotoError({ message, retry: () => { void saveAvatar({ full }); } });
      push(message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    if (!user) return;
    setPhotoMenu(false);
    setUploading(true);
    const { error: dbError } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', user.id);
    setUploading(false);
    if (dbError) return push(dbError.message, 'error');
    await refreshProfile();
    push('Photo removed', 'success');
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('update_my_profile', {
      p_full_name: nameChanged ? name.trim() : null,
      p_bio: bioChanged ? bio.trim() : null,
      p_username: usernameChanged ? username.toLowerCase() : null
    });
    setSaving(false);

    const res = data as { error?: string; ok?: boolean } | null;
    const failure = rpcError?.message || res?.error;
    if (failure) { setError(failure); push(failure, 'error'); return; }

    // Phone is a plain profile column (the self-update guard allows it).
    if (phoneChanged && user) {
      const { error: phoneError } = await supabase
        .from('profiles')
        .update({ phone: phone.trim() ? phone.trim() : null })
        .eq('id', user.id);
      if (phoneError) { setError(phoneError.message); push(phoneError.message, 'error'); return; }
    }

    await refreshProfile();
    hapticSuccess();
    push('Profile updated', 'success');
    nav(-1);
  };

  const copyMemberId = () => {
    if (!profile?.member_id) return;
    navigator.clipboard?.writeText(profile.member_id).catch(() => {});
    hapticTap();
    push('Copied', 'success');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Screen>
      <div className="desk:hidden"><TopBar title="Edit profile" /></div>
      <div className="d-page hidden px-6 pb-4 pt-8 desk:block">
        <h1 className="d-title">Settings</h1>
        <p className="mt-1.5 text-[15px] text-muted">Profile, photo and account preferences.</p>
      </div>
      <div className="mx-auto w-full max-w-lg px-5 pb-10 pt-2 desk:grid desk:max-w-[920px] desk:grid-cols-[220px_minmax(0,1fr)] desk:items-start desk:gap-8 desk:px-6 desk:pt-2 desk:pb-20">
        {/* ---------------- photo ---------------- */}
        <div className="flex flex-col items-center desk:rounded-[20px] desk:border desk:border-edge desk:bg-surface desk:p-6">
          <button
            type="button"
            onClick={() => setPhotoMenu(true)}
            className="press relative block rounded-full"
            aria-label="Change profile picture"
          >
            <Avatar src={avatarUrl} name={profile?.full_name} email={profile?.email} size={96} ring />
            <span className="absolute -bottom-0.5 -right-0.5 grid h-8 w-8 place-items-center rounded-full bg-solid text-onbrand ring-[3px] ring-canvas">
              {uploading ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} strokeWidth={2.2} />}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setPhotoMenu(true)}
            className="press mt-2 text-[12.5px] font-semibold text-accent"
          >
            {uploading ? 'Uploading…' : 'Change photo'}
          </button>

          {photoError && (
            <div className="mt-3 w-full rounded-[16px] bg-danger/[var(--status-tint)] p-3 text-left ring-1 ring-danger/[var(--status-ring)]">
              <p className="flex items-start gap-1.5 text-[12.5px] font-medium leading-relaxed text-danger">
                <AlertCircle size={14} className="mt-0.5 shrink-0" /> {photoError.message}
              </p>
              {photoError.retry && (
                <button
                  type="button"
                  onClick={() => photoError.retry?.()}
                  disabled={uploading}
                  className="press mt-2 inline-flex h-9 items-center gap-1.5 rounded-full bg-surface px-3.5 text-[12.5px] font-semibold text-fg disabled:opacity-50"
                >
                  <RefreshCw size={13} className={uploading ? 'animate-spin' : ''} /> Retry
                </button>
              )}
            </div>
          )}
          <input
            ref={libraryRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; e.currentTarget.value = ''; if (f) pickFile(f); }}
          />
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="user"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; e.currentTarget.value = ''; if (f) pickFile(f); }}
          />
        </div>

        {/* ---------------- fields ---------------- */}
        <div className="mt-6 min-w-0 space-y-5 desk:mt-0 desk:rounded-[20px] desk:border desk:border-edge desk:bg-surface desk:p-6">
          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-[12.5px] font-semibold text-fg">
              Display name
              <span className="tnum text-[11px] font-normal text-faint">{name.trim().length}/40</span>
            </span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              autoComplete="name"
              placeholder="Your name"
              className={cn('inp', nameError && 'border-danger/60')}
            />
            {nameError && <span className="mt-1 block text-[11.5px] text-danger">{nameError}</span>}
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[12.5px] font-semibold text-fg">Phone number</span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^0-9+\s-]/g, ''))}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+251 9xx xxx xxx"
              className={cn('inp', phoneError && 'border-danger/60')}
            />
            {phoneError && <span className="mt-1 block text-[11.5px] text-danger">{phoneError}</span>}
          </label>

          <div>
            <span className="mb-1.5 block text-[12.5px] font-semibold text-fg">MelaSeek ID</span>
            <div
              className={cn(
                'flex h-[52px] items-center rounded-[14px] border bg-surface px-4 transition-colors',
                usernameInvalid ? 'border-danger/60' : 'border-hairline/[0.08] focus-within:border-accent/55'
              )}
            >
              <span className="shrink-0 pr-0.5 text-[16px] font-semibold text-faint" aria-hidden>@</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                readOnly={!!usernameLockedUntil}
                maxLength={20}
                placeholder="username"
                inputMode="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="username"
                className="min-w-0 flex-1 bg-transparent px-1 text-[16px] font-semibold text-fg outline-none placeholder:font-normal placeholder:text-faint"
              />
              {availability === 'checking' && <Loader2 size={15} className="animate-spin text-faint" />}
              {availability === 'available' && <Check size={16} className="text-ok" />}
              {(availability === 'taken' || availability === 'invalid') && <AlertCircle size={16} className="text-danger" />}
            </div>
            <div className="mt-1.5 flex items-start justify-between gap-3">
              <p className={cn(
                'text-[11.5px] leading-relaxed',
                availability === 'available' ? 'text-ok' : availability === 'taken' || availability === 'invalid' ? 'text-danger' : 'text-muted'
              )}>
                {checkMessage
                  || (availability === 'available' ? 'That MelaSeek ID is available' : 'Lowercase letters, numbers and _, 3–20 characters.')
                }
              </p>
            </div>
            {usernameLockedUntil && (
              <p className="mt-1 text-[11.5px] text-muted">
                You can change it again on{' '}
                <span className="font-semibold text-fg">
                  {usernameLockedUntil.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              </p>
            )}
          </div>

          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-[12.5px] font-semibold text-fg">
              Bio
              <span className={cn('tnum text-[11px] font-normal', bio.length > 160 ? 'text-danger' : 'text-faint')}>
                {bio.length}/160
              </span>
            </span>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value.slice(0, 160))}
              rows={3}
              maxLength={160}
              placeholder="A line about you (optional)"
              className="inp h-auto resize-none py-3 leading-relaxed"
            />
          </label>

          {/* member id, read-only */}
          <div className="flex items-center justify-between gap-3 rounded-[20px] border border-edge bg-surface px-4 py-3.5">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-muted">Member ID</p>
              <p className="tnum mt-0.5 text-[15px] font-semibold tracking-tight text-fg">
                {formatMemberId(profile?.member_id) || '—'}
              </p>
            </div>
            <button
              type="button"
              onClick={copyMemberId}
              aria-label="Copy member ID"
              className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-surface2 px-3 text-[12px] font-semibold text-fg"
            >
              {copied ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="-mt-2 text-[11px] text-faint">Your member ID is permanent and can never change.</p>
        </div>

        {error && (
          <p className="mt-4 flex items-start gap-1.5 text-[12.5px] text-danger">
            <AlertCircle size={14} className="mt-0.5 shrink-0" /> {error}
          </p>
        )}

        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          className="press mt-6 flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-solid text-[15px] font-semibold text-onbrand disabled:bg-surface2 disabled:text-faint"
        >
          {saving ? <Loader2 size={17} className="animate-spin" /> : null}
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>

      {/* photo options */}
      <Sheet open={photoMenu} onClose={() => setPhotoMenu(false)} title="Profile picture">
        <div className="space-y-1 pb-1">
          <PhotoRow
            icon={<Camera size={17} />}
            label="Take photo"
            onClick={() => cameraRef.current?.click()}
          />
          <PhotoRow
            icon={<ImagePlus size={17} />}
            label="Choose from library"
            onClick={() => libraryRef.current?.click()}
          />
          {profile?.avatar_url && (
            <PhotoRow
              icon={<Trash2 size={17} />}
              label="Remove photo"
              danger
              onClick={removeAvatar}
            />
          )}
        </div>
      </Sheet>

      {cropFile && (
        <ImageCropper
          file={cropFile}
          title="Crop photo"
          outputSize={512}
          round
          onCancel={() => setCropFile(null)}
          onSave={saveAvatar}
        />
      )}
    </Screen>
  );
}

function PhotoRow({
  icon, label, onClick, danger
}: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'press flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left',
        danger ? 'text-danger' : 'text-fg'
      )}
    >
      <span className={cn(
        'grid h-9 w-9 shrink-0 place-items-center rounded-full',
        danger ? 'bg-danger/10' : 'bg-surface2 text-muted'
      )}>{icon}</span>
      <span className="text-[14.5px] font-medium">{label}</span>
    </button>
  );
}
