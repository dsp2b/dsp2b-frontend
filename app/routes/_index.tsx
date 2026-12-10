import { LoaderFunction } from "react-router";
import { i18nRedirect } from "~/utils/i18n.server";

export const loader: LoaderFunction = i18nRedirect;

export default function Index() {
  return <div>Redirect</div>;
}
