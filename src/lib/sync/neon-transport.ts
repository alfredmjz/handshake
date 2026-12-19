import { call } from "@/lib/backend";
import type { SyncTransport } from "@/lib/sync/engine";
import type { PushResult } from "@/lib/sync/types";
import { toPullResult, type RawPull } from "@/lib/sync/wire";

export function neonTransport(access: string, signal: AbortSignal, active: () => boolean): SyncTransport {
	async function request<T>(op: string, args: Record<string, unknown>) {
		if (signal.aborted || !active()) throw new Error("Sync stopped");
		const value = await call<T>(op, args, access, signal);
		if (signal.aborted || !active()) throw new Error("Sync stopped");
		return value;
	}
	return {
		push: (mutations) => request<PushResult>("push_changes", { p_mutations: mutations }),
		pull: async (cursors) => toPullResult(await request<RawPull>("pull_changes", { p_cursors: cursors })),
	};
}
export type GroupPreview = {
	groupId: string;
	groupName: string;
	// Null only if the group has no active owner.
	ownerName: string | null;
	// Name-only people anyone may pick, by name.
	unclaimed: { memberId: string; displayName: string }[];
	// Guests with a personal code, by name: "I'm already in this group".
	returning: { memberId: string; displayName: string }[];
	alreadyMember: boolean;
};

// Works signed out. The code may be typed in any case, with or without its dash. HS404 "This code doesn't
// work" when it is unknown, was reset, or its group is deleted or completed.
export function previewGroup(code: string): Promise<GroupPreview> {
	return call("preview_group", { p_code: code });
}

export type CodePreview =
	| ({ kind: "group" } & GroupPreview)
	| { kind: "personal"; groupId: string; groupName: string; displayName: string; alreadyMember: boolean };

// Works signed out. Any code the join box takes (6 characters: a group code; 8: a guest's personal code).
// HS404 "This code doesn't work" for an unknown code, a deleted or completed group, or a personal code whose
// guest has left or added an email.
export function previewCode(code: string): Promise<CodePreview> {
	return call("preview_code", { p_code: code });
}

// Takes back the guest's name a personal code belongs to and returns the group id; then requestSync(). Does
// nothing if already in the group. HS404 as previewCode; HS422 "Sign in with your email to get back in".
export function returnWithCode(code: string): Promise<string> {
	return call("return_with_code", { p_code: code });
}

// Returns the group id; then requestSync() so the group arrives. Does nothing if already a member.
// - New name: { code, displayName } (blank falls back to the profile name). HS409 "<name> is already in this
//   group"; 23514 for a name over 60 characters.
// - A name-only person: { code, claimMemberId }. HS422 "That person is not in this group" or "Someone has
//   already joined as that person".
// - Coming back: { code, claimMemberId, personalCode } (any case, dash ignored). HS422 "That code doesn't
//   match", "Sign in with your email to get back in" (that name has an email), "That person is not in this
//   group".
// HS404 as previewGroup; 22P02 for a malformed claimMemberId. Guests (anonymous) join as guests.
export function joinWithCode(input: {
	code: string;
	claimMemberId?: string;
	displayName?: string;
	personalCode?: string;
}): Promise<string> {
	return call("join_with_code", {
		p_code: input.code,
		p_claim_member_id: input.claimMemberId ?? null,
		p_display_name: input.displayName ?? null,
		p_personal_code: input.personalCode ?? null,
	});
}

// The account's picture (null for the drawn face), on the profile and on every member row it has.
export async function setMyPicture(picture: string | null): Promise<void> {
	await call("set_my_picture", { p_picture: picture });
}

// Leaves the person's history behind as a name-only person and removes their login.
export async function deleteAccount(confirmation: string): Promise<void> {
	await call("delete_account", { confirmation });
}
