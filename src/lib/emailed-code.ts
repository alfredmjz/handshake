import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { Clipboard } from "@capacitor/clipboard";

// The length the auth server sends.
export const CODE_LENGTH = 8;

const CODE = /(?<![\d-])(\d{4})[ -]?(\d{4})(?![\d-])/g;

// The 8-digit code from a sign-in email in what someone copied: the code alone ("12345678", "1234 5678") or a short
// line around it ("Your Handshake verification code is 12345678."). Null for anything longer or with no single code.
export function emailedCodeIn(text: string): string | null {
	const trimmed = text.trim();
	if (trimmed.length === 0 || trimmed.length > 80) return null;
	const codes = new Set([...trimmed.matchAll(CODE)].map((match) => match[1] + match[2]));
	return codes.size === 1 ? [...codes][0] : null;
}

// Browsers without clipboard-read permission can require a second, browser-owned Paste menu.
export async function clipboardAccess(browser: Navigator = navigator): Promise<PermissionState> {
	if (typeof browser.clipboard?.readText !== "function") return "denied";
	try {
		const permission = await browser.permissions.query({ name: "clipboard-read" as PermissionName });
		return permission.state;
	} catch {
		return "denied";
	}
}

export async function canPaste(): Promise<boolean> {
	return Capacitor.isNativePlatform() || (await clipboardAccess()) !== "denied";
}

export async function readClipboard(asked: boolean): Promise<string> {
	if (Capacitor.isNativePlatform()) {
		const { type, value } = await Clipboard.read();
		return type.startsWith("text") ? value : "";
	}
	if (typeof navigator.clipboard?.readText !== "function") return "";
	if (!asked && (await clipboardAccess()) !== "granted") return "";
	return navigator.clipboard.readText();
}

const tried = new Set<string>();

// While a code screen is open: when people come back to the app (from their email, most likely), takes a code they
// copied and hands it over once. Where reading is refused or not possible, they can paste into the field.
export function useEmailedCodeFromClipboard(active: boolean, onCode: (code: string) => void) {
	const latest = useRef(onCode);
	latest.current = onCode;

	useEffect(() => {
		if (!active) return;
		let away = document.visibilityState === "hidden" || !document.hasFocus();
		let reading = false;
		let cancelled = false;

		async function check() {
			if (!away || reading || document.visibilityState === "hidden") return;
			away = false;
			reading = true;
			try {
				const code = emailedCodeIn(await readClipboard(false));
				if (!cancelled && code && !tried.has(code)) {
					tried.add(code);
					latest.current(code);
				}
			} catch {
				// Refused or unsupported.
			} finally {
				reading = false;
			}
		}

		function leave() {
			away = true;
		}

		function onVisibility() {
			if (document.visibilityState === "hidden") leave();
			else void check();
		}

		document.addEventListener("visibilitychange", onVisibility);
		window.addEventListener("blur", leave);
		window.addEventListener("focus", check);
		return () => {
			cancelled = true;
			document.removeEventListener("visibilitychange", onVisibility);
			window.removeEventListener("blur", leave);
			window.removeEventListener("focus", check);
		};
	}, [active]);
}
