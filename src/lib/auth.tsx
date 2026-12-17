import { createContext, useContext, useEffect, useState } from "react";
import { call, login, update, session, save, observe, TransportError, type Session } from "@/lib/backend";
import { clearLocalData, db, MY_PICTURE_KEY } from "@/lib/local-db";

import { deleteAccount, setMyPicture } from "@/lib/sync/neon-transport";

// isAnonymous: a guest (anonymous sign-in) who hasn't added an email yet. name: what they go by, set in
// Settings and kept on the account; until then the start of their email.
export type CurrentUser = { id: string; email: string; name: string; isAnonymous: boolean };
export type AuthState = { status: "loading" } | { status: "signed-out" } | { status: "signed-in"; user: CurrentUser };

const KNOWN_USER_KEY = "handshake.neon.user";

function readKnownUser(): CurrentUser | null {
	try {
		const raw = localStorage.getItem(KNOWN_USER_KEY);
		if (!raw) return null;
		const known = JSON.parse(raw) as Partial<CurrentUser> | null;
		if (typeof known?.id !== "string") return null;
		// Stored before guests existed, so without isAnonymous; and before names, so without a name.
		const email = typeof known.email === "string" ? known.email : "";
		return {
			id: known.id,
			email,
			name: typeof known.name === "string" && known.name ? known.name : defaultDisplayName(email),
			isAnonymous: known.isAnonymous === true,
		};
	} catch {
		return null;
	}
}

function writeKnownUser(user: CurrentUser | null) {
	try {
		if (user) localStorage.setItem(KNOWN_USER_KEY, JSON.stringify(user));
		else localStorage.removeItem(KNOWN_USER_KEY);
	} catch {
		// Storage can be unavailable (private mode); the session itself still works.
	}
}

function toUser(session: Session): CurrentUser {
	const email = session.user.email ?? "";
	const name = session.user.user_metadata?.display_name;
	return {
		id: session.user.id,
		email,
		name: typeof name === "string" && name.trim() ? name.trim() : defaultDisplayName(email),
		isAnonymous: session.user.is_anonymous === true,
	};
}

const sameUser = (a: CurrentUser, b: CurrentUser) =>
	a.id === b.id && a.email === b.email && a.name === b.name && a.isAnonymous === b.isAnonymous;

export function useAuthState(): AuthState {
	const [state, setState] = useState<AuthState>(() => {
		const known = readKnownUser();
		return known ? { status: "signed-in", user: known } : { status: "loading" };
	});

	useEffect(() => {
		return observe(() => {
			const active = session();
			if (active) {
				const user = toUser(active);
				writeKnownUser(user);
				setState((prev) =>
					prev.status === "signed-in" && sameUser(prev.user, user) ? prev : { status: "signed-in", user }
				);
			} else {
				writeKnownUser(null);
				setState({ status: "signed-out" });
			}
		});
	}, []);

	return state;
}

// Signs in as a guest: a real but anonymous account, so sync works as for everyone else.
export async function signInAsGuest(): Promise<void> {
	await login("guest");
}
export async function startEmailChange(email: string): Promise<"code-sent" | "done"> {
	await call("change", { email });
	return "code-sent";
}
export const startKeepMyData = startEmailChange;
export async function finishKeepMyData(email: string, code: string) {
	await update("confirm", { email, code: code.trim() });
}
export async function changeName(name: string) {
	await update("name", { name });
}

// Online only. Puts the picture (null for the drawn face) on the account and in every group it's in; the groups'
// people get it with their next sync. Kept on this device too, for when the account is in no group yet.
export async function changePicture(picture: string | null): Promise<void> {
	await setMyPicture(picture);
	await db.meta.put({ key: MY_PICTURE_KEY, value: picture ?? "" });
}

export async function finishEmailChange(change: {
	currentEmail: string;
	currentCode: string;
	newEmail: string;
	newCode: string;
}) {
	await update("confirm", { email: change.newEmail, current: change.currentCode.trim(), code: change.newCode.trim() });
}
async function endLocally() {
	writeKnownUser(null);
	await clearLocalData();
	const access = session()?.access;
	save(null);
	if (access) await call("logout", {}, access).catch(() => {});
}

// Online only. Afterwards nothing of this account is left on the device.
export async function deleteMyAccount(): Promise<void> {
	await deleteAccount();
	await endLocally();
}

const ENDED_KEY = "handshake.ended";

export async function endIfAccountGone(user: CurrentUser): Promise<boolean> {
	if (!navigator.onLine) return false;
	const before = session();
	try {
		await update("me");
		return false;
	} catch (error) {
		if (
			!(error instanceof TransportError) ||
			error.code !== "session_not_found" ||
			session()?.access !== before?.access
		)
			return false;
	}
	try {
		sessionStorage.setItem(ENDED_KEY, user.isAnonymous ? "guest" : "account");
	} catch {
		// Without storage the Welcome screen just doesn't explain why.
	}
	// Keep pending edits for the same account after reauthentication.
	if (!user.isAnonymous && (await db.outbox.count()) > 0) {
		if (session()?.access !== before?.access) return false;
		save(null);
	} else await endLocally();
	return true;
}

// Why the last session ended on its own, shown once on the Welcome screen.
export function takeEndedNotice(): string | null {
	try {
		const reason = sessionStorage.getItem(ENDED_KEY);
		sessionStorage.removeItem(ENDED_KEY);
		if (reason === "guest") return "Your guest session ended.";
		if (reason === "account") return "Your session ended. Sign in again.";
	} catch {
		// Storage unavailable: nothing to show.
	}
	return null;
}

// Returns false when the user keeps their unsynced changes instead.
export async function signOut(): Promise<boolean> {
	const waiting = await db.outbox.count();
	if (
		waiting > 0 &&
		!window.confirm(
			`${waiting} ${waiting === 1 ? "change hasn't" : "changes haven't"} synced yet. Signing out deletes ${waiting === 1 ? "it" : "them"} from this device. Sign out anyway?`
		)
	) {
		return false;
	}
	await endLocally();
	return true;
}

export function defaultDisplayName(email: string): string {
	return email.split("@")[0] || "Me";
}

const CurrentUserContext = createContext<CurrentUser | null>(null);

export const CurrentUserProvider = CurrentUserContext.Provider;

export function useCurrentUser(): CurrentUser {
	const user = useContext(CurrentUserContext);
	if (!user) throw new Error("useCurrentUser must be used inside a signed-in page");
	return user;
}
