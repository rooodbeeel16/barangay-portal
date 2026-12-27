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
