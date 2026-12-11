import {
  Bot,
  BookOpen,
  FileSearch,
  Files,
  House,
  Languages,
  Menu,
  Scale,
  Settings,
  UserRound,
} from "lucide-react";

export const routes = {
  home: ["/", "Home", "މައި ޞަފްޙާ", House],
  assistant: ["/assistant", "AI Assistant", "އެއައި އެހީ", Bot],
  translator: ["/translator", "Translator", "ތަރުޖަމާ", Languages],
  library: ["/library", "Document Library", "ލިޔުންތަކުގެ ލައިބްރަރީ", Files],
  legal: ["/legal-library", "Legal Library", "ޤާނޫނީ ލައިބްރަރީ", Scale],
  clauses: ["/clause-explorer", "Clause Explorer", "މާއްދާތައް", FileSearch],
  corpus: ["/corpus", "Corpus Studio", "ކޯޕަސް ސްޓޫޑިއޯ", BookOpen],
  settings: ["/settings", "Settings", "ސެޓިންގްސް", Settings],
  account: ["/account", "Account", "އެކައުންޓު", UserRound],
  more: ["", "More", "އިތުރު", Menu],
} as const;
export type Route = keyof typeof routes;
export const groups: Route[][] = [
  ["home", "library", "assistant", "translator"],
  ["legal", "clauses"],
  ["settings", "account"],
];
