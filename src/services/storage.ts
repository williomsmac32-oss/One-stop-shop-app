export const uploadProductImage = async (imageFile: File) => {
  const formData = new FormData();
  formData.append('image', imageFile);

  const apiKey = import.meta.env.VITE_IMGBB_API_KEY;

  if (!apiKey) {
    throw new Error("ImgBB API key is missing in environment variables.");
  }

  const response = await fetch(`https://api.imgbb.com/1/upload?key=${apiKey}`, {
    method: 'POST',
    body: formData,
  });

  const data = await response.json();

  if (!data.success) {
    throw new Error(data.error?.message || 'ImgBB upload failed');
  }

  return data.data.url;
};
