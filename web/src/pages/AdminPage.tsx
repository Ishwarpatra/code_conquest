import { useCallback, useState } from "react";
import { messageFrom } from "../api/errors";
import type { Role, UserProfile } from "../api/types";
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
          Set who is a project team member, reviewer or admin. Reviewers can read every project and add or dismiss
          findings; the AI Judge and AI Council make the decisions.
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
              <tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col"><span className="sr-only">Save</span></th></tr>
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
  const [state, setState] = useState<{ busy: boolean; msg: string | null; ok: boolean }>({ busy: false, msg: null, ok: false });
  const dirty = role !== user.role;

  async function save() {
    setState({ busy: true, msg: null, ok: false });
    try {
      await api.updateUser(user.id, { role });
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
        <button type="button" className="btn btn-sm" disabled={!dirty || state.busy} onClick={save}>{state.busy ? "Saving…" : "Save"}</button>
        {state.msg ? <span className={state.ok ? "ok-msg" : "field-error"} role={state.ok ? "status" : "alert"}> {state.msg}</span> : null}
      </td>
    </tr>
  );
}
