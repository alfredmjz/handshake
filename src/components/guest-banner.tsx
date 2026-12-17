import { useState } from "react";
import { toast } from "sonner";

import { CodeInput } from "@/components/code-input";
import { EditorDialog } from "@/components/editor-dialog";
import { MyGuestCodes } from "@/components/guest-code";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { finishKeepMyData } from "@/lib/auth";
import { formatCountdown, useVerificationEmail } from "@/lib/resend-cooldown";
import { CODE_LENGTH } from "@/lib/emailed-code";
import { useOnline } from "@/lib/online";
import { failureNotice, isServerError, NEEDS_CONNECTION } from "@/lib/online-outcome";
import { requestSync } from "@/lib/sync/controller";

// Shown on every screen for a guest: their data goes when a group completes, unless they add an email; and
// their personal code, to get back in on another device.
export function GuestBanner() {
	const online = useOnline();
	const [open, setOpen] = useState(false);
	const [step, setStep] = useState<"email" | "code">("email");
	const [email, setEmail] = useState("");
	const [code, setCode] = useState("");
	const [busy, setBusy] = useState(false);
	const { wait, resume, request } = useVerificationEmail("change", email);
	const sendLabel = resume ? "Enter the code" : wait > 0 ? `Send code in ${formatCountdown(wait)}` : "Send code";
	async function send() {
		if (busy || !online) return;
		setBusy(true);
		try {
			const result = await request();
			if (result === "wait" || (result === "resume" && step !== "email")) return;

			setCode("");
			setStep("code");
		} catch (error) {
			toast.error(...failureNotice(error, "Couldn't send the code"));
		} finally {
			setBusy(false);
		}
	}

	function close(next: boolean) {
		setOpen(next);
		if (!next) {
			setStep("email");
			setCode("");
		}
	}

	function kept() {
		requestSync();
		toast.success("Your data is kept");
		close(false);
	}

	async function submit(token = code) {
		if (step === "email") return send();
		setBusy(true);
		try {
			await finishKeepMyData(email, token);
			kept();
		} catch (error) {
			toast.error(...failureNotice(error, isServerError(error) ? "Couldn't keep your data" : "That code didn't work"));
		} finally {
			setBusy(false);
		}
	}

	const ready =
		online &&
		!busy &&
		(step === "email" ? email.trim().includes("@") && (wait === 0 || resume) : code.length >= CODE_LENGTH);

	return (
		<>
			<section
				aria-label="You're a guest"
				className="mb-stack grid gap-x-stack gap-y-control rounded-lg border-[1.5px] border-ink/15 bg-waiting/25 px-panel py-row sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
			>
				<div className="flex min-w-0 flex-col gap-control">
					<p className="type-body-sm">
						<span className="font-semibold">You're a guest.</span> Add your email to keep your groups after they're
						completed.
					</p>
					<MyGuestCodes className="flex flex-col gap-1" />
				</div>
				<Button size="sm" variant="outline" className="justify-self-start bg-paper" onClick={() => setOpen(true)}>
					Keep my data
				</Button>
			</section>
			<EditorDialog
				open={open}
				onOpenChange={close}
				title={step === "email" ? "Keep my data" : "Enter the code"}
				description={
					step === "email" ? "Add your email and your groups stay yours." : `We sent a code to ${email.trim()}.`
				}
				submitLabel={busy ? "Checking…" : step === "email" ? sendLabel : "Keep my data"}
				canSubmit={ready}
				onSubmit={submit}
				secondary={
					step === "code" ? (
						<Button type="button" variant="ghost" onClick={() => setStep("email")}>
							Use a different email
						</Button>
					) : undefined
				}
			>
				{step === "email" ? (
					<Field label="Email" htmlFor="keep-email" error={online ? undefined : NEEDS_CONNECTION}>
						<Input
							id="keep-email"
							type="email"
							disabled={busy}
							autoComplete="email"
							required
							value={email}
							onChange={(e) => setEmail(e.target.value)}
						/>
					</Field>
				) : (
					<Field label="Code" htmlFor="keep-code" error={online ? undefined : NEEDS_CONNECTION}>
						<CodeInput
							id="keep-code"
							value={code}
							onChange={setCode}
							onComplete={(complete) => void submit(complete)}
							ready={online && !busy}
						/>
					</Field>
				)}
				{step === "code" && (
					<Button
						type="button"
						variant="outline"
						className="w-full tabular-nums"
						disabled={busy || !online || wait > 0}
						onClick={() => void send()}
					>
						{wait > 0 ? `Resend code in ${formatCountdown(wait)}` : "Resend code"}
					</Button>
				)}
			</EditorDialog>
		</>
	);
}
