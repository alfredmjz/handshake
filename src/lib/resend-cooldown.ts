import { useEffect, useState } from "react";
import { call } from "@/lib/backend";

// Match the one-minute cooldown in the verification handler.
export const RESEND_AFTER_MS = 60_000;

// Rounded up, so the last second reads 0:01, not 0:00.
export function secondsUntilResend(sentAt: number | null, now: number): number {
	if (sentAt === null) return 0;
	return Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000));
}

export function formatCountdown(seconds: number): string {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// Ticks once a second until another code can be sent. Counted from the clock, so a backgrounded tab is right on return.
export function useSecondsUntilResend(sentAt: number | null): number {
	const [now, setNow] = useState(Date.now);

	useEffect(() => {
		if (sentAt === null) return;
		setNow(Date.now());
		const timer = window.setInterval(() => {
			const time = Date.now();
			setNow(time);
			if (secondsUntilResend(sentAt, time) === 0) window.clearInterval(timer);
		}, 1000);
		return () => window.clearInterval(timer);
	}, [sentAt]);

	return secondsUntilResend(sentAt, Math.max(now, Date.now()));
}

// Sign-in is limited per address. Changing an email is limited per signed-in account.
export function useVerificationEmail(op: "send" | "change", email: string) {
	const address = email.trim().toLowerCase();
	const [pending, setPending] = useState<{ address: string; at: number; resume: boolean } | null>(null);
	const same = pending?.address === address;
	const wait = useSecondsUntilResend(pending && (same || op === "change") ? pending.at : null);
	const resume = wait > 0 && same && pending?.resume === true;
	async function request(): Promise<"sent" | "resume" | "wait"> {
		if (wait > 0) return resume ? "resume" : "wait";
		const existing = await call<{ retryAfter: number; resume: boolean } | null>(op, { email: address });
		const seconds = existing?.retryAfter ?? 60;
		setPending({ address, at: Date.now() + seconds * 1000 - RESEND_AFTER_MS, resume: existing?.resume ?? true });
		if (!existing) return "sent";
		return existing.resume ? "resume" : "wait";
	}

	return { wait, resume, request };
}
