const envAccessPassword = import.meta.env.VITE_ADMIN_ACCESS_PASSWORD?.trim();
const envLoginPassword = import.meta.env.VITE_ADMIN_LOGIN_PASSWORD?.trim();

export const ADMIN_ACCESS_PASSWORD: string =
  envAccessPassword || 'ECONBILLIONS';

export const ADMIN_LOGIN_PASSWORD: string =
  envLoginPassword || 'ECONBILLIONS';

export const ADMIN_PASSWORD: string = ADMIN_LOGIN_PASSWORD;
