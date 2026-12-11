// Fotos aus der Handykamera für den Upload vorbereiten: auf höchstens 2000 px verkleinern
// und als JPEG speichern. Das spart mobiles Datenvolumen, bleibt unter der 10-MB-Grenze und
// wandelt Formate wie HEIC (iPhone) in ein vom Server akzeptiertes Format um.
export const PROOF_MAX_EDGE = 2000;
export const PROOF_JPEG_QUALITY = 0.85;

export function scaledSize(width, height, maxEdge = PROOF_MAX_EDGE) {
  const longest = Math.max(width, height);
  if (!longest || longest <= maxEdge) return { width, height };
  const factor = maxEdge / longest;
  return { width: Math.round(width * factor), height: Math.round(height * factor) };
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* Fallback unten */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareProofImage(file, { name = 'transportschein.jpg' } = {}) {
  const image = await decode(file).catch(() => { throw new Error('Foto konnte nicht gelesen werden. Bitte erneut aufnehmen.'); });
  const { width, height } = scaledSize(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  image.close?.();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', PROOF_JPEG_QUALITY));
  if (!blob) throw new Error('Foto konnte nicht verarbeitet werden. Bitte erneut aufnehmen.');
  return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
}
