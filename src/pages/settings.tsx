import { useLocation } from "react-router";
import { useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { PholioConnection } from "@/components/pholio-connection";
import { Face } from "@/components/art/face";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { copyText } from "@/components/copy-button";
import { EditorDialog } from "@/components/editor-dialog";
import { FacePicker } from "@/components/face-picker";
import { NameDialog } from "@/components/group/name-dialog";
import { MyGuestCodes } from "@/components/guest-code";
import { useOpenDebts } from "@/components/my-balances";
import { Notice } from "@/components/notices";
import { NotificationSettings } from "@/components/notification-settings";
import { Screen, ScreenHeader, Section } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { List, ListRow } from "@/components/ui/list";
import { changeName, changePicture, deleteMyAccount, finishEmailChange, useCurrentUser } from "@/lib/auth";
import { useCommit } from "@/lib/changes";
import { formatCountdown, useVerificationEmail } from "@/lib/resend-cooldown";
import { CODE_LENGTH } from "@/lib/emailed-code";
import { joinNames } from "@/lib/group-view";
import { myOpenMemberships, useMyPicture } from "@/lib/members";
import { formatAmount } from "@/lib/money";
import { useOnline } from "@/lib/online";
import { failureNotice, NEEDS_CONNECTION } from "@/lib/online-outcome";
import { parseProfilePicture } from "@/lib/profile-picture";
import { describeDebt } from "@/lib/shell-view";
import { requestSync } from "@/lib/sync/controller";

// Your name, kept on the account for groups from now on, and changed in each open group you're in.
function NameRow() {
	const user = useCurrentUser();
	const online = useOnline();
	const commit = useCommit();
	const [open, setOpen] = useState(false);

	async function save(name: string) {
		try {
			await changeName(name);
		} catch (error) {
			toast.error(...failureNotice(error, "Couldn't change your name"));
			return false;
		}
		const kept: string[] = [];
		for (const m of await myOpenMemberships(user.id)) {
			if (m.displayName === name) continue;
			const plan = await commit({ type: "renamePerson", groupId: m.groupId, memberId: m.memberId, displayName: name });
			if (!plan.ok) kept.push(m.groupName);
		}
		if (kept.length > 0)
			toast.success("Name changed", {
				description: `${joinNames(kept)} kept your old name: someone there already goes by ${name}.`,
			});
		else toast.success("Name changed");
		return true;
	}

	return (
		<>
			<ListRow
				title={user.name}
				subtitle="Name"
				trailing={
					<Button size="sm" variant="secondary" disabled={!online} onClick={() => setOpen(true)}>
						Change
					</Button>
				}
			/>
			<NameDialog
				open={open}
				onOpenChange={setOpen}
				title="Your name"
				submitLabel="Save name"
				initial={user.name}
				onSave={save}
			/>
		</>
	);
}

const PICTURE_TITLES = { face: "Drawn face", photo: "Your photo" } as const;

// Your picture in every group you're in: the face each group deals you, one of the drawn faces, or a photo.
function PictureRow() {
	const user = useCurrentUser();
	const online = useOnline();
	const picture = useMyPicture(user.id);
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const kind = parseProfilePicture(picture)?.kind;

	const start = () => {
		setDraft(picture);
		setOpen(true);
	};

	async function save() {
		setBusy(true);
		try {
			await changePicture(draft);
			requestSync();
			toast.success("Picture changed");
			setOpen(false);
		} catch (error) {
			toast.error(...failureNotice(error, "Couldn't change your picture"));
		} finally {
			setBusy(false);
		}
	}

	return (
		<>
			<ListRow
				leading={<Face seed={user.id} name="" size={40} picture={picture} />}
				title={kind ? PICTURE_TITLES[kind] : "Default face"}
				subtitle="Picture"
				trailing={
					<Button size="sm" variant="secondary" disabled={!online} onClick={start}>
						Change
					</Button>
				}
			/>
			<EditorDialog
				open={open}
				onOpenChange={setOpen}
				title="Your picture"
				description="Everyone in your groups sees it."
				submitLabel={busy ? "Saving…" : "Save picture"}
				canSubmit={online && !busy && draft !== picture}
				onSubmit={save}
			>
				<div className="flex flex-col items-center gap-section">
					<FacePicker value={draft} onChange={setDraft} seed={user.id} />
					{!online && <Notice tone="waiting">{NEEDS_CONNECTION}</Notice>}
				</div>
			</EditorDialog>
		</>
	);
}

// Moving the account to another email: a code to the new address, and one to the current address so both agree.
function EmailRow() {
	const user = useCurrentUser();
	const online = useOnline();
	const [open, setOpen] = useState(false);
	const [step, setStep] = useState<"email" | "codes">("email");
	const [email, setEmail] = useState("");
	const [currentCode, setCurrentCode] = useState("");
	const [newCode, setNewCode] = useState("");
	const [busy, setBusy] = useState(false);
	const { wait, resume, request } = useVerificationEmail("change", email);
	const sendLabel = resume ? "Enter the codes" : wait > 0 ? `Send codes in ${formatCountdown(wait)}` : "Send codes";
	async function send() {
		if (busy || !online) return;
		setBusy(true);
		try {
			const result = await request();
			if (result === "wait" || (result === "resume" && step !== "email")) return;

			setNewCode("");
			setCurrentCode("");
			setStep("codes");
		} catch (error) {
			toast.error(...failureNotice(error, "Couldn't send the codes"));
		} finally {
			setBusy(false);
		}
	}

	const reset = (next: boolean) => {
		setOpen(next);
		if (next) return;
		setStep("email");
		setEmail("");
		setCurrentCode("");
		setNewCode("");
	};
	const valid = /^\S+@\S+\.\S+$/.test(email.trim()) && email.trim().toLowerCase() !== user.email.toLowerCase();
	const codeIn = (code: string) => code.trim().length === CODE_LENGTH && /^\d+$/.test(code.trim());
	const codesIn = codeIn(currentCode) && codeIn(newCode);

	async function submit() {
		if (step === "email") return send();
		setBusy(true);
		try {
			await finishEmailChange({ currentCode, newEmail: email, newCode });
			toast.success("Email changed", { description: `Sign in with ${email.trim()} from now on.` });
			reset(false);
		} catch (error) {
			toast.error(...failureNotice(error, "That didn't work"));
		} finally {
			setBusy(false);
		}
	}

	return (
		<>
			<ListRow
				title={user.email}
				subtitle="Email"
				trailing={
					<Button size="sm" variant="secondary" disabled={!online} onClick={() => setOpen(true)}>
						Change
					</Button>
				}
			/>
			<EditorDialog
				open={open}
				onOpenChange={reset}
				title="Your email"
				description={step === "email" ? "You'll sign in with the new one." : "Each address got a code. Enter both."}
				submitLabel={busy ? "Working…" : step === "email" ? sendLabel : "Change email"}
				canSubmit={online && !busy && (step === "email" ? valid && (wait === 0 || resume) : codesIn)}
				onSubmit={submit}
			>
				{step === "email" ? (
					<Field label="New email" htmlFor="new-email" error={online ? undefined : NEEDS_CONNECTION}>
						<Input
							id="new-email"
							type="email"
							disabled={busy}
							autoComplete="email"
							autoFocus
							value={email}
							onChange={(e) => setEmail(e.target.value)}
						/>
					</Field>
				) : (
					<>
						<Field label={`Code sent to ${user.email}`} htmlFor="current-code">
							<Input
								id="current-code"
								inputMode="numeric"
								autoComplete="one-time-code"
								maxLength={CODE_LENGTH}
								autoFocus
								value={currentCode}
								onChange={(e) => setCurrentCode(e.target.value)}
							/>
						</Field>
						<Field label={`Code sent to ${email.trim()}`} htmlFor="new-code">
							<Input
								id="new-code"
								inputMode="numeric"
								autoComplete="one-time-code"
								maxLength={CODE_LENGTH}
								value={newCode}
								onChange={(e) => setNewCode(e.target.value)}
							/>
						</Field>
					</>
				)}
				{step === "codes" && (
					<Button
						type="button"
						variant="outline"
						className="w-full tabular-nums"
						disabled={busy || !online || wait > 0}
						onClick={() => void send()}
					>
						{wait > 0 ? `Resend codes in ${formatCountdown(wait)}` : "Resend codes"}
					</Button>
				)}
			</EditorDialog>
		</>
	);
}

function DeleteAccount() {
	const online = useOnline();
	const debts = useOpenDebts();
	const [open, setOpen] = useState(false);
	const [confirmation, setConfirmation] = useState("");
	const [busy, setBusy] = useState(false);
	const canDelete = online && !busy && confirmation === "Delete";

	async function remove() {
		if (!canDelete) return;
		setBusy(true);
		try {
			await deleteMyAccount(confirmation);
		} catch (error) {
			setOpen(false);
			toast.error(...failureNotice(error, "Couldn't delete your account"));
		} finally {
			setBusy(false);
		}
	}

	return (
		<Section title="Delete account">
			<p className="type-body text-muted-foreground">
				Your groups keep your name on everything you added, so the numbers still add up.
			</p>
			{!online && <Notice tone="waiting">{NEEDS_CONNECTION}</Notice>}
			<Button
				variant="destructive"
				className="self-start"
				disabled={!online || busy}
				onClick={() => {
					setConfirmation("");
					setOpen(true);
				}}
			>
				<Trash2 aria-hidden /> Delete account
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title="Delete your account?"
				description={
					<>
						<p>This can't be undone. Everything on this device goes too.</p>
						{debts && debts.length > 0 && (
							<ul className="flex flex-col gap-1">
								{debts.map((d, i) => (
									<li key={i} className="type-body-sm">
										{describeDebt({ ...d }, (cents) => formatAmount(cents))}
									</li>
								))}
							</ul>
						)}
					</>
				}
				confirmLabel="Delete account"
				confirmDisabled={!canDelete}
				tone="destructive"
				onConfirm={remove}
			>
				<div className="flex flex-col gap-control">
					<p id="delete-instructions" className="type-body">
						Type{" "}
						<Button
							variant="outline"
							size="sm"
							aria-label="Copy Delete"
							title="Copy Delete"
							className="mx-1 gap-1 rounded-lg border-border px-2 align-middle"
							onClick={() => void copyText("Delete", "Copied Delete")}
						>
							Delete <Copy aria-hidden className="size-4!" />
						</Button>{" "}
						to confirm.
					</p>
					<Input
						aria-label="Deletion confirmation"
						aria-describedby="delete-instructions"
						autoComplete="off"
						autoCorrect="off"
						spellCheck={false}
						value={confirmation}
						onChange={(event) => setConfirmation(event.target.value)}
					/>
					{!online && <Notice tone="waiting">{NEEDS_CONNECTION}</Notice>}
				</div>
			</ConfirmDialog>
		</Section>
	);
}

// Your picture, your name, your email, and deleting the account. A guest has no email yet; their code is how they get back in.
export function SettingsPage() {
	const user = useCurrentUser();
	const online = useOnline();
	const { hash } = useLocation();
	if (hash.startsWith("#pholio=") && !user.isAnonymous)
		return (
			<Screen>
				<PholioConnection />
			</Screen>
		);
	return (
		<Screen>
			<ScreenHeader back={{ to: "/", label: "Groups" }} title="Settings" />
			{!online && <Notice tone="waiting">{NEEDS_CONNECTION} to change these</Notice>}
			<Section title="You">
				<List>
					<PictureRow />
					<NameRow />
					{!user.isAnonymous && <EmailRow />}
				</List>
			</Section>
			{user.isAnonymous && (
				<Section title="Your code">
					<MyGuestCodes className="type-body flex flex-col" />
					<p className="type-body-sm text-muted-foreground">Save it to get back in on another device.</p>
				</Section>
			)}
			<NotificationSettings key={user.id} />
			{!user.isAnonymous && <PholioConnection />}
			<DeleteAccount />
		</Screen>
	);
}
