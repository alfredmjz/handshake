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
		return JSON.parse(localStorage.getItem(key) ?? "null");
	} catch {
		return null;
	}
}
export function save(value: Session | null) {
	if (value) localStorage.setItem(key, JSON.stringify(value));
	else localStorage.removeItem(key);
	events.dispatchEvent(new Event("change"));
}
export function observe(callback: () => void) {
	const storage = (e: StorageEvent) => {
		if (e.key === key) callback();
	};
	events.addEventListener("change", callback);
	window.addEventListener("storage", storage);
	callback();
	return () => {
		events.removeEventListener("change", callback);
		window.removeEventListener("storage", storage);
	};
}
export async function call<T>(op: string, args?: Record<string, unknown>, access = session()?.access): Promise<T> {
	try {
		const response = await fetch((import.meta.env.VITE_HANDSHAKE_ORIGIN ?? "") + "/api/handshake", {
			method: "POST",
			headers: { "Content-Type": "application/json", ...(access ? { Authorization: "Bearer " + access } : {}) },
			body: JSON.stringify({ op, args }),
		});
		const body = await response.json();
		if (!response.ok) throw new TransportError(body.code, body.message);
		return body.data;
	} catch (error) {
		if (error instanceof TransportError) throw error;
		throw new TransportError("network", "Needs a connection");
	}
}
export async function login(op: string, args?: Record<string, string>) {
	save(await call<Session>(op, args));
}
export async function update(op: string, args?: Record<string, string>) {
	const prev = session();
	if (!prev) throw new TransportError("session_not_found", "Sign in again");
	const user = await call<Account>(op, args, prev.access);
	if (session()?.access === prev.access && JSON.stringify(prev.user) !== JSON.stringify(user)) save({ ...prev, user });
}
