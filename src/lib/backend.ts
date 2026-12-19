export type Account = {
	id: string;
	email: string | null;
	is_anonymous: boolean;
	user_metadata: { display_name?: string };
};
export type Session = { user: Account; access: string };
const key = "handshake.neon.session";
const events = new EventTarget();
export class TransportError extends Error {
	constructor(
		public code: string,
		message: string
	) {
		super(message);
		this.name = "TransportError";
	}
}
export function session(): Session | null {
	try {
		const value = JSON.parse(localStorage.getItem(key) ?? "null");
		return typeof value?.user?.id === "string" && typeof value.access === "string" ? value : null;
	} catch {
		return null;
	}
}
export function save(value: Session | null) {
	if (session()?.access !== value?.access && typeof window !== "undefined" && "caches" in window) {
		void caches.delete("handshake-push").catch(() => {});
	}
	if (value) localStorage.setItem(key, JSON.stringify(value));
	else localStorage.removeItem(key);
	events.dispatchEvent(new Event("change"));
}
export function observe(callback: () => void) {
	const storage = (e: StorageEvent) => {
		if (e.key === key || e.key === null) callback();
	};
	events.addEventListener("change", callback);
	window.addEventListener("storage", storage);
	callback();
	return () => {
		events.removeEventListener("change", callback);
		window.removeEventListener("storage", storage);
	};
}
export async function call<T>(
	op: string,
	args?: Record<string, unknown>,
	access = session()?.access,
	signal?: AbortSignal
): Promise<T> {
	const body = JSON.stringify({ op, args });
	let response: Response;
	try {
		response = await fetch((import.meta.env.VITE_HANDSHAKE_ORIGIN ?? "") + "/api/handshake", {
			method: "POST",
			signal,
			headers: { "Content-Type": "application/json", ...(access ? { Authorization: "Bearer " + access } : {}) },
			body,
		});
	} catch {
		throw new TransportError("network", "Needs a connection");
	}
	const result = await response.json().catch(() => null);
	if (!response.ok && typeof result?.code === "string" && typeof result.message === "string")
		throw new TransportError(result.code, result.message);
	if (!response.ok || !result || typeof result !== "object" || !("data" in result))
		throw new TransportError("server", "Unexpected server response. Try again.");
	return result.data;
}
export async function login(op: string, args?: Record<string, string>) {
	const before = session()?.access;
	const result = await call<Session>(op, args, before);
	if (session()?.access !== before) throw new TransportError("session_changed", "Account changed. Try again.");
	save(result);
}
export async function update(op: string, args?: Record<string, string>) {
	const prev = session();
	if (!prev) throw new TransportError("session_not_found", "Sign in again");
	const user = await call<Account>(op, args, prev.access);
	if (session()?.access === prev.access && JSON.stringify(prev.user) !== JSON.stringify(user)) save({ ...prev, user });
}
