import * as SecureStore from "expo-secure-store";

export const loadSecret = (key: string) => SecureStore.getItemAsync(key);
export const saveSecret = (key: string, value: string | null) =>
  value === null ? SecureStore.deleteItemAsync(key) : SecureStore.setItemAsync(key, value);
