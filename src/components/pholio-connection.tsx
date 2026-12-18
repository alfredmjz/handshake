import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Check, Copy, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { List, ListRow } from "@/components/ui/list";
import { Section } from "@/components/screen";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { call, session } from "@/lib/backend";
import { useCurrentUser } from "@/lib/auth";

type Grant = { id: string; name: string; createdAt: string };
function trustedOrigin(value?: string) {
	if (!value) return;
	try {
		const url = new URL(value);
		if (
			url.origin === value &&
			(url.protocol === "https:" || url.hostname === "127.0.0.1" || url.hostname === "localhost")
		)
			return url.origin;
	} catch {
		/* A missing or invalid destination disables authorization. */
	}
}
const destination = trustedOrigin(import.meta.env.VITE_PHOLIO_ORIGIN);
export function PholioConnection() {
	const user = useCurrentUser();
	const { hash } = useLocation();
	const state = new URLSearchParams(hash.slice(1)).get("pholio");
	const pairing = !!state && /^[a-f0-9-]{36}$/.test(state);

	const [confirmed, setConfirmed] = useState<{ state: string; confirmsInput: boolean } | null>(null);
	const [inputReady, setInputReady] = useState<string | null>(null);
	const [waitingExpired, setWaitingExpired] = useState(false);
	const [timedOut, setTimedOut] = useState(false);
	const ready = pairing && confirmed?.state === state;
	const detached = !window.opener || window.opener.closed;
	const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
	const [code, setCode] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [items, setItems] = useState<Grant[]>([]);
	const [remove, setRemove] = useState<Grant>();
	useEffect(() => {
		const opener = window.opener;
		if (!pairing || !state || !opener || opener.closed || !destination || ready || timedOut) return;
		// The popup can load before the Settings page starts listening. Retry only the readiness message.
		let timer: number;
		let sends = 0;
		const receive = (e: MessageEvent) => {
			if (e.origin !== destination || e.source !== opener || e.data?.type !== "pholio-ready" || e.data.state !== state)
				return;
			window.clearTimeout(timer);
			setConfirmed({ state, confirmsInput: e.data.confirmsInput === true });
		};
		const check = () => {
			if (opener.closed || sends >= 6) {
				setTimedOut(true);
				return;
			}
			opener.postMessage({ type: "handshake-ready", state }, destination);
			sends++;
			timer = window.setTimeout(check, 750);
		};
		window.addEventListener("message", receive);
		check();
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("message", receive);
		};
	}, [pairing, state, ready, timedOut]);
	useEffect(() => {
		if (pairing) return;
		call<Grant[]>("connections")
			.then((rows) => setItems(rows.filter((row) => row.name === "Pholio")))
			.catch(() => setError("Could not load connections."));
	}, [pairing]);
	// Older Pholio windows do not advertise the acknowledgement.
	const waiting = !!code && confirmed?.confirmsInput && inputReady !== state;
	useEffect(() => {
		if (!ready || !state || !destination) return;
		const receive = (e: MessageEvent) => {
			if (
				e.origin === destination &&
				e.source === window.opener &&
				e.data?.type === "pholio-input-ready" &&
				e.data.state === state
			)
				setInputReady(state);
		};
		window.addEventListener("message", receive);
		return () => window.removeEventListener("message", receive);
	}, [ready, state]);
	useEffect(() => {
		if (!waiting) return;
		const timer = window.setTimeout(() => setWaitingExpired(true), 15000);
		return () => window.clearTimeout(timer);
	}, [waiting]);
	async function allow() {
		if (!destination || !ready || !window.opener || window.opener.closed || session()?.user.id !== user.id)
			return setError("Start again in Pholio.");
		setBusy(true);
		setError("");
		try {
			const { token, ...grant } = await call<Grant & { token: string }>("connect_pholio");
			if (session()?.user.id !== user.id || window.opener?.closed) throw Error();
			const digest = await crypto.subtle.digest(
				"SHA-256",
				new TextEncoder().encode("Pholio verification " + state + token)
			);
			setItems((list) => [grant, ...list]);
			setCode(String(new DataView(digest).getUint32(0) % 1000000).padStart(6, "0"));
			window.opener.postMessage({ type: "handshake-approved", state, token, owner: user.id }, destination);
		} catch {
			setError("Could not authorize Pholio. Check your connection and try again.");
		} finally {
			setBusy(false);
		}
	}
	async function copyCode() {
		try {
			await navigator.clipboard.writeText(code);
			setCopyState("copied");
		} catch {
			setCopyState("failed");
		}
	}
	async function revoke() {
		if (!remove) return;
		try {
			await call("disconnect_pholio", { id: remove.id });
			setItems((list) => list.filter((g) => g.id !== remove.id));
			setCode("");
			setError("");
		} catch {
			setError("Could not revoke access. Try again.");
		}
		setRemove(undefined);
	}
	return (
		<Section title={pairing ? undefined : "Connected apps"}>
			{pairing && (
				<div
					role="dialog"
					aria-label="Connect Pholio"
					className="flex flex-col gap-stack rounded-2xl border border-border bg-card p-5"
				>
					<Link2 aria-hidden />
					<h2 className="type-h2">{code && !waiting ? "Verify in Pholio" : "Connect Pholio?"}</h2>
					<p className="type-body break-words">{user.email}</p>
					{waiting ? (
						<>
							<p role="status" className="type-body-sm">
								{waitingExpired
									? "Pholio hasn’t confirmed the code field. Return to Plugins and start again."
									: "Waiting for the code field in Pholio…"}
							</p>
							{waitingExpired && (
								<Button
									onClick={() => {
										window.opener?.postMessage({ type: "handshake-cancel", state }, destination);
										window.close();
									}}
								>
									Return to Pholio
								</Button>
							)}
						</>
					) : code ? (
						<>
							<p>Enter this code in the Pholio window within 10 minutes. Never share it with anyone.</p>
							<div className="flex flex-wrap items-center gap-3">
								<output className="type-display select-all tracking-widest" aria-label="Verification code">
									{code}
								</output>
								<Button variant="outline" size="sm" onClick={copyCode} onBlur={() => setCopyState("idle")}>
									{copyState === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
									<span aria-live="polite">{copyState === "copied" ? "Copied" : "Copy code"}</span>
								</Button>
							</div>
							{copyState === "failed" && <p role="alert">Could not copy. Select the code and copy it manually.</p>}
							<Button onClick={() => window.close()}>Return to Pholio</Button>
						</>
					) : (
						<>
							<p className="type-body text-muted-foreground">
								Allow Pholio to read your groups, bill shares and payment history. Pholio cannot edit Handshake. Only
								approve a request you started yourself.
							</p>
							{!destination ? (
								<p role="status" className="type-body-sm">
									Refresh this window to load the latest Pholio settings.
								</p>
							) : detached ? (
								<p role="status" className="type-body-sm">
									Close this window and reopen Handshake from Plugins in Pholio Settings.
								</p>
							) : ready ? (
								<Button disabled={busy} onClick={allow}>
									Allow read access
								</Button>
							) : timedOut ? (
								<>
									<p role="status" className="type-body-sm">
										Pholio didn’t respond. Keep the original Settings tab open. If you refreshed it, start again there.
									</p>
									<Button onClick={() => setTimedOut(false)}>Retry connection</Button>
								</>
							) : (
								<p role="status" className="type-body-sm">
									Waiting for Pholio…
								</p>
							)}
							<Button
								variant="outline"
								onClick={() => {
									if (destination && !detached)
										window.opener?.postMessage({ type: "handshake-cancel", state }, destination);
									window.close();
								}}
							>
								Cancel
							</Button>
						</>
					)}
				</div>
			)}
			{error && <p role="alert">{error}</p>}
			{pairing ? null : items.length ? (
				<List>
					{items.map((item) => (
						<ListRow
							key={item.id}
							title={item.name}
							subtitle={"Read access · " + new Date(item.createdAt).toLocaleDateString()}
							trailing={
								<Button variant="outline" size="sm" onClick={() => setRemove(item)}>
									Revoke
								</Button>
							}
						/>
					))}
				</List>
			) : (
				<p className="type-body text-muted-foreground">To connect Pholio, open Plugins in Pholio Settings.</p>
			)}
			<ConfirmDialog
				open={!!remove}
				onOpenChange={(open) => {
					if (!open) setRemove(undefined);
				}}
				title="Revoke Pholio access?"
				description="Pholio will stop receiving updates. Previously synced expenses will stay in Pholio."
				confirmLabel="Revoke access"
				onConfirm={revoke}
			/>
		</Section>
	);
}
