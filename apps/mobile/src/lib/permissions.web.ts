// Browsers are only for trying the app, so nothing is asked for there.
export type Permission = "notifications" | "camera" | "contacts";
export const permissionsToAsk = async (): Promise<Permission[]> => [];
export const askFor = async (_permission: Permission) => false;
