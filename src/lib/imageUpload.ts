import { supabase } from '@/lib/supabase';
import { blobHash, buildSquareImages, decodeImage, validateImageFile } from '@/lib/image';

export interface UploadedObject {
  fileKey: string;
  /** Permanent public URL when the bucket has a public domain configured. */
  publicUrl: string | null;
  /** Short-lived URL for the object, when the server could sign one. */
  downloadUrl: string | null;
}

/** Base64 without blowing the argument stack on a large blob. */
async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Turn whatever went wrong into something a person can act on. The raw error is
 * logged by the caller; this is only what the UI shows.
 */
export function humanUploadError(error: unknown): string {
  const message = [
    (error as { message?: string })?.message,
    (error as { context?: { status?: number } })?.context?.status?.toString(),
    error instanceof Error ? error.message : '',
  ].filter(Boolean).join(' ');

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline) return 'No connection. Check your internet and try again.';
  if (/failed to fetch|networkerror|network request failed|load failed|err_internet|err_network|timed? ?out/i.test(message)) {
    return 'No connection. Check your internet and try again.';
  }
  if (/413|too large|larger than/i.test(message)) return 'That image is too large. Choose a smaller one.';
  if (/not an image|content-type|unsupported|invalid image/i.test(message)) {
    return 'That file is not supported. Choose a JPG, PNG or WebP image.';
  }
  if (/401|403|jwt|unauthori[sz]ed|forbidden|token/i.test(message)) {
    return 'Your session expired. Sign in again and retry.';
  }
  return 'The upload did not finish. Check your connection and try again.';
}

/**
 * Upload one blob through our own edge function.
 *
 * Uploading straight from the browser to R2 with a pre-signed PUT depends on the
 * bucket's CORS rules; when they are missing the browser blocks the request and
 * `fetch` throws a bare "Failed to fetch" that no code can explain to a user.
 * The function now writes the object server-side, so CORS is out of the picture.
 * The pre-signed path is kept as a fallback for an older deployment.
 */
export async function uploadBlobToR2(
  blob: Blob,
  fileName: string,
  contentType = blob.type || 'application/octet-stream'
): Promise<UploadedObject> {
  const fileBase64 = await blobToBase64(blob);

  const { data, error } = await supabase.functions.invoke('r2-upload', {
    body: {
      fileName,
      contentType,
      size: blob.size,
      kind: contentType.startsWith('image/') ? 'image' : undefined,
      fileBase64,
    },
  });

  if (error) {
    console.error('[upload] r2-upload failed', error);
    throw new Error(humanUploadError(error));
  }

  if (typeof data?.fileKey === 'string' && data.fileKey) {
    return {
      fileKey: data.fileKey as string,
      publicUrl: typeof data?.publicUrl === 'string' ? (data.publicUrl as string) : null,
      downloadUrl: typeof data?.downloadUrl === 'string' ? (data.downloadUrl as string) : null,
    };
  }

  // Older deployment: it only returns a pre-signed PUT URL.
  if (typeof data?.uploadUrl === 'string') {
    try {
      const res = await fetch(data.uploadUrl as string, {
        method: 'PUT',
        body: blob,
        headers: { 'Content-Type': contentType },
      });
      if (!res.ok) {
        console.error('[upload] direct R2 PUT failed', res.status, res.statusText);
        throw new Error('The upload did not finish. Try again.');
      }
      return { fileKey: data.fileKey as string, publicUrl: null, downloadUrl: null };
    } catch (e) {
      console.error('[upload] direct R2 PUT threw', e);
      throw new Error(humanUploadError(e));
    }
  }

  throw new Error('The upload did not finish. Try again.');
}

/**
 * Product cover pipeline: validate → 1024 square + 512 thumbnail → R2.
 * Cards use the thumbnail; the product page uses the full 1024 image.
 */
export async function uploadProductImage(file: File, ownerId: string) {
  const invalid = validateImageFile(file);
  if (invalid) throw new Error(invalid);

  const img = await decodeImage(file);
  const { full, thumb } = await buildSquareImages(img);
  const hash = await blobHash(full);
  const base = `${ownerId}/products/${hash}`;

  const [fullKey, thumbKey] = await Promise.all([
    uploadBlobToR2(full, `${base}.webp`, 'image/webp'),
    uploadBlobToR2(thumb, `${base}-512.webp`, 'image/webp'),
  ]);

  return { fullKey: fullKey.fileKey, thumbKey: thumbKey.fileKey };
}
