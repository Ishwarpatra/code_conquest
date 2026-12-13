import { useCallback, useState } from "react";
import { messageFrom } from "../api/errors";
import type { Role, Stage, UserProfile } from "../api/types";
import { Notice, Spinner } from "../components/ui";
import { useLoad } from "../hooks/useLoad";
import { useSession } from "../session/Session";
import { ROLE } from "../status";

export function AdminPage() {
  const { api, mode } = useSession();
  const load = useCallback((signal: AbortSignal) => api.users(signal), [api]);
  const users = useLoad(load);

  return (
    <div className="workspace">
      <div className="intro">
        <p className="eyebrow">Admin</p>
        <h1>People and roles</h1>
        <p className="lede">
          Set who is a project team member, reviewer or admin, and which stages each reviewer covers by default. New
          projects are assigned to reviewers by these stages; change a single project's reviewers on its Review board.
        </p>
      </div>
      {mode === "cognito" ? (
        <Notice tone="info">
          People appear here after they first sign in. Members of the Cognito group <code>admin</code> are always admins.
        </Notice>
      ) : null}
      {users.error ? <Notice tone="error" title="Couldn't load users">{users.error.message}</Notice> : null}
      {!users.data && users.loading ? <Spinner label="Loading users…" /> : null}
      {users.data ? (
        <div className="card table-wrap">
          <table className="table users-table">
            <caption className="sr-only">Users</caption>
            <thead>
              <tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Default stages</th><th scope="col"><span className="sr-only">Save</span></th></tr>
            </thead>
            <tbody>
              {users.data.map((u) => <UserRow key={u.id} user={u} onSaved={users.reload} />)}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function UserRow({ user, onSaved }: { user: UserProfile; onSaved: () => void }) {
  const { api, user: me } = useSession();
  const [role, setRole] = useState<Role>(user.role);
  const [stages, setStages] = useState<Stage[]>(user.stages);
  const [state, setState] = useState<{ busy: boolean; msg: string | null; ok: boolean }>({ busy: false, msg: null, ok: false });
  const dirty = role !== user.role || stages.join() !== user.stages.join();

  async function save() {
    setState({ busy: true, msg: null, ok: false });
    try {
      await api.updateUser(user.id, { role, stages: role === "team" ? [] : stages });
      setState({ busy: false, msg: "Saved", ok: true });
      onSaved();
    } catch (e) {
      setState({ busy: false, msg: messageFrom(e), ok: false });
    }
  }

  return (
    <tr>
      <th scope="row">
        {user.name}
        <div className="dim small">{user.title}</div>
      </th>
      <td>
        <label className="sr-only" htmlFor={`role-${user.id}`}>Role for {user.name}</label>
        <select id={`role-${user.id}`} className="input input-sm" value={role} disabled={user.id === me.id} onChange={(e) => setRole(e.target.value as Role)}>
          {(["team", "reviewer", "admin"] as Role[]).map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}
        </select>
      </td>
      <td>
        <fieldset className="stage-boxes" disabled={role === "team"}>
          <legend className="sr-only">Default stages for {user.name}</legend>
          {([1, 2, 3] as Stage[]).map((s) => (
            <label key={s} className="check inline">
              <input type="checkbox" checked={stages.includes(s)} onChange={(e) => setStages((x) => (e.target.checked ? [...x, s].sort() : x.filter((v) => v !== s)))} />
              <span>{s}</span>
            </label>
          ))}
        </fieldset>
      </td>
      <td>
        <button type="button" className="btn btn-sm" disabled={!dirty || state.busy} onClick={save}>{state.busy ? "Saving…" : "Save"}</button>
        {state.msg ? <span className={state.ok ? "ok-msg" : "field-error"} role={state.ok ? "status" : "alert"}> {state.msg}</span> : null}
      </td>
    </tr>
  );
}
