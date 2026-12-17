import { signInAsGuest } from "@/lib/auth";
import { db } from "@/lib/local-db";
import { session, call, save, login, type Session, type Account } from "@/lib/backend";
export type TestAccount = "owner" | "payee" | "guest";

export const TEST_ACCOUNTS: { id: TestAccount; label: string; email?: string }[] = [
	{ id: "owner", label: "Owner", email: "owner@handshake.test" },
	{ id: "payee", label: "Payee", email: "payee@handshake.test" },
	{ id: "guest", label: "Guest" },
];

const GUEST_SESSION = "handshake.neon.dev.guest";
export function devLoginAvailable() {
	return import.meta.env.DEV && import.meta.env.VITE_DEV_ACCOUNTS === "1" && !import.meta.env.VITE_HANDSHAKE_ORIGIN;
}
export async function currentTestAccount(): Promise<TestAccount | null> {
	const user = session()?.user;
	if (!user) return null;
	return user.is_anonymous ? "guest" : (TEST_ACCOUNTS.find((a) => a.email === user.email)?.id ?? null);
}
async function keepGuestSession() {
	if (session()?.user.is_anonymous) localStorage.setItem(GUEST_SESSION, JSON.stringify(session()));
}
async function signInAs(account: TestAccount) {
	if (account !== "guest") return login("dev", { email: TEST_ACCOUNTS.find((a) => a.id === account)!.email! });
	const saved = JSON.parse(localStorage.getItem(GUEST_SESSION) ?? "null") as Session | null;
	if (saved) {
		const user = await call<Account>("me", {}, saved.access).catch(() => null);
		if (user?.is_anonymous) return save({ ...saved, user });
	}
	await signInAsGuest();
}
// Signs straight in as the chosen test account. There is no sign-out in between: signing out revokes the
// session on the server, which would lose the test guest for good. The layout clears the last account's
// rows from this device when the user changes. Returns false when unsynced changes made the person stay.
export async function switchToTestAccount(account: TestAccount): Promise<boolean> {
	if (session()) {
		const waiting = await db.outbox.count();
		if (
			waiting > 0 &&
			!window.confirm(`${waiting} unsynced ${waiting === 1 ? "change" : "changes"} will be lost. Switch anyway?`)
		)
			return false;
		if ((await currentTestAccount()) === "guest") await keepGuestSession();
	}
	await signInAs(account);
	if (account === "guest") await keepGuestSession();
	return true;
}
