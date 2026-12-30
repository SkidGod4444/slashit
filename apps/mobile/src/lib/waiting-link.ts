/** A link that opened the app: an invite to a group, or what someone owes a friend. */
export type AppLink = { pathname: "/join" | "/pay"; params: { code: string } };

let waiting: AppLink | null = null;

/** Keeps it until the app can use it, which is after signing in for someone new. */
export const keepLink = (link: AppLink) => void (waiting = link);
export const waitingLink = () => waiting;
export const forgetLink = () => void (waiting = null);

let open = false;

/** Whether Home is there. Before that, nothing that opens the app can be shown, and Home looks for it when it comes. */
export const setHomeOpen = (now: boolean) => void (open = now);
export const isHomeOpen = () => open;
