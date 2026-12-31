import { Dialog } from "../components/dialog";
import { present } from "../components/overlay";

/** Says something that needs no answer. */
export const tell = (title: string, message?: string) => present((close) => <Dialog title={title} message={message} choice={{ label: "OK", onPress: close }} />);

/** Asks something. It stays until one of the two buttons is pressed. */
export function ask(title: string, message: string, action: string, { danger = false, no = "Cancel", picture }: { danger?: boolean; no?: string; picture?: string } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    present(
      (close) => {
        const answer = (yes: boolean) => () => {
          close();
          resolve(yes);
        };
        return <Dialog title={title} message={message} picture={picture} cancel={{ label: no, onPress: answer(false) }} choice={{ label: action, danger, onPress: answer(true) }} />;
      },
      { locked: true },
    );
  });
}
