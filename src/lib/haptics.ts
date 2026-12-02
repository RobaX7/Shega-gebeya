/**
 * Light haptics, never a hard dependency failure.
 *
 * The native Capacitor Taptic engine is used when the app runs in a Capacitor
 * shell; in a plain browser (and in tests) this quietly does nothing except a
 * gentle `navigator.vibrate` where the platform allows it.
 */
let mod: any = null;
let tried = false;

async function load() {
  if (tried) return mod;
  tried = true;
  try {
    mod = await import('@capacitor/haptics');
  } catch {
    mod = null;
  }
  return mod;
}

export async function hapticTap() {
  const m = await load();
  if (m?.Haptics) {
    try {
      await m.Haptics.impact({ style: m.ImpactStyle.Light });
      return;
    } catch { /* fall through */ }
  }
  try {
    navigator.vibrate?.(8);
  } catch { /* ignore */ }
}

export async function hapticSuccess() {
  const m = await load();
  if (m?.Haptics) {
    try {
      await m.Haptics.notification({ type: m.NotificationType.Success });
      return;
    } catch { /* fall through */ }
  }
  try {
    navigator.vibrate?.([8, 40, 12]);
  } catch { /* ignore */ }
}
