import { useSyncExternalStore } from "react";

import { syncOnce, type SyncStore, type SyncTransport } from "@/lib/sync/engine";
import type { RejectedMutation } from "@/lib/sync/types";

export type SyncStatus = {
	state: "idle" | "syncing" | "offline" | "error";
	lastSyncedAt: string | null;
	error: string | null;
};

// What the controller needs from the device it runs on. Each subscription returns its unsubscribe.
export type SyncDevice = {
	isOnline(): boolean;
	isVisible(): boolean;
	onConnectionChange(listener: () => void): () => void;
	onVisibilityChange(listener: () => void): () => void;
	every(ms: number, tick: () => void): () => void;
	now(): string;
	exclusive?(run: () => Promise<void>): Promise<void>;
};

export const browserDevice: SyncDevice = {
	isOnline: () => navigator.onLine,
	isVisible: () => document.visibilityState === "visible",
	onConnectionChange: (listener) => {
		window.addEventListener("online", listener);
		window.addEventListener("offline", listener);
		return () => {
			window.removeEventListener("online", listener);
			window.removeEventListener("offline", listener);
		};
	},
	onVisibilityChange: (listener) => {
		document.addEventListener("visibilitychange", listener);
		return () => document.removeEventListener("visibilitychange", listener);
	},
	every: (ms, tick) => {
		const timer = window.setInterval(tick, ms);
		return () => window.clearInterval(timer);
	},
	now: () => new Date().toISOString(),
	exclusive: (run) => (navigator.locks ? navigator.locks.request("handshake.sync", run) : run()),
};

export type SyncControllerDeps = { device: SyncDevice; sync: typeof syncOnce };

type OnRejected = (rejected: RejectedMutation[]) => void;
type Session = {
	running: boolean;
	runAgain: boolean;
	store: SyncStore;
	transport: SyncTransport;
	onRejected: OnRejected;
};

const BACKGROUND_SYNC_MS = 60_000;
const INITIAL_STATUS: SyncStatus = { state: "idle", lastSyncedAt: null, error: null };

export function createSyncController({ device, sync }: SyncControllerDeps = { device: browserDevice, sync: syncOnce }) {
	let status = INITIAL_STATUS;
	const listeners = new Set<() => void>();
	let session: Session | null = null;

	function setStatus(next: Partial<SyncStatus>) {
		status = { ...status, ...next };
		listeners.forEach((listener) => listener());
	}

	// There is no Realtime: sync on start, after each local change, when the device comes back online or
	// the app is reopened, and once a minute while it is open.
	function start(store: SyncStore, transport: SyncTransport, onRejected: OnRejected) {
		const started: Session = { store, transport, onRejected, running: false, runAgain: false };
		session = started;
		const request = () => requestSync();
		const syncIfVisible = () => {
			if (device.isVisible()) requestSync();
		};
		const stops = [
			device.onConnectionChange(request),
			device.onVisibilityChange(syncIfVisible),
			device.every(BACKGROUND_SYNC_MS, syncIfVisible),
		];
		requestSync();

		return () => {
			stops.forEach((stop) => stop());
			if (session !== started) return;
			session = null;
			setStatus(INITIAL_STATUS);
		};
	}

	function requestSync() {
		if (!session) return;
		if (session.running) {
			session.runAgain = true;
			return;
		}
		void run(session);
	}

	async function run(current: Session) {
		current.running = true;
		try {
			if (!device.isOnline()) {
				setStatus({ state: "offline" });
				return;
			}
			setStatus({ state: "syncing", error: null });
			// Tabs share an outbox. Read it only after the preceding tab has applied its acknowledgements.
			const perform = async () => {
				if (session !== current) return;
				const outcome = await sync(current.store, current.transport);
				if (session !== current) return;
				if (outcome.rejected.length > 0) current.onRejected(outcome.rejected);
				setStatus({ state: "idle", lastSyncedAt: device.now() });
			};
			await (device.exclusive ? device.exclusive(perform) : perform());
		} catch (error) {
			if (session !== current) return;
			setStatus(
				device.isOnline()
					? { state: "error", error: error instanceof Error ? error.message : String(error) }
					: { state: "offline" }
			);
		} finally {
			current.running = false;
			if (session === current && current.runAgain) {
				current.runAgain = false;
				requestSync();
			}
		}
	}

	function subscribe(listener: () => void) {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	}

	return { start, requestSync, subscribe, status: () => status };
}

const controller = createSyncController();

export const startSync = controller.start;

export function requestSync() {
	controller.requestSync();
}

export function useSyncStatus(): SyncStatus {
	return useSyncExternalStore(controller.subscribe, controller.status);
}
