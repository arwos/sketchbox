import { HomePage } from "@/pages/home";
import { LocaleProvider } from "../i18n/LocaleProvider";

export function App() {
  return (
    <LocaleProvider>
      <HomePage />
    </LocaleProvider>
  );
}
