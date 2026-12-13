import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { AuditError, forbidden, invalid } from "./errors";
import type { Role, UserProfile } from "./model";
import type { AuditStore } from "./store";

export type AuthMode = "cognito" | "demo";

type Seed = Pick<UserProfile, "id" | "name" | "role" | "title">;

/**
 * Fictional people for the hackathon demo. Reviewers can read every project
 * and override findings; the AI Judge and AI Council make the decisions.
 */
export const DEMO_USERS: Seed[] = [
  { id: "demo-team-asha", name: "Asha Rao", role: "team", title: "ML Engineer, Credit Risk" },
  { id: "demo-team-vikram", name: "Vikram Shah", role: "team", title: "Data Scientist, HR Analytics" },
  { id: "demo-domain", name: "Meera Iyer", role: "reviewer", title: "Domain / Business Unit Owner" },
  { id: "demo-privacy", name: "Daniel Fernandes", role: "reviewer", title: "Data Privacy and Security Officer" },
  { id: "demo-legal", name: "Priya Menon", role: "reviewer", title: "Legal and Compliance Counsel" },
  { id: "demo-ethics", name: "Arjun Patel", role: "reviewer", title: "Ethics and Risk Representative" },
  { id: "demo-caio", name: "Kavita Nair", role: "reviewer", title: "Chief AI Officer" },
  { id: "demo-advisor", name: "Sam Okafor", role: "reviewer", title: "External Advisor" },
  { id: "demo-admin", name: "Rohan Das", role: "admin", title: "Platform Admin" },
];

type JwtContext = APIGatewayProxyEventV2["requestContext"] & {
  authorizer?: { jwt?: { claims?: Record<string, unknown> } };
};

/** HTTP API passes list claims as "[a b]" strings; handle both shapes. */
function groupsFrom(claims: Record<string, unknown>): string[] {
  const raw = claims["cognito:groups"];
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === "string") return raw.replace(/^\[|\]$/g, "").split(/[\s,]+/).filter(Boolean);
  return [];
}

export async function seedDemoUsers(store: AuditStore, now: string): Promise<void> {
  const existing = new Set((await store.listUsers()).map((u) => u.id));
  for (const seed of DEMO_USERS) {
    if (!existing.has(seed.id)) await store.saveUser({ ...seed, createdAt: now, updatedAt: now });
  }
}

/**
 * Works out who is calling.
 * - cognito: the API Gateway JWT authorizer has already validated the token;
 *   the profile (role, title) lives in the table. Members of the Cognito
 *   group "admin" are always admins, which is how the first admin is made.
 * - demo: the caller picks a demo user with the X-Demo-User header. Anyone can
 *   be anyone, so this mode is for demos only and the UI says so.
 */
export async function resolveActor(event: APIGatewayProxyEventV2, mode: AuthMode, store: AuditStore, now: string): Promise<UserProfile> {
  if (mode === "demo") {
    const headers = event.headers ?? {};
    const id = headers["x-demo-user"] ?? headers["X-Demo-User"];
    if (!id) throw new AuditError(401, "demo_user_required", "Pick a demo user first.");
    const seed = DEMO_USERS.find((u) => u.id === id);
    if (!seed) throw new AuditError(401, "unknown_demo_user", "That demo user does not exist.");
    const stored = await store.getUser(id);
    if (stored) return stored;
    const user: UserProfile = { ...seed, createdAt: now, updatedAt: now };
    await store.saveUser(user);
    return user;
  }

  const claims = (event.requestContext as JwtContext).authorizer?.jwt?.claims ?? {};
  const sub = typeof claims.sub === "string" ? claims.sub : "";
  if (!sub) throw new AuditError(401, "unauthorized", "Sign in to continue.");
  const isAdmin = groupsFrom(claims).includes("admin");
  let user = await store.getUser(sub);
  if (!user) {
    user = { id: sub, name: "New user", role: isAdmin ? "admin" : "team", title: "", createdAt: now, updatedAt: now };
    await store.saveUser(user);
  } else if (isAdmin && user.role !== "admin") {
    user = { ...user, role: "admin", updatedAt: now };
    await store.saveUser(user);
  }
  return user;
}

export function updateOwnProfile(user: UserProfile, input: Record<string, unknown>, now: string): UserProfile {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) throw invalid("Name must be 1 to 80 characters.");
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 80) : user.title;
  return { ...user, name, title, updatedAt: now };
}

export function adminUpdateUser(actor: UserProfile, target: UserProfile, input: Record<string, unknown>, now: string): UserProfile {
  if (actor.role !== "admin") throw forbidden("Only an admin can change roles.");
  const next = { ...target, updatedAt: now };
  if (input.role !== undefined) {
    if (!["team", "reviewer", "admin"].includes(input.role as string)) throw invalid("Role must be team, reviewer or admin.");
    if (target.id === actor.id && input.role !== "admin") throw invalid("You can't remove your own admin role.");
    next.role = input.role as Role;
  }
  if (input.title !== undefined) {
    if (typeof input.title !== "string" || input.title.length > 80) throw invalid("Title must be 80 characters or fewer.");
    next.title = input.title.trim();
  }
  return next;
}
