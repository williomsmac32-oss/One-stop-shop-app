export const uploadProductImage = async (imageFile: File) => {
  const formData = new FormData();
  formData.append('file', imageFile);
  
  const preset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;

  if (!preset || !cloudName) {
    throw new Error("Cloudinary credentials missing in Vercel.");
  }

  formData.append('upload_preset', preset as string);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: 'POST',
    body: formData,
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error?.message || 'Cloudinary upload failed');
  }

  return data.secure_url; 
};
