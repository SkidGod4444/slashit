import { requireOptionalNativeModule } from "expo";

/** Older builds and other platforms have no Android worker. */
export const reminders = requireOptionalNativeModule<{
  selectAccount(owner: string): Promise<void>;
  replace(owner: string, plan: string): Promise<void>;
}>("RepaymentReminders");
