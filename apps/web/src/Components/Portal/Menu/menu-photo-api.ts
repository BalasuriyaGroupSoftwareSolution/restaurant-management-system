import { API_URL } from '../../../constants';
import { dfApi } from '../../../API/dineflowApi';

/** The photo's full address: the API serves menu photos at /menu-images/... */
export const photoUrl = (imagePath: string | null | undefined) => (imagePath ? `${API_URL}${imagePath}` : null);

/** Longest side of an uploaded photo. Enough for a till tile and a dashboard preview. */
const MAX_SIDE = 1024;

/**
 * Shrinks a photo in the browser before it is sent: phone photos are often
 * 5 MB or more, and the tills only need a small one. Sends a JPEG.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Use a JPG, PNG or WebP photo.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; // a transparent PNG gets a white background
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The photo could not be read.'))), 'image/jpeg', 0.82));
}

/** Sends the item's photo (replacing any old one). */
export async function uploadPhoto(tenantId: string | null, productId: string, photo: Blob): Promise<void> {
  const form = new FormData();
  form.append('image', photo, 'photo.jpg');
  await dfApi('post', `/menu/products/${productId}/image`, tenantId, form);
}

export async function removePhoto(tenantId: string | null, productId: string): Promise<void> {
  await dfApi('delete', `/menu/products/${productId}/image`, tenantId);
}

