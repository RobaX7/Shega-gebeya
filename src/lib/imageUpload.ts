import { supabase } from '@/lib/supabase';
import { blobHash, buildSquareImages, decodeImage, validateImageFile } from '@/lib/image';

/** PUT one blob to R2 through the existing upload function. */
export async function uploadBlobToR2(blob: Blob, fileName: string, contentType = blob.type || 'application/octet-stream') {
  const { data, error } = await supabase.functions.invoke('r2-upload', {
    body: {
      fileName,
      contentType,
      size: blob.size,
      kind: contentType.startsWith('image/') ? 'image' : undefined
    }
  });
  if (error || !data?.uploadUrl) throw new Error(error?.message || 'Could not get an upload URL.');

  const res = await fetch(data.uploadUrl as string, {
    method: 'PUT',
    body: blob,
    headers: { 'Content-Type': contentType }
  });
  if (!res.ok) throw new Error('The upload did not finish. Check your connection and try again.');
  return data.fileKey as string;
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
    uploadBlobToR2(thumb, `${base}-512.webp`, 'image/webp')
  ]);

  return { fullKey, thumbKey };
}
