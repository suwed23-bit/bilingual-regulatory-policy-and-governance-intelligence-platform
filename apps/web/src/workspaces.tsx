import { useEffect, useState } from "react";
import { PrivateLibrary } from "./library.js";
import {
  identitySchema,
  workspaceListSchema,
  workspaceSchema,
} from "../../../packages/contracts/src/index.js";
import type {
  Preferences,
  Workspace,
} from "../../../packages/contracts/src/index.js";

const labels = {
  en: {
    title: "Workspaces",
    signIn: "Sign in",
    signOut: "Sign out",
    select: "Select a workspace",
    empty: "You have no active workspace memberships.",
    denied: "This workspace is unavailable.",
    error: "Workspace access is temporarily unavailable.",
    loading: "Loading workspaces",
  },
  dv: {
    title: "ވާކްސްޕޭސް",
    signIn: "ލޮގިން",
    signOut: "ލޮގްއައުޓް",
    select: "ވާކްސްޕޭސް ހޮވާ",
    empty: "ވާކްސްޕޭސް އެއް ނެތް.",
    denied: "މި ވާކްސްޕޭސް ލިބެން ނެތް.",
    error: "ވާކްސްޕޭސް ހުޅުވެން ނެތް.",
    loading: "ވާކްސްޕޭސް ލޯޑު ކުރަނީ",
  },
};

type State =
  | { status: "loading" | "disabled" | "signedOut" | "error" }
  | { status: "signedIn"; workspaces: Workspace[] };

export function WorkspaceAccess({ locale }: { locale: Preferences["locale"] }) {
  const copy = labels[locale];
  const [state, setState] = useState<State>({ status: "loading" });
  const [selection, setSelection] = useState("");
  const [detail, setDetail] = useState<Workspace | undefined>();
  const [detailError, setDetailError] = useState<
    "denied" | "error" | undefined
  >();

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const session = await fetch("/api/v1/auth/session", {
          signal: controller.signal,
        });
        if (!session.ok) throw new Error("Session unavailable");
        const identity = identitySchema.parse(await session.json());
        if (!identity.enabled) return setState({ status: "disabled" });
        if (!identity.signedIn) return setState({ status: "signedOut" });
        const response = await fetch("/api/v1/workspaces", {
          signal: controller.signal,
        });
        if (response.status === 401) return setState({ status: "signedOut" });
        if (!response.ok) throw new Error("Workspace list unavailable");
        setState({
          status: "signedIn",
          workspaces: workspaceListSchema.parse(await response.json()),
        });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selection) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          `/api/v1/workspaces/${encodeURIComponent(selection)}`,
          { signal: controller.signal },
        );
        if (response.status === 401) {
          setSelection("");
          return setState({ status: "signedOut" });
        }
        if (response.status === 404) return setDetailError("denied");
        if (!response.ok) throw new Error("Workspace unavailable");
        setDetail(workspaceSchema.parse(await response.json()));
      } catch {
        if (!controller.signal.aborted) setDetailError("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [selection]);

  async function signOut() {
    setDetailError(undefined);
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Logout failed");
      setSelection("");
      setDetail(undefined);
      setState({ status: "signedOut" });
    } catch {
      setDetailError("error");
    }
  }

  if (state.status === "disabled") return null;

  return (
    <section aria-labelledby="workspace-heading" className="workspace-access">
      <h2 id="workspace-heading">{copy.title}</h2>
      {state.status === "loading" && <p role="status">{copy.loading}</p>}
      {state.status === "error" && <p role="alert">{copy.error}</p>}
      {state.status === "signedOut" && (
        <a className="workspace-action" href="/api/v1/auth/login">
          {copy.signIn}
        </a>
      )}
      {state.status === "signedIn" && (
        <>
          <button
            className="workspace-action"
            type="button"
            onClick={() => void signOut()}
          >
            {copy.signOut}
          </button>
          {state.workspaces.length === 0 ? (
            <p>{copy.empty}</p>
          ) : (
            <label>
              {copy.select}
              <select
                value={selection}
                onChange={(event) => {
                  setDetail(undefined);
                  setDetailError(undefined);
                  setSelection(event.target.value);
                }}
              >
                <option value="">—</option>
                {state.workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {selection && !detail && !detailError && (
            <p role="status">{copy.loading}</p>
          )}
          {detail && (
            <p role="status">
              <bdi>{detail.name}</bdi>
            </p>
          )}
          {detailError && <p role="alert">{copy[detailError]}</p>}
          {detail && (
            <PrivateLibrary
              key={detail.id}
              workspace={detail}
              locale={locale}
            />
          )}
        </>
      )}
    </section>
  );
}
