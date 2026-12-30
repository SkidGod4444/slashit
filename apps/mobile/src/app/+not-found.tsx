import { Redirect } from "expo-router";

/** A link to a page that does not exist leads Home, instead of to Expo's own error page. */
export default function NotFound() {
  return <Redirect href="/" />;
}
