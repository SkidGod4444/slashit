// The web build is only for trying the app during development.
export const loadSecret = async (key: string) => localStorage.getItem(key);
export const saveSecret = async (key: string, value: string | null) =>
  value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value);
