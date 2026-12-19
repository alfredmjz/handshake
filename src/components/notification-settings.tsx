import { useEffect, useState } from "react";
import { Bell, Mail } from "lucide-react";
import { toast } from "sonner";

import { Section } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { List, ListRow } from "@/components/ui/list";
import { useCurrentUser } from "@/lib/auth";
import { call, session } from "@/lib/backend";
import { useOnline } from "@/lib/online";

type Preferences = { email: boolean; emailAvailable: boolean; publicKey: string | null; target: string | null };

async function registration() {
	if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window && "caches" in window))
		return;
	return navigator.serviceWorker.getRegistration();
}

async function saveTarget(target: string | null, access: string) {
	if (!("caches" in window) || session()?.access !== access) return;
	if (!target) return caches.delete("handshake-push");
	const cache = await caches.open("handshake-push");
	if (session()?.access === access) await cache.put("/nudge-target", new Response(target));
}

export function NotificationSettings() {
	const online = useOnline();
	const user = useCurrentUser();
	const access = session()?.access;
	const [prefs, setPrefs] = useState<Preferences>();
	const [worker, setWorker] = useState<ServiceWorkerRegistration>();
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const [revision, setRevision] = useState(0);
	useEffect(() => {
		if (!online || !access) return;
		let active = true;
		async function load(access: string) {
			const reg = await registration().catch(() => undefined);
			const sub = await reg?.pushManager?.getSubscription().catch(() => null);
			const result = await call<Preferences>("notifications", { endpoint: sub?.endpoint }, access);
			if (!active) return;
			setWorker(reg?.active && reg.pushManager ? reg : undefined);
			setPrefs(result);
			if (result.target) await saveTarget(result.target, access);
		}
		setFailed(false);
		void load(access).catch(() => {
			if (active) setFailed(true);
		});
		const refresh = () => setRevision((r) => r + 1);
		navigator.serviceWorker?.addEventListener("controllerchange", refresh);
		return () => {
			active = false;
			navigator.serviceWorker?.removeEventListener("controllerchange", refresh);
		};
	}, [online, access, revision, user.email]);

	async function change(channel: "email" | "push", enabled: boolean) {
		if (!prefs || !access || busy || !online || session()?.access !== access) return;
		setBusy(true);
		try {
			let sub: PushSubscription | undefined;
			if (channel === "push" && enabled) {
				if (!worker || !prefs.publicKey || (await Notification.requestPermission()) !== "granted") {
					toast.error("Allow notifications in your browser to receive nudges.");
					return;
				}
				sub = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: prefs.publicKey });
			}
			const result = await call<Preferences>(
				"notifications",
				{ action: channel + (enabled ? "-on" : "-off"), endpoint: sub?.endpoint, ...sub?.toJSON().keys },
				access
			);
			if (session()?.access !== access) return;
			if (channel === "push") {
				await saveTarget(result.target, access);
				if (!enabled)
					await worker?.pushManager
						.getSubscription()
						.then((s) => s?.unsubscribe())
						.catch(() => {});
				setPrefs(result);
			} else setPrefs({ ...prefs, email: result.email });
		} catch {
			toast.error("Couldn't update notifications. Try again.");
			setRevision((r) => r + 1);
		} finally {
			setBusy(false);
		}
	}

	const denied = worker && Notification.permission === "denied";
	const help = !online
		? "Connect to manage notifications."
		: !prefs
			? "Checking notification settings…"
			: !prefs.publicKey
				? "Web push isn't configured."
				: !worker
					? "Use a supported browser. On iPhone or iPad, add Handshake to your Home Screen and open it there."
					: denied
						? "Allow notifications in your browser settings."
						: null;
	return (
		<Section title="Nudge notifications">
			{failed && online ? (
				<Button variant="outline" className="self-start" onClick={() => setRevision((r) => r + 1)}>
					Retry notification settings
				</Button>
			) : (
				<>
					<List>
						<ListRow
							leading={<Bell aria-hidden className="size-5" />}
							title="Push on this device"
							subtitle="Amounts stay hidden"
							trailing={
								<Checkbox
									aria-label="Push on this device"
									checked={!!prefs?.target}
									disabled={busy || !online || !prefs || (!!help && !prefs.target)}
									onCheckedChange={(v) => void change("push", v === true)}
								/>
							}
						/>
						{!user.isAnonymous && (
							<ListRow
								leading={<Mail aria-hidden className="size-5" />}
								title="Email me"
								subtitle={prefs && !prefs.emailAvailable ? "Email unavailable" : user.email}
								trailing={
									<Checkbox
										aria-label="Email me"
										checked={!!prefs?.email}
										disabled={busy || !online || !prefs?.emailAvailable}
										onCheckedChange={(v) => void change("email", v === true)}
									/>
								}
							/>
						)}
					</List>
					{help && <p className="type-body-sm text-muted-foreground">{help}</p>}
				</>
			)}
		</Section>
	);
}
