import { useEffect, useState } from "react";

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

export function useWorkspace() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [selection, setSelection] = useState(() => {
    try {
      const stored = sessionStorage.getItem("policybridge.workspace") ?? "";
      return /^[0-9a-f-]{36}$/i.test(stored) ? stored : "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    try {
      if (selection)
        sessionStorage.setItem("policybridge.workspace", selection);
      else sessionStorage.removeItem("policybridge.workspace");
    } catch {
      // The selection remains available for this page.
    }
  }, [selection]);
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
        if (controller.signal.aborted) return;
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

  function select(id: string) {
    setDetail(undefined);
    setDetailError(undefined);
    setSelection(id);
  }

  useEffect(() => {
    if (!selection) return;
    let active = true;
    async function verify() {
      try {
        const response = await fetch(`/api/v1/workspaces/${selection}`);
        if (!active) return;
        if (response.status === 401) {
          setSelection("");
          setDetail(undefined);
          setState({ status: "signedOut" });
        } else if (response.status === 404) {
          setDetail(undefined);
          setDetailError("denied");
        }
      } catch {
        // Individual document requests still enforce current access.
      }
    }
    window.addEventListener("focus", verify);
    return () => {
      active = false;
      window.removeEventListener("focus", verify);
    };
  }, [selection]);

  return {
    state,
    selection,
    detail: state.status === "signedIn" ? detail : undefined,
    detailError,
    select,
    signOut,
  };
}

export function WorkspaceAccess({
  locale,
  access,
}: {
  locale: Preferences["locale"];
  access: ReturnType<typeof useWorkspace>;
}) {
  const { state, selection, detail, detailError, select, signOut } = access;
  const copy = labels[locale];
  if (state.status === "disabled")
    return (
      <p>
        {locale === "dv"
          ? "ލޮގިން ނުކުރެވޭ"
          : "Sign-in is unavailable in this preview."}
      </p>
    );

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
                onChange={(event) => select(event.target.value)}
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
        </>
      )}
    </section>
  );
}
