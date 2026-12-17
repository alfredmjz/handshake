import { createContext, useContext, useEffect, useState } from "react";
import { call, login, update, session, save, observe, TransportError, type Session } from "@/lib/backend";
import { claimLocalData, clearLocalData, db, MY_PICTURE_KEY } from "@/lib/local-db";

import { deleteAccount, setMyPicture } from "@/lib/sync/neon-transport";

// isAnonymous: a guest (anonymous sign-in) who hasn't added an email yet. name: what they go by, set in
// Settings and kept on the account; until then the start of their email.
export type CurrentUser = { id: string; email: string; name: string; isAnonymous: boolean };
export type AuthState =
	{ status: "loading" } | { status: "signed-out" } | { status: "signed-in"; user: CurrentUser; revision: number };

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

export function useAuthState(): AuthState {
	const [state, setState] = useState<AuthState>({ status: "loading" });
	useEffect(() => {
		try {
			localStorage.removeItem("handshake.neon.user");
		} catch {}
		let generation = 0;
		let opened: string | undefined;
		const stop = observe(() => {
			const current = session();
			if (current && current.access === opened) {
				setState({ status: "signed-in", user: toUser(current), revision: generation });
				return;
			}
			const revision = ++generation;
			opened = undefined;
			if (!current) {
				setState({ status: "signed-out" });
				return;
			}
			setState({ status: "loading" });
			const active = () => generation === revision && session()?.access === current.access;
			void claimLocalData(current.user.id, active)
				.then((account) => {
					if (account && active()) {
						opened = current.access;
						setState({ status: "signed-in", user: toUser(current), revision });
					}
				})
				.catch(() => {
					if (active()) setState({ status: "signed-out" });
				});
		});
		return () => {
			generation++;
			stop();
		};
	}, []);
	return state;
}

// Signs in as a guest: a real but anonymous account, so sync works as for everyone else.
export async function signInAsGuest(): Promise<void> {
	await login("guest");
}
export async function startEmailChange(email: string): Promise<void> {
	await call("change", { email });
}
export async function finishKeepMyData(email: string, code: string) {
	await update("confirm", { email, code: code.trim() });
}
export async function changeName(name: string) {
	await update("name", { name });
}

// Online only. Puts the picture (null for the drawn face) on the account and in every group it's in; the groups'
// people get it with their next sync. Kept on this device too, for when the account is in no group yet.
export async function changePicture(picture: string | null): Promise<void> {
	const account = db;
	const before = session()?.access;
	await setMyPicture(picture);
	if (before === session()?.access) await account.meta.put({ key: MY_PICTURE_KEY, value: picture ?? "" });
}

export async function finishEmailChange(change: { currentCode: string; newEmail: string; newCode: string }) {
	await update("confirm", { email: change.newEmail, current: change.currentCode.trim(), code: change.newCode.trim() });
}
async function endLocally(before: Session, keepPending = false) {
	if (session()?.access !== before.access) return;
	const account = db;
	save(null);
	await clearLocalData(account, keepPending);
	if (!keepPending) await call("logout", {}, before.access).catch(() => {});
}

export async function deleteMyAccount(): Promise<void> {
	const before = session();
	if (!before) return;
	await deleteAccount();
	await endLocally(before);
}

const ENDED_KEY = "handshake.ended";

export async function endIfAccountGone(user: CurrentUser): Promise<boolean> {
	if (!navigator.onLine) return false;
	const before = session();
	if (!before || before.user.id !== user.id) return false;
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
	await endLocally(before, true);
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
	const before = session();
	if (!before) return false;
	const waiting = await db.outbox.count();
	if (session()?.access !== before.access) return false;
	if (
		waiting > 0 &&
		!window.confirm(
			`${waiting} ${waiting === 1 ? "change hasn't" : "changes haven't"} synced yet. Signing out deletes ${waiting === 1 ? "it" : "them"} from this device. Sign out anyway?`
		)
	) {
		return false;
	}
	await endLocally(before);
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
