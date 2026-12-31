export const keepCopy = (uri: string) => uri;
export function removeCopy(_uri: string) {}
export const readPicture = async (uri: string): Promise<ArrayBuffer | null> => (await fetch(uri)).arrayBuffer();
export function keep(_name: string, _text: string | null) {}
export const readKept = (_name: string): string | null => null;
