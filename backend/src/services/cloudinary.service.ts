import { v2 as cloudinary } from 'cloudinary';

// Credentials come from the CLOUDINARY_URL environment variable

/**
 * Store an image in Cloudinary, shrunk to fit 800x800 to save quota.
 * Passing an id overwrites the earlier image with that id.
 */
export function uploadImage(buffer: Buffer, folder: string, id?: string): Promise<{ filename: string; url: string }> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `barangay/${folder}`,
        public_id: id,
        overwrite: true,
        resource_type: 'image',
        allowed_formats: ['jpg', 'png'],
        transformation: [{ width: 800, height: 800, crop: 'limit', quality: 'auto' }],
      },
      (err, result) => {
        if (err || !result) return reject(err || new Error('Cloudinary upload failed'));
        resolve({ filename: result.public_id, url: result.secure_url });
      },
    );
    stream.end(buffer);
  });
}

/*
 * Resident ID photos use Cloudinary's "authenticated" type: the file cannot be
 * opened without a URL signed with our secret, and that URL never leaves the server.
 */
export interface IdImage {
  publicId: string;
  format: string;
}

export function uploadIdImage(buffer: Buffer): Promise<IdImage> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'barangay/ids',
        type: 'authenticated',
        resource_type: 'image',
        allowed_formats: ['jpg', 'png'],
        // Larger than other photos so the text on the ID stays readable
        transformation: [{ width: 2000, height: 2000, crop: 'limit', quality: 'auto:good' }],
      },
      (err, result) => {
        if (err || !result) return reject(err || new Error('Cloudinary upload failed'));
        resolve({ publicId: result.public_id, format: result.format });
      },
    );
    stream.end(buffer);
  });
}

export async function downloadIdImage({ publicId, format }: IdImage): Promise<{ buffer: Buffer; contentType: string }> {
  const url = cloudinary.url(publicId, { type: 'authenticated', sign_url: true, secure: true, format });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Cloudinary download failed: ${res.status}`);
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') || 'image/jpeg',
  };
}

export async function deleteIdImage({ publicId }: IdImage): Promise<void> {
  const { result } = await cloudinary.uploader.destroy(publicId, { type: 'authenticated', invalidate: true });
  if (result !== 'ok' && result !== 'not found') throw new Error(`Cloudinary delete failed: ${result}`);
}
