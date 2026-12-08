import { Suspense, lazy, useEffect, useRef } from "react";
import { Menu, PanelLeft, Search, X } from "lucide-react";
import {
  Link,
  NavLink,
  Navigate,
  Route as RouterRoute,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import { WorkspaceAccess, useWorkspace } from "./workspaces.js";
import { Home } from "./home.js";
import { SettingsPage } from "./settings.js";
import { groups, planned, routes } from "./routes.js";
import type { Route } from "./routes.js";
import type { Settings } from "./preferences.js";

const PrivateLibrary = lazy(async () => ({
  default: (await import("./library.js")).PrivateLibrary,
}));
const Translator = lazy(async () => ({
  default: (await import("./translator.js")).Translator,
}));

const LegalLibrary = lazy(async () => ({
  default: (await import("./legal-library.js")).LegalLibrary,
}));
const ClauseExplorer = lazy(async () => ({
  default: (await import("./clause-explorer.js")).ClauseExplorer,
}));

const CorpusStudio = lazy(async () => ({
  default: (await import("./corpus.js")).CorpusStudio,
}));

export function Shell({
  settings,
  update,
}: {
  settings: Settings;
  update: (settings: Settings) => void;
}) {
  const dv = settings.locale === "dv";
  const name = (id: Route) => routes[id][dv ? 2 : 1];
  const location = useLocation();
  const drawer = useRef<HTMLDialogElement>(null);
  const access = useWorkspace();
  const workspace = access.detail;
  const AccountIcon = routes.account[3];
  const route = groups
    .flat()
    .find(
      (id) =>
        routes[id][0] === location.pathname ||
        (id !== "home" && location.pathname.startsWith(routes[id][0] + "/")),
    );
  useEffect(() => {
    document.title = `${route ? routes[route][dv ? 2 : 1] : "Page unavailable"} · PolicyBridge`;
  }, [route, dv]);
  useEffect(() => {
    drawer.current?.close();
  }, [location.key]);
  function item(id: Route, mobile = false) {
    const [path, , , Icon] = routes[id];
    const title = name(id);
    if (id === "more")
      return (
        <button
          key={id}
          className="nav-item"
          onClick={() => drawer.current?.showModal()}
        >
          <Icon aria-hidden="true" />
          <span>{title}</span>
        </button>
      );
    return (
      <NavLink
        key={id}
        className="nav-item"
        to={path}
        end={id === "home"}
        title={title}
        aria-label={title}
      >
        <Icon aria-hidden="true" />
        <span>
          {mobile && id === "library" && !dv
            ? "Library"
            : mobile && id === "translator" && !dv
              ? "Translate"
              : title}
        </span>
      </NavLink>
    );
  }
  const navigation = groups.map((group) => (
    <div className="nav-group" key={group[0]}>
      {group.map((id) => item(id))}
    </div>
  ));
  const unavailable = (
    <p>
      {dv
        ? "ލޮގިންކޮށް ވާކްސްޕޭސް ހޮވާ"
        : "Sign in and select a workspace to use this page."}
    </p>
  );
  return (
    <>
      <a className="skip" href="#content">
        {dv ? "މައިކަމަށް ދާ" : "Skip to content"}
      </a>
      <div className="application" data-collapsed={settings.collapsed}>
        <aside className="desktop-nav">
          <div className="sidebar-heading">
            {!settings.collapsed && (
              <Link className="wordmark" to={settings.landing} lang="en">
                PolicyBridge
              </Link>
            )}
            <button
              className="icon-action"
              type="button"
              aria-label={dv ? "ސައިޑްބާ" : "Toggle sidebar"}
              title={dv ? "ސައިޑްބާ" : "Toggle sidebar"}
              aria-expanded={!settings.collapsed}
              onClick={() =>
                update({ ...settings, collapsed: !settings.collapsed })
              }
            >
              <PanelLeft aria-hidden="true" />
            </button>
          </div>
          <nav aria-label={dv ? "މައި ނެވިގޭޝަން" : "Main navigation"}>
            {navigation}
          </nav>
        </aside>
        <div className="application-body">
          <header className="app-header">
            <button
              className="icon-action mobile-menu"
              aria-label={name("more")}
              onClick={() => drawer.current?.showModal()}
            >
              <Menu aria-hidden="true" />
            </button>
            <Link
              className="wordmark mobile-brand"
              to={settings.landing}
              lang="en"
            >
              PolicyBridge
            </Link>
            <WorkspaceAccess locale={settings.locale} access={access} />
            <button
              className="icon-action"
              disabled
              aria-label={dv ? "ހޯދުން މިހާރު ނެތް" : "Global search is planned"}
              title={dv ? "ހޯދުން މިހާރު ނެތް" : "Global search is planned"}
            >
              <Search aria-hidden="true" />
            </button>
            <Link
              className="icon-action"
              to="/account"
              aria-label={name("account")}
              title={name("account")}
            >
              <AccountIcon aria-hidden="true" />
            </Link>
          </header>
          <main id="content" tabIndex={-1}>
            <Suspense
              fallback={<p role="status">{dv ? "ލޯޑު ކުރަނީ" : "Loading page"}</p>}
            >
              <Routes>
                <RouterRoute
                  path="/"
                  element={
                    <Home
                      key={workspace?.id}
                      workspace={workspace}
                      preview={access.state.status === "disabled"}
                      locale={settings.locale}
                    />
                  }
                />
                <RouterRoute
                  path="/library/:documentId?"
                  element={
                    workspace ? (
                      <LibraryPage
                        key={workspace.id}
                        workspace={workspace}
                        locale={settings.locale}
                      />
                    ) : (
                      <>
                        <h1>{name("library")}</h1>
                        {unavailable}
                      </>
                    )
                  }
                />
                <RouterRoute
                  path="/translator/:documentId?"
                  element={
                    workspace ? (
                      <TranslatorPage
                        key={workspace.id}
                        workspace={workspace}
                        locale={settings.locale}
                      />
                    ) : (
                      <>
                        <h1>{name("translator")}</h1>
                        {unavailable}
                      </>
                    )
                  }
                />
                <RouterRoute
                  path="/corpus"
                  element={
                    workspace ? (
                      <CorpusStudio
                        key={workspace.id}
                        workspace={workspace}
                        locale={settings.locale}
                      />
                    ) : (
                      <>
                        <h1>{name("corpus")}</h1>
                        {unavailable}
                      </>
                    )
                  }
                />
                <RouterRoute
                  path="/settings"
                  element={
                    <SettingsPage
                      current={settings}
                      change={update}
                      workspace={workspace}
                    />
                  }
                />
                <RouterRoute
                  path="/account"
                  element={
                    <>
                      <h1>{name("account")}</h1>
                      {workspace ? (
                        <p>
                          <bdi>{workspace.name}</bdi> ·{" "}
                          <bdi lang="en">{workspace.role}</bdi>
                        </p>
                      ) : (
                        unavailable
                      )}
                    </>
                  }
                />
                <RouterRoute
                  path="/legal-framework"
                  element={<Navigate to="/legal-library" replace />}
                />
                <RouterRoute
                  path="/legal-library/:documentId?"
                  element={
                    workspace ? (
                      <LegalLibrary
                        key={workspace.id}
                        workspace={workspace}
                        locale={settings.locale}
                      />
                    ) : (
                      <>
                        <h1>{name("legal")}</h1>
                        {unavailable}
                      </>
                    )
                  }
                />
                <RouterRoute
                  path="/clause-explorer"
                  element={
                    workspace ? (
                      <ClauseExplorer
                        key={workspace.id}
                        workspace={workspace}
                        locale={settings.locale}
                      />
                    ) : (
                      <>
                        <h1>{name("clauses")}</h1>
                        {unavailable}
                      </>
                    )
                  }
                />
                <RouterRoute
                  path="/clause-explorer/:documentId/versions/:sequence/:provisionId?/:revision?"
                  element={
                    workspace ? (
                      <ClauseExplorer
                        key={workspace.id}
                        workspace={workspace}
                        locale={settings.locale}
                      />
                    ) : (
                      <>
                        <h1>{name("clauses")}</h1>
                        {unavailable}
                      </>
                    )
                  }
                />
                {planned.map((id) => (
                  <RouterRoute
                    key={id}
                    path={routes[id][0]}
                    element={
                      <>
                        <h1>{name(id)}</h1>
                        <p>
                          {dv
                            ? "މި ޚިދުމަތް ފަހުން ލިބޭނެ. ފުރަތަމަ ލިޔުންތަކާއި ތަރުޖަމާ ތައްޔާރު ކުރެވޭނެ."
                            : "Planned. This module will use reviewed documents and clause-level source references."}
                        </p>
                        <Link to="/library">{name("library")}</Link>
                      </>
                    }
                  />
                ))}
                <RouterRoute
                  path="*"
                  element={
                    <>
                      <h1>{dv ? "ޞަފްޙާ ނުލިބުނު" : "Page unavailable"}</h1>
                      <Link to="/">{name("home")}</Link>
                    </>
                  }
                />
              </Routes>
            </Suspense>
          </main>
        </div>
      </div>
      <nav
        className="mobile-shortcuts"
        aria-label={dv ? "މޮބައިލް ޝޯޓްކަޓް" : "Mobile shortcuts"}
      >
        {settings.shortcuts.map((id) => item(id, true))}
      </nav>
      <dialog
        ref={drawer}
        className="mobile-drawer"
        aria-label={dv ? "މައި ނެވިގޭޝަން" : "Main navigation"}
      >
        <button
          className="icon-action"
          aria-label={dv ? "ބަންދުކުރޭ" : "Close menu"}
          onClick={() => drawer.current?.close()}
        >
          <X aria-hidden="true" />
        </button>
        <nav>{navigation}</nav>
      </dialog>
    </>
  );
}

type WorkspaceProps = Pick<Parameters<typeof Home>[0], "locale"> & {
  workspace: NonNullable<Parameters<typeof Home>[0]["workspace"]>;
};
function LibraryPage(props: WorkspaceProps) {
  const { documentId } = useParams();
  return <PrivateLibrary {...props} documentId={documentId} />;
}
function TranslatorPage(props: WorkspaceProps) {
  const { documentId } = useParams();
  return <Translator key={documentId} {...props} documentId={documentId} />;
}
