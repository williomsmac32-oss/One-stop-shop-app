const envAdminPassword = import.meta.env.VITE_ADMIN_PASSWORD?.trim();

export const ADMIN_PASSWORD: string = envAdminPassword || 'Econbillions';
